<script setup lang="ts">
import { dayRoute, fetchProgressOverview, trailingRange, type ProgressMetricKey } from "~/lib/progress";
import { metrics } from "~/lib/locale";

const props = defineProps<{ today: string; timezone: string }>();
const { t, date, number, language } = useLanguage();
const metric = useState<ProgressMetricKey>("metric", () => "weight_kg");
const period = useState<7 | 30 | 365>("period", () => 30);
const range = computed(() => trailingRange(props.today, period.value));
const { data, busy, failed, reload } = useRecords(signal =>
  fetchProgressOverview(range.value.from, range.value.to, props.timezone, signal)
);
watch(range, reload);
const series = computed(() => data.value?.metrics.find(item => item.key === metric.value));
const latest = computed(() => series.value?.points.at(-1));
const unit = computed(() => metrics[metric.value][language.value][1]);
</script>
<template>
  <section
    class="panel progress-chart-card"
    :class="metric"
    :aria-label="t('progressChart')"
  >
    <div class="row between chart-tools">
      <select
        v-model="metric"
        :aria-label="t('metric')"
      >
        <option
          v-for="(labels, key) in metrics"
          :key="key"
          :value="key"
        >
          {{ labels[language][0] }}
        </option>
      </select>
      <div class="period-picker">
        <button
          v-for="days in ([7,30,365] as const)"
          :key="days"
          type="button"
          :aria-pressed="period === days"
          @click="period = days"
        >
          {{ days === 7 ? t('week') : days === 30 ? t('month') : t('year') }}
        </button>
      </div>
    </div>
    <ReadState
      :busy="busy"
      :failed="failed"
      :message="t('couldNotLoadThisPeriod')"
      @retry="reload"
    >
      <template v-if="data">
        <div class="row between range">
          <small>{{ date(data.from, { month: 'short', day: 'numeric', year: 'numeric' }) }} — {{ date(data.to, { month: 'short', day: 'numeric', year: 'numeric' }) }}</small>
          <strong
            v-if="latest"
            :aria-label="t('latestSelectedMetric')"
            aria-live="polite"
          >{{ number(latest.value) }} {{ unit }}<small>{{ date(latest.localDate, { month: 'short', day: 'numeric' }) }}</small></strong>
        </div>
        <div
          v-if="!latest || !series"
          class="empty-state"
        >
          <h3>{{ t('noEntries') }}</h3>
          <p v-if="!data.days.length">
            {{ t('toGetStartedConnectGarminOrLog') }}
          </p>
          <p v-else>
            {{ t('chooseADifferentPeriodOrCheckYour') }}
          </p>
          <NuxtLink to="/connections">
            {{ t('connections') }} →
          </NuxtLink>
        </div>
        <template v-else>
          <p
            v-if="series.points.length === 1"
            role="status"
          >
            {{ t('oneEntryInThisPeriod') }} {{ t('aSecondDayWillShowATrend') }}
          </p>
          <template v-else>
            <TrendPlot
              :series="series"
              :from="data.from"
              :to="data.to"
              :label="metrics[metric][language][0] + ' ' + unit"
            />
            <small>{{ t('missingDaysStayVisibleThroughSpacing') }}</small>
          </template>
          <details
            :key="metric"
            class="entries"
            :open="series.points.length === 1"
          >
            <summary>{{ t('viewEntries') }} · {{ series.points.length }}</summary>
            <div
              role="region"
              :aria-label="t('selectedMetricValues')"
            >
              <NuxtLink
                v-for="point in [...series.points].reverse()"
                :key="point.localDate"
                class="item"
                :to="dayRoute(point.localDate, data.timezone)"
              >
                <time :datetime="point.localDate">{{ date(point.localDate) }}</time><strong>{{ number(point.value) }} {{ unit }}</strong>
              </NuxtLink>
            </div>
          </details>
        </template>
        <details
          v-if="data.days.length"
          class="entries"
        >
          <summary>{{ t('allRecordedDays') }} · {{ data.days.length }}</summary>
          <NuxtLink
            v-for="entry in data.days"
            :key="entry.localDate"
            class="item"
            :to="dayRoute(entry.localDate, data.timezone)"
          >
            {{ date(entry.localDate) }} <AppIcon name="next" />
          </NuxtLink>
        </details>
      </template>
    </ReadState>
  </section>
</template>
