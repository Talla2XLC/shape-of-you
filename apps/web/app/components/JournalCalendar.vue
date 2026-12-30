<script setup lang="ts">
import { dayRoute, fetchProgressOverview } from "~/lib/progress";
import { metrics } from "~/lib/locale";

const props = defineProps<{ today: string; timezone: string }>();
const { date, t, language } = useLanguage();
const month = useState("journal-month", () => props.today.slice(0, 7));
const first = computed(() => month.value + "-01");
function offset(months: number, day = 1) {
  const value = new Date(first.value);
  value.setUTCMonth(value.getUTCMonth() + months, day);
  return value.toISOString().slice(0, 10);
}
const last = computed(() => offset(1, 0));
const { data, busy, failed, reload } = useRecords(signal =>
  fetchProgressOverview(first.value, last.value > props.today ? props.today : last.value, props.timezone, signal)
);
watch(month, reload);
const categories = ["weight_kg", "calories_kcal", "workout_session_count", "readiness_score", "body", "recovery", "recommendation"] as const;
function labelFor(key: typeof categories[number]) {
  if (key === "body") return t('bodyMeasurements');
  if (key === "recovery") return t('recovery');
  if (key === "recommendation") return t('coach');
  return metrics[key][language.value][0];
}
const days = computed(() => {
  const records = new Map(data.value?.days.map(item => [item.localDate, item.facts]));
  return Array.from({ length: Number(last.value.slice(-2)) }, (_, index) => {
    const day = offset(0, index + 1);
    const facts = records.get(day);
    const flags = facts ? [facts.weightMeasurements, facts.meals, facts.workoutSessions, facts.recoveryAssessments, facts.bodyMeasurementSessions, facts.recoveryObservations, facts.coachingRecommendations] : [];
    const marks = categories.filter((_, i) => flags[i]);
    return { day, facts, marks, label: [date(day), ...marks.map(labelFor)].join(", ") };
  });
});
function shift(delta: number) { month.value = offset(delta).slice(0, 7); }
</script>
<template>
  <section>
    <h1>{{ t('journal') }}</h1>
    <div class="columns">
      <section class="panel">
        <div class="row between">
          <button
            type="button"
            class="round"
            :aria-label="t('previousMonth')"
            @click="shift(-1)"
          >
            ‹
          </button>
          <h2 aria-live="polite">
            {{ date(first, { month: 'long', year: 'numeric' }) }}
          </h2>
          <button
            type="button"
            class="round"
            :disabled="month >= today.slice(0, 7)"
            :aria-label="t('nextMonth')"
            @click="shift(1)"
          >
            ›
          </button>
        </div>
        <ReadState
          :busy="busy"
          :failed="failed"
          :message="t('couldNotLoadThisMonth')"
          @retry="reload"
        >
          <div class="calendar">
            <small
              v-for="name in t('moTuWeThFrSaSu').split(' ')"
              :key="name"
            >{{ name }}</small>
            <span
              v-for="blank in (new Date(first).getUTCDay()+6)%7"
              :key="blank"
            />
            <template
              v-for="(item, i) in days"
              :key="item.day"
            >
              <NuxtLink
                v-if="item.facts"
                :aria-label="item.label"
                :aria-current="item.day === today ? 'date' : undefined"
                :to="dayRoute(item.day, timezone)"
              >
                {{ i + 1 }}
                <span class="dots"><i
                  v-for="mark in item.marks"
                  :key="mark"
                  :class="mark"
                /></span>
              </NuxtLink>
              <small v-else>{{ i + 1 }}</small>
            </template>
          </div>
          <div class="row legend">
            <small
              v-for="mark in categories"
              :key="mark"
            ><i :class="mark" /> {{ labelFor(mark) }}</small>
          </div>
        </ReadState>
      </section>
      <section
        v-if="data"
        class="panel"
      >
        <h2>{{ t('recordedDays') }}</h2>
        <p v-if="!data.days.length">
          {{ t('noEntriesThisMonth') }}
        </p>
        <NuxtLink
          v-for="entry in data.days"
          :key="entry.localDate"
          class="item"
          :to="dayRoute(entry.localDate, timezone)"
        >
          <span>{{ date(entry.localDate) }}
            <small>{{ days.find(day => day.day === entry.localDate)?.marks.map(labelFor).join(" · ") }}</small>
          </span><AppIcon name="next" />
        </NuxtLink>
      </section>
    </div>
  </section>
</template>
<style scoped>
.calendar { display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); gap:4px; margin:18px 0; text-align:center; }
.calendar > * { display:grid; place-content:center; min-height:44px; }
.calendar a { background:var(--back); border-radius:12px; color:var(--ink); }
.calendar [aria-current] { outline:2px solid var(--accent); }
.body { --tone: #9c68b4; }
.recovery { --tone: #289b9b; }
.recommendation { --tone: #c97b32; }
.item small { display: block; margin-top: 4px; }
.dots { display:flex; flex-wrap:wrap; max-width:30px; gap:2px; min-height:6px; justify-content:center; }
i { display:inline-block; background:var(--tone); border-radius:50%; width:6px; height:6px; }
.legend { flex-wrap:wrap; }
</style>
