<script setup lang="ts">
const { t } = useLanguage();
const target = useRoute().query.retry;
const retry = typeof target === "string" && /^\/(?:progress|day|days\/\d{4}-\d{2}-\d{2}|trends|coach|privacy|connections|journal|timezone)(?:\?|$)/u.test(target)
  ? target : "/progress";
</script>
<template>
  <section class="auth-wrap">
    <div class="auth-card">
      <h1 class="auth-title">
        {{ t('connectionInterrupted') }}
      </h1>
      <p role="alert">
        {{ t('weCouldnTCheckYourSessionTry') }}
      </p>
      <NuxtLink
        class="button"
        :to="retry"
        replace
      >
        {{ t('tryAgain') }}
      </NuxtLink>
    </div>
  </section>
</template>
