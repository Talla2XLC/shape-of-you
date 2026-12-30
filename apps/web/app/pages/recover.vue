<script setup lang="ts">
import { identityRedirectTarget } from "~/lib/browser-security";
const {identityOrigin}=useRuntimeConfig().public;
const {onIdentity}=useJournalLinks();
const {t}=useLanguage();
onMounted(()=>{
  const target=identityRedirectTarget(identityOrigin,window.location.href);
  if(target) window.location.replace(target);
});
</script>
<template>
  <section
    v-if="onIdentity"
    class="auth-wrap"
  >
    <div class="stack">
      <h1>{{ t('lostKey') }}</h1>
      <AccountRecovery :setup-mode="false" />
    </div>
  </section>
</template>
