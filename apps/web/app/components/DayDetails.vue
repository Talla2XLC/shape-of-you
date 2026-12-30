<script setup lang="ts">
import type { DailyProjection } from "~/lib/day-api";

const props = defineProps<{ snapshot: DailyProjection["snapshot"] }>();
const { t, number } = useLanguage();
const sections = computed(() => {
  const { nutrition, physical, training, contextNotes, recovery, coaching } = props.snapshot;
  const groups: { title: string; lines: string[] }[] = [];
  function add(title: string, lines: string[]) {
    if (lines.length) groups.push({ title, lines });
  }
  const grams = t('g');
  const kcal = t('kcal');
  const kg = t('kg');
  function values(rows: [string, number | null | undefined, string][]) {
    return rows.flatMap(([label, value, unit]) => value == null ? [] : [label + " · " + number(value) + " " + unit]);
  }
  const measures: Record<string, string> = {
    waist: t('waist'), hips: t('hips'), chest: t('chest'),
    biceps: t('biceps'), thigh: t('thigh')
  };
  if (physical.weightMeasurements.length > 1) {
    add(t('weightMeasurements'), physical.weightMeasurements.map(item => number(item.weightKg) + " " + kg));
  }
  for (const session of physical.bodyMeasurementSessions ?? []) {
    add(t('bodyMeasurements'), session.values.map(item =>
      (measures[item.metric] ?? item.metric) + " · " + number(item.value) + " " + t('cm')));
  }
  for (const { values: body } of physical.bodyCompositionObservations ?? []) {
    add(t('bodyComposition'), values([
      [t('bodyFat'), body.bodyFatPercent, "%"], [t('water'), body.bodyWaterPercent, "%"],
      [t('muscleMass'), body.muscleMassKg, kg], [t('boneMass'), body.boneMassKg, kg],
      [t('bmi'), body.bmi, ""]
    ]));
  }
  const mealLabels: Record<string, string> = {
    breakfast: t('breakfast'), lunch: t('lunch'), dinner: t('dinner'),
    snack: t('snack'), other: t('otherMeal')
  };
  const totals = nutrition.totals;
  const protein = t('protein');
  const fat = t('fat');
  const carbs = t('carbohydrates');
  if (totals.mealCount) {
    add(t('meals'), [
      ...(nutrition.meals ?? []).map(item => mealLabels[item.kind] ?? t('meal')),
      ...values([[protein, totals.proteinG, grams], [fat, totals.fatG, grams], [carbs, totals.carbsG, grams],
        [t('fibre'), totals.fiberG, grams]]),
      ...(totals.nutritionCompleteness === "partial" ? [t('someValuesAreMissing')] : [])
    ]);
  }
  const connected = nutrition.connectedDay?.values;
  if (connected) {
    add(t('nutritionFromDevice'), [
      ...values([[t('calories'), connected.consumedCaloriesKcal, kcal],
        [protein, connected.proteinGrams, grams], [fat, connected.fatGrams, grams],
        [carbs, connected.carbohydrateGrams, grams], [t('fluids'), connected.consumedFluidMl, t('ml')]]),
      ...(totals.mealCount ? [t('shownSeparatelyFromMeals')] : [])
    ]);
  }
  add(t('workouts'), (training?.workoutSessions ?? []).map(item => item.workoutName || t('workout')));
  for (const { values: fitness } of training?.connectedDailyFitness ?? []) {
    add(t('activityFromDevice'), values([
      [t('activeEnergy'), fitness.activeExpenditureKcal, kcal],
      [t('totalExpenditure'), fitness.totalExpenditureKcal, kcal],
      [t('distance'), fitness.movementDistanceMeters, t('m')],
      [t('moderateActivity'), fitness.moderateMinutes, t('min')],
      [t('vigorousActivity'), fitness.vigorousMinutes, t('min')]
    ]));
  }
  const observationLabels: Record<string, string> = {
    sleep: t('sleep'), metric: t('measurement'), subjective: t('selfReport')
  };
  add(t('recovery'), (recovery?.observations ?? []).map(item => observationLabels[item.kind] ?? t('observation')));
  const count = coaching?.recommendations?.length;
  if (count) add(t('coach'), [t('recommendations') + " · " + number(count)]);
  add(t('notes'), contextNotes?.map(item => item.text) ?? []);
  return groups;
});
</script>

<template>
  <div
    v-if="sections.length"
    class="details-grid"
  >
    <section
      v-for="(section, i) in sections"
      :key="i"
    >
      <h3>{{ section.title }}</h3>
      <p
        v-for="(line, j) in section.lines"
        :key="j"
      >
        {{ line }}
      </p>
    </section>
  </div>
</template>
<style scoped>
.details-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 214px), 1fr)); gap: 12px; margin: 18px 0; }
.details-grid section { background: var(--back); border-radius: 18px; padding: 18px; overflow-wrap: anywhere; }
.details-grid h3 { margin: 0 0 10px; font-size: 18px; }
.details-grid p { margin: 5px 0 0; white-space: pre-wrap; }
</style>
