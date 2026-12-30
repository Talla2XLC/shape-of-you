<script setup lang="ts">
import { checkVisibleAccount } from "~/lib/session-scope";
import { exitChannel } from "~/composables/useAccountExit";
const { journal } = useJournalLinks();
function invalidate() {
  document.body.hidden = true;
  window.location.replace(journal("/"));
}
function restore(event: PageTransitionEvent) {
  if (event.persisted) window.location.reload();
}
let accountTimer: number;
onMounted(() => {
  accountTimer = window.setInterval(checkVisibleAccount, 1500);
  window.addEventListener("focus", checkVisibleAccount);
  exitChannel?.addEventListener("message", invalidate);
  window.addEventListener("pageshow", restore);
});
onBeforeUnmount(() => {
  window.clearInterval(accountTimer);
  window.removeEventListener("focus", checkVisibleAccount);
  exitChannel?.removeEventListener("message", invalidate);
  window.removeEventListener("pageshow", restore);
});
const { language, t } = useLanguage();
const { pendingChanges, refresh } = useJournalUpdates();
const { theme, choose } = useAppearance();
const appearance = new URL(window.location.href).searchParams.get("appearance");
if (appearance === "system" || appearance === "light" || appearance === "dark") {
  choose(appearance);
  const target = new URL(window.location.href);
  target.searchParams.delete("appearance");
  window.history.replaceState(window.history.state, "", target);
}
const media = window.matchMedia("(prefers-color-scheme: dark)");
const dark = ref(media.matches);
function update() { dark.value = media.matches; }
onMounted(() => media.addEventListener("change", update));
onUnmounted(() => media.removeEventListener("change", update));
useHead(() => ({
  htmlAttrs: { lang: language.value, "data-theme": theme.value === "system" ? (dark.value ? "dark" : "light") : theme.value }
}));
</script>
<template>
  <AppHeader />
  <main
    id="main-content"
    class="main-content"
  >
    <div
      v-if="pendingChanges"
      class="status-notice"
      role="status"
    >
      {{ t('journalChanged') }}
      <button
        class="button button-secondary"
        @click="refresh"
      >
        {{ t('refreshJournal') }}
      </button>
    </div>
    <NuxtPage />
  </main>
</template>
