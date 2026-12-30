import type { ProgressMetricKey } from "./progress";

/** Supported web interface languages. */
export type Language = "en" | "ru";

/** Display names and units for the published progress metric set. */
export const metrics: Record<ProgressMetricKey, Record<Language, readonly [string, string]>> = {
  weight_kg: { en: ["Weight", "kg"], ru: ["Вес", "кг"] },
  calories_kcal: { en: ["Calories", "kcal"], ru: ["Питание", "ккал"] },
  protein_g: { en: ["Protein", "g"], ru: ["Белок", "г"] },
  workout_session_count: { en: ["Workouts", ""], ru: ["Тренировки", ""] },
  readiness_score: { en: ["Readiness", ""], ru: ["Готовность", ""] }
};

/** Localizes meal counts including Russian teens. */
export function mealCount(count: number, language: Language): string {
  if (language === "en") return count + (count === 1 ? " meal" : " meals");
  const form = new Intl.PluralRules("ru").select(count);
  return count + " " + (form === "one" ? "приём пищи" : form === "few" ? "приёма пищи" : "приёмов пищи");
}

/** Uses the two server-provided window counts, independent of English prose. */
export function trainingRhythm(current: number, previous: number): string {
  return `Дней с тренировками за последние 28 завершённых дней — ${current}, за предыдущие 28 — ${previous}.`;
}

/** Singular and plural display names for API evidence grouped by source. */
export const evidenceLabels = {
  en: {
    weight: ["Weight measurement", "weight measurements"],
    workout: ["Workout session", "workout sessions"],
    recovery: ["Recovery observation", "recovery observations"],
    connected: ["Connected activity", "connected activities"]
  },
  ru: {
    weight: ["Замер веса", "замеры веса"],
    workout: ["Тренировка", "тренировки"],
    recovery: ["Запись восстановления", "наблюдения восстановления"],
    connected: ["Импортированное занятие", "импортированные занятия"]
  }
} as const;
