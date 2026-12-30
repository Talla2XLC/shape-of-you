<script setup lang="ts">
import { trainingRhythm } from "~/lib/locale";
import { fetchPersonalInsights, insightEvidenceLinks, insightSources, type PersonalInsight } from "~/lib/progress";
const props = defineProps<{ today: string; timezone: string }>();
const { t, date, language, translate } = useLanguage();
const { data, busy, failed, reload } = useRecords(() => fetchPersonalInsights(props.today, props.timezone));

function statement(item: PersonalInsight) {
  if (item.kind === "training_rhythm" && language.value === "ru") {
    return trainingRhythm(item.sampleDays, item.comparisonDays);
  }
  return translate(item.statement);
}
</script>
<template>
  <section class="panel readiness_score">
    <h2 id="insights-heading">
      {{ t('patternsInYourRecords') }}
    </h2>
    <ReadState
      :busy="busy"
      :failed="failed"
      :message="t('observationsUnavailable')"
      @retry="reload"
    >
      <p v-if="!data?.insights.length">
        {{ t('notEnoughRecordsToIdentifyAPattern') }}
      </p>
      <article
        v-for="item in data?.insights"
        :key="item.kind"
        class="insight-card"
      >
        <h3>{{ item.kind === 'weight_direction' ? t('weight') : item.kind === 'training_rhythm' ? t('training') : t('trainingAndSleep') }}</h3>
        <p>{{ statement(item) }}</p>
        <small>{{ date(item.from) }} — {{ date(item.to) }}</small>
        <details>
          <summary>{{ t('evidenceAndLimits') }}</summary>
          <p>{{ t('sampleDays') }} · {{ item.sampleDays }} · {{ t('comparisonDays') }} · {{ item.comparisonDays }}</p>
          <p>{{ t('uncertainty') }} · {{ item.uncertainty === 'moderate' ? t('moderate') : t('high') }}</p>
          <p>{{ translate(item.limitation) }}</p>
          <p>{{ insightSources(item, language) }}</p>
          <EvidenceRecord
            v-for="source in insightEvidenceLinks(item, language)"
            :key="source.href"
            :label="source.label"
            :href="source.href"
            :timezone="props.timezone"
          />
          <p v-if="item.evidence.externalActivityIds.length">
            {{ t('connectedActivitiesHaveNoDetailPage') }}
          </p>
        </details>
      </article>
    </ReadState>
  </section>
</template>
