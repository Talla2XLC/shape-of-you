<script setup lang="ts">
import {
  identityRedirectTarget,
  identityRoute,
  readIdentityCsrfCookie
} from "~/lib/browser-security";
import {
  createAccountApi,
  IdentityApiError,
  type PasskeySummary,
  type SessionSummary
} from "~/lib/identity-api";
import { userMessage } from "~/lib/user-message";
import { registerPasskey, confirmAction } from "~/lib/webauthn";

const { language, t, locale } = useLanguage();
const { openJournal } = useJournalLinks();
const finishExit = useAccountExit();
const config = useRuntimeConfig();
const identityOrigin = String(config.public.identityOrigin);
const api = createAccountApi();
const target=shallowRef<SessionSummary|"all"|null>(null);
const confirmation=ref<HTMLDialogElement>();
function promptExit(item:SessionSummary|"all"){
  target.value=item;
  confirmation.value?.showModal();
}
const passkeys = ref<readonly PasskeySummary[]>([]);
const sessions = ref<readonly SessionSummary[]>([]);
const currentCredentialId = ref<string | null>(null);
const labels = reactive<Record<string, string>>({});
const newLabel = ref("");
const failed = ref(false);
const loading = ref(true);
const busyKey = ref<string | null>(null);
const message = ref("");
const messageKind = ref<"error" | "success">("success");

let interval: number | undefined;
let revision = 0;
let disposed = false;
let initialCsrf: ReturnType<typeof readIdentityCsrfCookie>;
function stillCurrent() {
  if (readIdentityCsrfCookie(document.cookie) === initialCsrf) return true;
  document.body.hidden = true;
  window.location.reload();
  return false;
}

async function revalidate() {
  const id = ++revision;
  if (document.hidden || !stillCurrent()) return;
  try {
    const profile = await api.currentProfile();
    if (revision === id && stillCurrent()) language.value = profile.language;
  } catch (error) {
    if (revision !== id) return;
    confirmation.value?.close();
    target.value = null;
    if (error instanceof IdentityApiError && [401, 403].includes(error.status)) {
      signIn();
      return;
    }
    failed.value = true;
    messageKind.value = "error";
    message.value = userMessage(error);
  }
}

onBeforeUnmount(() => {
  disposed = true;
  revision++;
  document.removeEventListener("visibilitychange", revalidate);
  window.clearInterval(interval);
});

onMounted(async () => {
  const redirect = identityRedirectTarget(identityOrigin, window.location.href);
  if (redirect) {
    window.location.replace(redirect);
    return;
  }
  initialCsrf = readIdentityCsrfCookie(document.cookie);
  document.addEventListener("visibilitychange", revalidate);
  interval = window.setInterval(revalidate, 60000);
  const initialRevision = revision;
  void api.currentProfile().then(profile => {
    if (revision === initialRevision && stillCurrent()) language.value = profile.language;
  }).catch(() => undefined);
  await refresh();
});

function csrf(): string {
  const value = readIdentityCsrfCookie(document.cookie);
  if (!stillCurrent() || !value) throw new IdentityApiError(403, "csrf_missing");
  return value;
}

function signIn(): void {
  document.body.hidden = true;
  window.location.replace(identityRoute(identityOrigin, "/sign-in?next=security"));
}

async function refresh(): Promise<void> {
  if (disposed) return;
  loading.value = failed.value || loading.value;
  if (failed.value) message.value = "";
  failed.value = false;
  try {
    const [passkeyResult, sessionResult] = await Promise.all([
      api.listPasskeys(),
      api.listSessions()
    ]);
    if (disposed) return;
    passkeys.value = passkeyResult.passkeys;
    sessions.value = sessionResult.sessions;
    currentCredentialId.value = passkeyResult.currentCredentialId;
    for (const passkey of passkeyResult.passkeys) {
      labels[passkey.id] = passkey.label ?? "";
    }
  } catch (error) {
    if (disposed) return;
    if (error instanceof IdentityApiError && (error.status === 401 || error.status === 403)) {
      signIn();
      return;
    }
    failed.value = true;
    messageKind.value = "error";
    message.value = userMessage(error);
  } finally {
    loading.value = false;
  }
}

