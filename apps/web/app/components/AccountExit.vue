<script setup lang="ts">
import { createAccountApi, IdentityApiError } from "~/lib/identity-api";
import { readIdentityCsrfCookie } from "~/lib/browser-security";

const api = createAccountApi();
const finishExit = useAccountExit();
const { t } = useLanguage();
const busy = ref(false);
const failed = ref(false);
async function leave() {
  if (busy.value || !window.confirm(t('signOutOnThisDevice'))) return;
  busy.value = true;
  failed.value = false;
  try {
    const current = (await api.listSessions()).sessions.find(item => item.current);
    const csrf = readIdentityCsrfCookie(document.cookie);
    if (!current || !csrf) throw new Error("Cannot confirm session");
    const result = await api.revokeSession(current.id, csrf);
    if (!result.currentSessionRevoked) throw new Error("Session still active");
    finishExit();
  } catch (error) {
    if (error instanceof IdentityApiError && error.status === 401) {
      try { await api.currentProfile(); }
      catch (check) {
        if (check instanceof IdentityApiError && check.status===401) return finishExit();
      }
    }
    failed.value = true;
    busy.value = false;
  }
}
</script>
<template>
  <button
    class="button button-danger-outline"
    :disabled="busy"
    @click="leave"
  >
    {{ t('signOut') }}
  </button>
  <p
    v-if="failed"
    role="alert"
  >
    {{ t('couldNotSignOutTryAgain') }}
  </p>
</template>
