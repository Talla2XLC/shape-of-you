<script setup lang="ts">
import type { DailyProjection } from "~/lib/day-api";
import type { ProgressMetricKey } from "~/lib/progress";
import { mealCount, metrics } from "~/lib/locale";

const props = defineProps<{ projection: DailyProjection; selected?: ProgressMetricKey }>();
const emit = defineEmits<{ select: [key: ProgressMetricKey] }>();
const { t, number, language } = useLanguage();
const facts = computed(() => {
  const { physical, nutrition, training, recovery } = props.projection.snapshot;
  const weight = physical.weightMeasurements.at(0)?.weightKg;
  const meals = nutrition.totals;
  const imported = nutrition.connectedDay?.values.consumedCaloriesKcal;
  const mealNote = meals.mealCount ? mealCount(meals.mealCount, language.value)
    : imported != null ? t('fromDevice') : t('noRecords');
  const workouts = training?.workoutSessions.length;
  const assessment = recovery?.assessments.at(0);
  const risks: Record<string, string> = { low: t('lowRisk'), moderate: t('moderateRisk'), blocked: t('blockedRisk'), high: t('highRisk') };
  const missing = t('noRecords');
  return [
    { key: "weight_kg", value: weight, note: weight == null ? t('noMeasurement') : t('measured') },
    { key: "calories_kcal", value: meals.mealCount ? meals.caloriesKcal : imported, note: mealNote },
    { key: "workout_session_count", value: workouts, note: workouts ? t('completed') : missing },
    { key: "readiness_score", value: assessment?.readinessScore, note: assessment ? risks[assessment.riskLevel] ?? assessment.riskLevel : t('noAssessment') }
  ] as const;
});
</script>

<template>
  <div
    class="facts"
    :class="{ 'facts-list': !selected }"
  >
    <component
      :is="selected ? 'button' : 'div'"
      v-for="fact in facts"
      :key="fact.key"
      :class="['fact', fact.key]"
      :aria-pressed="selected ? selected === fact.key : undefined"
      @click="selected && emit('select', fact.key)"
    >
      <span class="row"><AppIcon :name="fact.key" />{{ metrics[fact.key][language][0] }}<AppIcon
        v-if="selected"
        name="next"
      /></span>
      <strong>{{ fact.value == null ? "—" : number(fact.value) }} <small v-if="fact.value != null">{{ metrics[fact.key][language][1] }}</small></strong>
      <small>{{ fact.note }}</small>
    </component>
  </div>
</template>
