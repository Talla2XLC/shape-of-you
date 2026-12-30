<script setup lang="ts">
import { dayApi } from "~/lib/day-api";
import { dayRoute, isIanaTimezone, isLocalDate } from "~/lib/progress";

definePageMeta({ middleware: "api-session", key: route => route.fullPath });
const { t, date, timestamp } = useLanguage();
const route = useRoute();
const timezone = isIanaTimezone(route.query.timezone) ? route.query.timezone : useState<string | null>("calendar-zone").value || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const day = isLocalDate(route.params.localDate) ? route.params.localDate : "";
function adjacentDay(offset: number) {
  const value = new Date(day);
  value.setUTCDate(value.getUTCDate() + offset);
  return dayRoute(value.toISOString().slice(0, 10), timezone);
}
const selection = ref(day);
const { data, busy, failed, reload } = useRecords(signal => day ? dayApi.projection(day, timezone, signal) : Promise.resolve(null));
function changeDate() {
  if (isLocalDate(selection.value)) void navigateTo(dayRoute(selection.value, timezone));
  else selection.value = day;
}
</script>
<template>
  <section>
    <NuxtLink to="/journal">
      ← {{ t('journal') }}
    </NuxtLink>
    <h1 class="day-heading">
      {{ day ? date(day) : t('dailyRecord') }}
    </h1>
    <div class="columns">
      <div class="stack">
        <label class="field">{{ t('date') }}<input
          v-model="selection"
          type="date"
          @change="changeDate"
        ></label>
        <p
          v-if="!day"
          role="alert"
        >
          {{ t('chooseAValidCalendarDate') }}
        </p>
        <ReadState
          v-else
          :busy="busy"
          :failed="failed"
          :message="t('theDailyRecordIsUnavailable')"
          @retry="reload"
        >
          <section
            v-if="data"
            class="panel day-card"
          >
            <h2>{{ t('daySummary') }}</h2>
            <small>{{ t('checked') }} {{ timestamp(data.asOf, timezone) }} · {{ timezone }}</small>
            <DayFacts :projection="data" />
            <DayDetails :snapshot="data.snapshot" />
            <div class="row between">
              <NuxtLink :to="adjacentDay(-1)">
                ← {{ t('earlier') }}
              </NuxtLink>
              <NuxtLink :to="adjacentDay(1)">
                {{ t('later') }} →
              </NuxtLink>
            </div>
          </section>
        </ReadState>
      </div>
      <CoachCard />
    </div>
  </section>
</template>
