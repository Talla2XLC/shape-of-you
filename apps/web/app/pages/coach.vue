<script setup lang="ts">
definePageMeta({ middleware: "api-session" });
const { t } = useLanguage();
</script>
<template>
  <section>
    <h1>{{ t('coach') }}</h1>
    <div class="columns">
      <CoachCard />
      <section class="panel readiness_score">
        <h2>{{ t('beforeYouChat') }}</h2>
        <NuxtLink
          class="item"
          to="/progress"
        >
          {{ t('todaySRecords') }} <AppIcon name="next" />
        </NuxtLink>
        <NuxtLink
          class="item"
          to="/trends"
        >
          {{ t('exploreTrends') }} <AppIcon name="next" />
        </NuxtLink>
        <NuxtLink
          class="item"
          to="/trends#coverage-heading"
        >
          {{ t('dataCoverage') }} <AppIcon name="next" />
        </NuxtLink>
      </section>
    </div>
  </section>
</template>
