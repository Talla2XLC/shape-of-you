<script setup lang="ts">
import { chatAssistantStopMessage } from "~/lib/chat-assistant";
const props = defineProps<{ today: string; timezone: string; trends?: boolean }>();
const route = useRoute();
const { t, language } = useLanguage();
const stop = computed(() => {
  const message = chatAssistantStopMessage(route.query.coach);
  return message && language.value === "ru" ? t('coachUnavailableForThisAccount') : message;
});
</script>
<template>
  <div class="stack">
    <h1 v-if="trends">
      {{ t('trends') }}
    </h1>
    <p
      v-if="trends"
      class="lede"
    >
      {{ t('chooseAMetricAndAPeriodEach') }}
    </p>
    <TodaySummary
      v-else
      :today="props.today"
      :timezone="timezone"
    />
    <div class="columns">
      <div class="stack">
        <ProgressChart
          :today="today"
          :timezone="timezone"
        />
        <div
          v-if="trends"
          class="panel"
        >
          <a
            href="#insights-heading"
            class="item"
          >{{ t('patternsInYourRecords') }} <AppIcon name="next" /></a>
          <a
            href="#coverage-heading"
            class="item"
          >{{ t('dataReadiness') }} <AppIcon name="next" /></a>
        </div>
        <InsightPanel
          :today="today"
          :timezone="timezone"
        />
      </div>
      <div class="stack">
        <CoachCard :unavailable="stop" />
        <CoveragePanel
          :today="today"
          :timezone="timezone"
        />
      </div>
    </div>
  </div>
</template>
