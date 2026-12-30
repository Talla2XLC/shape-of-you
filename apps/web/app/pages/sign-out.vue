<script setup lang="ts">
import { browserAuth } from "~/lib/browser-auth";
import { readCookie } from "~/lib/browser-security";

const { t, language } = useLanguage();
const { identityOrigin } = useRuntimeConfig().public;
const { journal } = useJournalLinks();
const busy = ref(false);
const failed = ref(false);
if (useRoute().query.lang === "ru") language.value = "ru";
async function finish() {
  if (busy.value) return;
  busy.value = true;
  try {
    await browserAuth.signOut(readCookie(document.cookie, "__Host-shape_of_you_api_csrf"));
    notifyExit();
    window.location.replace(journal("/"));
  } catch {
    failed.value = true;
    busy.value = false;
  }
}
onMounted(() => {
  // A direct visit or a browser suppressing the referrer needs an explicit click.
  if (document.referrer && new URL(document.referrer).origin === new URL(identityOrigin).origin) void finish();
});
</script>
<template>
  <section class="auth-wrap">
    <div class="auth-card">
      <h1 class="auth-title">
        {{ t('signOutOfTheJournal') }}
      </h1>
      <p
        v-if="failed"
        role="alert"
      >
        {{ t('yourJournalMayStillBeOpenTry') }}
      </p>
      <button
        class="button"
        :disabled="busy"
        @click="finish"
      >
        {{ t('finishSigningOut') }}
      </button>
    </div>
  </section>
</template>
