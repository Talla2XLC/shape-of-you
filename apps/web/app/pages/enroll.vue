<script setup lang="ts">
import {
  consumeEnrollmentFragment,
  identityRedirectTarget,
} from "~/lib/browser-security";
import { createIdentityApi } from "~/lib/identity-api";
import { userMessage } from "~/lib/user-message";
import { BrowserPasskeyError, registerPasskey } from "~/lib/webauthn";

const { language, t } = useLanguage();
const config = useRuntimeConfig();
const identityOrigin = String(config.public.identityOrigin);
const token = shallowRef<string | null>(null);
const label = ref("");
const busy = ref(false);
const completed = ref(false);
const rejected = ref(false);
const message = ref("");

onMounted(() => {
  const redirect = identityRedirectTarget(identityOrigin, window.location.href);
  if (redirect) {
    window.location.replace(redirect);
    return;
  }
  token.value = consumeEnrollmentFragment({
    hash: window.location.hash,
    pathname: window.location.pathname,
    search: window.location.search,
    replaceUrl: (url) => window.history.replaceState(null, "", url)
  });
  if (!token.value) {
    message.value = t('thisEnrollmentLinkIsMissingOrInvalid');
  }
});

async function enroll(): Promise<void> {
  if (!token.value || busy.value) return;
  busy.value = true;
  message.value = "";
  const bearer = token.value;
  try {
    await registerPasskey(createIdentityApi(), {
      bearer,
      language: language.value,
      ...(label.value.trim() ? { label: label.value.trim() } : {})
    });
    completed.value = true;
    message.value = t('yourPasskeyIsReadySignInTo');
    token.value = null;
  } catch (error) {
    message.value = userMessage(error);
    if (!(error instanceof BrowserPasskeyError && error.kind === "cancelled")) {
      token.value = null;
      rejected.value = true;
    }
  } finally {
    busy.value = false;
  }
}

const { openJournal } = useJournalLinks();
const signInUrl = computed(() => openJournal());
</script>

<template>
  <section class="auth-wrap">
    <div class="auth-card">
      <p class="eyebrow">
        {{ t('privateEnrollment') }}
      </p>
      <h1 class="auth-title">
        {{ t('createYourFirstPasskey') }}
      </h1>
      <p class="lede">
        {{ t('theOneTimeLinkHasBeenRemoved') }}
      </p>

      <div
        v-if="token && !completed"
        class="field"
      >
        <label for="language">{{ t('language') }}</label>
        <select
          id="language"
          v-model="language"
          :disabled="busy"
        >
          <option value="en">
            English
          </option>
          <option value="ru">
            Русский
          </option>
        </select>
        <label for="passkey-label">{{ t('passkeyNameOptional') }}</label>
        <input
          id="passkey-label"
          v-model="label"
          maxlength="200"
          autocomplete="off"
          :placeholder="t('personalMacbook')"
        >
      </div>

      <ul class="step-list">
        <li>{{ t('theEnrollmentCredentialStaysOnlyInThis') }}</li>
        <li>{{ t('shapeOfYouStoresAPublicKey') }}</li>
        <li>{{ t('afterEnrollmentSignInWithThePasskey') }}</li>
      </ul>

      <StatusNotice
        v-if="message"
        :kind="completed ? 'success' : 'error'"
        :message="message"
      />

      <p v-if="rejected">
        {{ t('openYourInvitationAgainOrRequestA') }}
      </p>
      <div class="button-row">
        <button
          v-if="!completed"
          class="button"
          type="button"
          :disabled="!token || busy"
          @click="enroll"
        >
          {{ busy ? t('waitingForYourPasskey') : t('createPasskey') }}
        </button>
        <a
          v-else
          class="button"
          :href="signInUrl"
        >{{ t('signIn') }}</a>
      </div>
    </div>
  </section>
</template>
