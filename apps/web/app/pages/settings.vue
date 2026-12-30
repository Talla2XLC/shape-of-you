<script setup lang="ts">
import { identityRoute, readIdentityCsrfCookie } from "~/lib/browser-security";
import { createAccountApi, IdentityApiError } from "~/lib/identity-api";
import type { Language } from "~/lib/locale";

const { onIdentity, openJournal, settings } = useJournalLinks();
const identity = useRuntimeConfig().public.identityOrigin;
const { language, t } = useLanguage();
const api = createAccountApi();
const busy = ref(true);
const saving = ref(false);
const saved = ref(false);
const failed = ref(false);
const error = ref(false);
const profile = shallowRef<Awaited<ReturnType<typeof api.currentProfile>> | null>(null);
let disposed = false;

function expired(cause: unknown) {
  if (!(cause instanceof IdentityApiError) || ![401, 403].includes(cause.status)) return false;
  window.location.replace(identityRoute(identity, "/sign-in?next=settings"));
  return true;
}
async function load() {
  if (!onIdentity) {
    window.location.replace(settings.value);
    return;
  }
  busy.value = true;
  failed.value = false;
  try {
    const next = await api.currentProfile();
    if (disposed) return;
    profile.value = next;
    language.value = next.language;
  } catch (cause) {
    if (!disposed && !expired(cause)) failed.value = true;
  } finally {
    busy.value = false;
  }
}
async function choose(next: Language) {
  if (saving.value || !profile.value || (next === language.value && !error.value)) return;
  saving.value = true;
  saved.value = error.value = false;
  try {
    const csrf = readIdentityCsrfCookie(document.cookie);
    if (!csrf) throw new IdentityApiError(403, "csrf_missing");
    const result = await api.setLanguage(next, csrf);
    if (disposed) return;
    if (result.language !== next) throw new Error("Unconfirmed language");
    profile.value = { ...profile.value, language: next };
    language.value = next;
    saved.value = true;
    profileChannel?.postMessage("changed");
  } catch (cause) {
    if (!disposed && !expired(cause)) error.value = true;
  } finally {
    saving.value = false;
  }
}
const profileChannel=onIdentity && typeof BroadcastChannel!=="undefined"?new BroadcastChannel("shape-of-you:profile"):null;
let sequence=0;
let interval:number|undefined;
async function synchronize(){
  if(!onIdentity || document.hidden || busy.value || saving.value || !profile.value) return;
  const id=++sequence;
  const previous=profile.value;
  try {
    const next=await api.currentProfile();
    if(id!==sequence || saving.value || profile.value!==previous) return;
    profile.value=next;
    language.value=next.language;
    saved.value=false;
  } catch(cause) {
    if(id!==sequence || profile.value!==previous) return;
    profile.value=null;
    if(!expired(cause)) failed.value=true;
  }
}
onMounted(()=>{
  void load();
  document.addEventListener("visibilitychange",synchronize);
  profileChannel?.addEventListener("message",synchronize);
  interval=window.setInterval(synchronize,60000);
});
onBeforeUnmount(()=>{
  disposed = true;
  sequence++;
  window.clearInterval(interval);
  document.removeEventListener("visibilitychange",synchronize);
  profileChannel?.close();
});
</script>
<template>
  <SettingsView
    :profile="profile"
    :busy="busy"
    :failed="failed"
    :saving="saving"
    :saved="saved"
    :error="error"
    @choose="choose"
    @retry="load"
  >
    <div class="row between">
      <a
        class="button"
        :href="openJournal()"
      >{{ t('openJournal') }} →</a>
      <AccountExit v-if="onIdentity" />
    </div>
  </SettingsView>
</template>
