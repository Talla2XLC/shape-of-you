<script setup lang="ts">
import { dayApi, DayApiError } from "~/lib/day-api";
import { dayRoute, type ProgressMetricKey } from "~/lib/progress";

const props = defineProps<{ today: string; timezone: string }>();
const { t, date, locale } = useLanguage();
const metric = useState<ProgressMetricKey>("metric", () => "weight_kg");
let automaticRetry = true;
const { data, busy, failed, reload } = useRecords(async signal => {
  try {
    return await dayApi.projection(props.today, props.timezone, signal);
  } catch (error) {
    const transient = error instanceof TypeError || (error instanceof DayApiError && [502, 503, 504].includes(error.status));
    if (!automaticRetry || !transient) throw error;
    automaticRetry = false;
    await new Promise(resolve => setTimeout(resolve, 1000));
    signal.throwIfAborted();
    return dayApi.projection(props.today, props.timezone, signal);
  }
});
</script>
<template>
  <section
    class="stack today-card"
    aria-labelledby="today-heading"
  >
    <div class="row between">
      <div>
        <p class="eyebrow">
          {{ date(today, { weekday: 'long', month: 'long', day: 'numeric' }) }}
        </p>
        <h1 id="today-heading">
          {{ t('today') }}
        </h1>
      </div>
      <NuxtLink
        class="button button-secondary"
        :to="dayRoute(today, timezone)"
      >
        {{ t('openDay') }} →
      </NuxtLink>
    </div>
    <ReadState
      :busy="busy"
      :failed="failed"
      :message="t('todaySRecordsAreUnavailable')"
      @retry="reload"
    >
      <DayFacts
        v-if="data"
        :projection="data"
        :selected="metric"
        @select="metric = $event"
      />
      <small v-if="data">{{ t('checked') }} {{ new Date(data.asOf).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', timeZone: timezone }) }} · {{ timezone }}</small>
    </ReadState>
  </section>
</template>