async function addPasskey(): Promise<void> {
  busyKey.value = "add-passkey";
  message.value = "";
  try {
    await registerPasskey(api, {
      csrf: csrf(),
      ...(newLabel.value.trim() ? { label: newLabel.value.trim() } : {})
    });
    newLabel.value = "";
    messageKind.value = "success";
    message.value = t('passkeyAdded');
    await refresh();
  } catch (error) {
    messageKind.value = "error";
    message.value = userMessage(error);
  } finally {
    busyKey.value = null;
  }
}

async function renamePasskey(passkey: PasskeySummary): Promise<void> {
  const label = labels[passkey.id]?.trim() ?? "";
  if (!label) {
    messageKind.value = "error";
    message.value = t('enterANameBeforeSaving');
    return;
  }
  busyKey.value = `rename-${passkey.id}`;
  message.value = "";
  try {
    await api.renamePasskey(passkey.id, label, csrf());
    messageKind.value = "success";
    message.value = t('passkeyNameUpdated');
    await refresh();
  } catch (error) {
    messageKind.value = "error";
    message.value = userMessage(error);
  } finally {
    busyKey.value = null;
  }
}

async function revokePasskey(passkey: PasskeySummary): Promise<void> {
  if (!window.confirm(t('removeThisPasskeyAndSessionsCreatedWith'))) return;
  busyKey.value = `passkey-${passkey.id}`;
  message.value = "";
  try {
    const result = await api.revokePasskey(passkey.id, csrf());
    if (result.currentSessionRevoked) {
      finishExit();
      return;
    }
    messageKind.value = "success";
    message.value = t('passkeyRemoved');
    await refresh();
  } catch (error) {
    messageKind.value = "error";
    message.value = userMessage(error);
  } finally {
    busyKey.value = null;
  }
}

async function verifyRemoteExit(id: string): Promise<boolean> {
  const currentId = sessions.value.find(item => item.current)?.id;
  try {
    const { sessions: active } = await api.listSessions();
    if (!stillCurrent() || !currentId || !Array.isArray(active) ||
        !active.every(item => typeof item?.id === "string" && typeof item.current === "boolean") ||
        active.filter(item => item.current).length !== 1 ||
        !active.some(item => item.current && item.id === currentId)) return false;
    sessions.value = active;
    return !active.some(item => item.id === id);
  } catch (error) {
    if (error instanceof IdentityApiError && [401, 403].includes(error.status)) signIn();
    return false;
  }
}

async function revokeSession(): Promise<void> {
  const session = target.value;
  if (!session || busyKey.value) return;
  const id = session === "all" ? "all" : session.id;
  const endingHere = session === "all" || session.current;
  busyKey.value = "session-" + id;
  message.value = "";
  try {
    const token = csrf();
    const proof = session !== "all" && session.current ? undefined : await confirmAction(api, "logout:" + id, token);
    if (!stillCurrent()) return;
    try {
      const result = await api.revokeSession(id, token, proof);
      if (result.revoked !== true || result.currentSessionRevoked !== endingHere) {
        throw new IdentityApiError(502, "unconfirmed");
      }
    } catch (error) {
      if (endingHere) throw error;
      // The DELETE may have committed before the response was lost. Never replay the proof.
      const ended = await verifyRemoteExit(id);
      messageKind.value = ended ? "success" : "error";
      message.value = t(ended ? "sessionRevoked" : "remoteExitUnconfirmed");
      return;
    }
    if (endingHere) {
      finishExit();
      return;
    }
    sessions.value = sessions.value.filter(item => item.id !== id);
    messageKind.value = "success";
    message.value = t('sessionRevoked');
  } catch (error) {
    messageKind.value = "error";
    message.value = userMessage(error);
  } finally {
    busyKey.value = null;
    confirmation.value?.close();
    target.value=null;
  }
}

