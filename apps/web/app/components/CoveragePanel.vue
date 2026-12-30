<script setup lang="ts">
import { fetchProgressDataCoverage, coverageSummary, coverageExplanation, formatCoverageGap, formatCoverageFreshness } from "~/lib/progress";
const props = defineProps<{ today: string; timezone: string }>();
const { t, date, translate, language } = useLanguage();
const { data, busy, failed, reload } = useRecords(() => fetchProgressDataCoverage(props.today, props.timezone));
const names = computed(() => ({
  sleep: t('sleep'), hrv: t('hrv'),
  resting_heart_rate: t('restingHeartRate'), body_battery: "Body Battery",
  training: t('training'), weight: t('weight'), nutrition: t('nutrition')
}));
const statuses = computed(() => ({ good: t('good'), partial: t('partial'), sparse: t('sparse') }));
</script>
<template>
  <section class="panel">
    <h2 id="coverage-heading">
      {{ t('dataReadiness') }}
    </h2>
    <ReadState
      :busy="busy"
      :failed="failed"
      :message="t('coverageUnavailable')"
      @retry="reload"
    >
      <template v-if="data">
        <details>
          <summary>{{ t('howReadinessWorks') }}</summary>
          <p>{{ t('coverageReflectsRecordedFactsFromAnySource') }}</p>
          <p>{{ t('completedDaysOnlyThrough') }} {{ date(data.completedThrough) }} · {{ data.timezone }}</p>
        </details>
        <details
          v-for="d in data.directions"
          :key="d.key"
          class="coverage-card"
        >
          <summary>
            {{ names[d.key] }} · {{ d.coverage28.usableDays }} / 28
            <progress
              max="28"
              :value="d.coverage28.usableDays"
              :aria-label="names[d.key]"
            />
          </summary>
          <strong>{{ statuses[d.status] }}</strong>
          <p>{{ language === 'en' ? formatCoverageFreshness(d.freshnessDays) : d.lastDataDate ? t('lastEntry') + ' · ' + date(d.lastDataDate) : t('noRecords') }}</p>
          <p v-if="d.firstDataDate && d.lastDataDate">
            {{ date(d.firstDataDate) }} — {{ date(d.lastDataDate) }}
          </p>
          <p
            v-for="period in [d.coverage28,d.coverage90]"
            :key="period.windowDays"
          >
            {{ period.windowDays }} {{ t('days') }} · {{ t('usable') }} {{ period.usableDays }} · {{ t('recorded') }} {{ period.recordedDays }}
          </p>
          <p>{{ t('largestGap') }} · {{ language === 'en' ? formatCoverageGap(d.gaps.longestGapDays) : d.gaps.longestGapDays + ' ' + t('daysShort') }}</p>
          <p>{{ translate(coverageSummary(d)) }}</p>
          <p class="coverage-explanation">
            {{ translate(coverageExplanation(d)) }}
          </p>
        </details>
        <NuxtLink
          class="item"
          to="/connections"
        >
          {{ t('checkDeviceSync') }} <AppIcon name="next" />
        </NuxtLink>
      </template>
    </ReadState>
  </section>
</template>