function formatDate(value: string | null): string {
  if (!value) return t('neverUsed');
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? t('unknownTime')
    : new Intl.DateTimeFormat(locale.value, { dateStyle: "medium", timeStyle: "short" }).format(date);
}
</script>

<template>
  <section>
    <div class="security-heading">
      <div class="row between">
        <NuxtLink to="/settings">
          ← {{ t('settings') }}
        </NuxtLink>
        <a :href="openJournal()">{{ t('openJournal') }} →</a>
      </div>
      <p class="eyebrow">
        {{ t('security') }}
      </p>
      <h1 class="auth-title">
        {{ t('devicesYouTrust') }}
      </h1>
      <p class="lede">
        {{ t('reviewYourPasskeysAndSignOutDevices') }}
      </p>
      <StatusNotice
        v-if="message"
        :kind="messageKind"
        :message="message"
      />
    </div>

    <p
      v-if="loading"
      class="empty-state"
      role="status"
    >
      {{ t('loadingSecurityState') }}
    </p>

    <button
      v-else-if="failed"
      class="button"
      type="button"
      @click="refresh"
    >
      {{ t('tryAgain') }}
    </button>
    <div
      v-else
      class="stack"
    >
      <div class="columns">
        <AccountRecovery setup-mode />
        <aside class="panel account-links">
          <a href="#devices">
            <AppIcon name="system" />
            <strong>{{ t('activeSessions') }} · {{ sessions.length }}</strong>
            <AppIcon name="next" />
          </a>
          <a href="#keys">
            <AppIcon name="lock" />
            <strong>{{ t('passkeys') }} · {{ passkeys.length }}</strong>
            <AppIcon name="next" />
          </a>
          <img
            class="security-track"
            src="~/assets/illustrations/track.webp"
            alt=""
          >
        </aside>
      </div>
      <div class="security-grid">
        <article
          id="keys"
          class="management-card"
        >
          <p class="eyebrow">
            {{ t('authenticationMethods') }}
          </p>
          <h2>{{ t('passkeys') }}</h2>
          <p class="item-meta">
            {{ t('spareKeyHint') }}
          </p>
          <div class="field">
            <label for="new-passkey-label">{{ t('nameANewPasskeyOptional') }}</label>
            <input
              id="new-passkey-label"
              v-model="newLabel"
              maxlength="200"
              autocomplete="off"
              :placeholder="t('travelPhone')"
            >
          </div>
          <div class="button-row">
            <button
              class="button compact-button"
              type="button"
              :disabled="busyKey !== null"
              @click="addPasskey"
            >
              {{ t('addPasskey') }}
            </button>
          </div>

          <ul class="item-list">
            <li
              v-for="passkey in passkeys"
              :key="passkey.id"
              class="security-item"
            >
              <div class="item-title-row">
                <strong>{{ passkey.label || t('unnamedPasskey') }}</strong>
                <span
                  v-if="passkey.id === currentCredentialId"
                  class="badge"
                >{{ t('current') }}</span>
              </div>
              <p class="item-meta">
                {{ passkey.deviceType === 'multiDevice' ? t('multipleDevices') : t('singleDevice') }} · {{ passkey.backedUp ? t('synced') : t('deviceBound') }}<br>
                {{ t('lastUsed') }} {{ formatDate(passkey.lastUsedAt) }}
              </p>
              <form
                class="field"
                @submit.prevent="renamePasskey(passkey)"
              >
                <label :for="`label-${passkey.id}`">{{ t('renamePasskey') }}</label>
                <input
                  :id="`label-${passkey.id}`"
                  v-model="labels[passkey.id]"
                  maxlength="200"
                  autocomplete="off"
                >
                <div class="button-row">
                  <button
                    class="button button-secondary compact-button"
                    type="submit"
                    :disabled="busyKey !== null"
                  >
                    {{ t('saveName') }}
                  </button>
                  <button
                    class="button button-danger compact-button"
                    type="button"
                    :disabled="busyKey !== null || passkeys.length<2"
                    @click="revokePasskey(passkey)"
                  >
                    {{ t('remove') }}
                  </button>
                </div>
              </form>
            </li>
          </ul>
          <p
            v-if="passkeys.length===1"
            class="item-meta"
          >
            {{ t('tooFewKeys') }}
          </p>
        </article>

        <article
          id="devices"
          class="management-card"
        >
          <p class="eyebrow">
            {{ t('accountAccess') }}
          </p>
          <h2>{{ t('activeSessions') }}</h2>
          <p class="item-meta">
            {{ t('deviceInfo') }}
          </p>
          <p
            v-if="sessions.length === 0"
            class="empty-state"
          >
            {{ t('noActiveSessions') }}
          </p>
          <ul
            v-else
            class="item-list"
          >
            <li
              v-for="session in sessions"
              :key="session.id"
              class="security-item"
            >
              <div class="item-title-row">
                <strong>{{ session.device || (session.current ? t('thisBrowser') : t('passkeySession')) }}</strong>
                <span
                  v-if="session.current"
                  class="badge"
                >{{ t('current') }}</span>
              </div>
              <p class="item-meta">
                {{ t('lastActive') }} {{ formatDate(session.lastActivityAt) }}<br>
                {{ t('expiresAfterInactivity') }} {{ formatDate(session.expiresAt) }}
              </p>
              <div class="button-row">
                <button
                  class="button button-danger compact-button"
                  type="button"
                  :disabled="busyKey !== null"
                  @click="promptExit(session)"
                >
                  {{ session.current ? t('signOut') : t('revoke') }}
                </button>
              </div>
            </li>
          </ul>
          <div
            v-if="sessions.length"
            class="button-row"
          >
            <button
              class="button button-danger"
              :disabled="busyKey !== null"
              @click="promptExit('all')"
            >
              {{ t('allDevices') }}
            </button>
          </div>
        </article>
      </div>
    </div>
    <dialog
      ref="confirmation"
      aria-labelledby="exit-heading"
      @cancel="busyKey && $event.preventDefault()"
    >
      <h2 id="exit-heading">
        {{ t(target==='all'?'allDevices':target?.current?'signOutThisSessionNow':'revokeThisSession') }}
      </h2>
      <p v-if="target==='all'">
        {{ t('confirmAll') }}
      </p>
      <p v-else-if="target && !target.current">
        {{ target.device }} {{ t('confirmDevice') }}
      </p>
      <div class="button-row">
        <button
          class="button button-danger"
          :disabled="busyKey!==null"
          @click="revokeSession"
        >
          {{ t(target==='all'||!target?.current?'confirmExit':'signOut') }}
        </button>
        <button
          class="button button-secondary"
          :disabled="busyKey!==null"
          @click="confirmation?.close()"
        >
          {{ t('cancel') }}
        </button>
      </div>
    </dialog>
  </section>
</template>

<style scoped>
dialog { background:var(--panel); color:var(--ink); border:1px solid var(--line); border-radius:25px; padding:var(--pad); width:min(470px,92vw); }
dialog::backdrop { background:rgb(23 12 23 / 56%); }
dialog p { margin-top:16px; }
.account-links { padding:0; overflow:hidden; }
.account-links a { display:flex; align-items:center; padding:16px var(--pad); gap:12px; }
.account-links a + a { border-top:1px solid var(--line); }
.account-links strong { flex:1; }
.security-track { display:block; width:100%; aspect-ratio:3; object-fit:cover; object-position:50% 65%; }
</style>
