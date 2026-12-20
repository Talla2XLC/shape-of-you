import { describe, expect, it } from "vitest";
import { bodyBatteryPoint, bodyMeasurements, connectedDay, dailyMetrics, naps, nutritionIntake, sleepDetails } from "../src/integrations/garmin-personal/normalizers.js";

const date = "2026-01-20";
const timezone = "Europe/Moscow";
const stamp = Date.parse("2026-01-20T12:00:00Z");
const descriptors = [
  { bodyBatteryValueDescriptorKey: "bodyBatteryLevel", bodyBatteryValueDescriptorIndex: 0 },
  { bodyBatteryValueDescriptorKey: "timestamp", bodyBatteryValueDescriptorIndex: 2 }
];

describe("Garmin typed normalization", () => {
  it("preserves stage and verified sleep-need minutes with the provider qualifier", () => {
    expect(sleepDetails({ sleepTimeSeconds: 24000, deepSleepSeconds: 3600, lightSleepSeconds: 12000, remSleepSeconds: 8400,
      awakeSleepSeconds: 1200, sleepNeed: { actual: 480 }, nextSleepNeed: { actual: 490, baseline: 470 }, sleepAlignment: { sleepNeedBaselineMins: 470 }, breathingDisruptionSeverity: "LOW" }))
      .toEqual({ type: "sleep", sleepKind: "main_sleep", totalSleepMinutes: 400, sleepQuality: null, deepSleepMinutes: 60, lightSleepMinutes: 200,
        remSleepMinutes: 140, awakeSleepMinutes: 20, sleepNeedBaselineMinutes: 470, sleepNeedMinutes: 480, nextSleepNeedMinutes: 490, nextSleepNeedBaselineMinutes: 470, breathingDisruptionSeverity: "LOW" });
    expect(sleepDetails({ napTimeSeconds: 900 })).toBeNull();
    expect(() => sleepDetails({ sleepTimeSeconds: 86401 })).toThrow();
  });

  it("keeps real nap intervals separate and skips duration-only naps", () => {
    const interval = { calendarDate: date, napTimeSec: 1200, napStartTimestampGMT: `${date}T12:00:00`, napEndTimestampGMT: `${date}T12:20:00` };
    expect(naps({ dailyNapDTOS: [interval, { calendarDate: date, napTimeSec: 600 }] }, date, timezone)).toEqual([
      { identity: `${date}T12:00:00.000Z`, observedFrom: `${date}T12:00:00.000Z`, observedUntil: `${date}T12:20:00.000Z`, totalSleepMinutes: 20 }
    ]);
    expect(() => naps({ dailyNapDTOS: [interval, interval] }, date, timezone)).toThrow();
  });

  it("uses descriptor indices and the real latest sample rather than extrema or fetch time", () => {
    const point = bodyBatteryPoint([{ date, bodyBatteryValueDescriptorDTOList: descriptors, bodyBatteryValuesArray: [[70, "x", stamp], [65, "x", stamp + 60000]] }], date, timezone);
    expect(point).toEqual({ value: 65, observedAt: "2026-01-20T12:01:00.000Z" });
    expect(bodyBatteryPoint(null, date, timezone)).toBeNull();
  });

  it("refuses malformed, descending, or mislabeled Body Battery series", () => {
    const row = { date, bodyBatteryValueDescriptorDTOList: descriptors };
    expect(() => bodyBatteryPoint([{ ...row, bodyBatteryValuesArray: [[50, "x", stamp], [55, "x", stamp - 1]] }], date, timezone)).toThrow();
    expect(() => bodyBatteryPoint([{ ...row, bodyBatteryValuesArray: [[101, "x", stamp]] }], date, timezone)).toThrow();
    expect(() => bodyBatteryPoint([{ ...row, date: "2026-01-19", bodyBatteryValuesArray: [] }], date, timezone)).toThrow();
    expect(bodyBatteryPoint([{ ...row, bodyBatteryValuesArray: [[50, "x", Date.parse("2026-01-20T22:00:00Z")]] }], date, timezone)).toBeNull();
  });

  it("keeps objective stress, daily oxygen and accumulated battery independent", () => {
    expect(dailyMetrics({ stress: { avgLevel: 20, maxLevel: 80, restDurationInMillis: 90000, lowStressDurationInMillis: 0 },
      bodyBattery: { chargedValue: 130, drainedValue: 125 }, respiration: { avgValue: 14 }, pulseOx: { avgValue: 97, minValue: 91 } }))
      .toEqual(expect.arrayContaining([
        { type: "metric", metric: "stress_rest_minutes", value: 1.5, unit: "minute" },
        { type: "metric", metric: "stress_low_minutes", value: 0, unit: "minute" },
        { type: "metric", metric: "body_battery_charged", value: 130, unit: "score" },
        { type: "metric", metric: "daily_respiration_rate", value: 14, unit: "breaths_per_minute" },
        { type: "metric", metric: "daily_minimum_oxygen_saturation", value: 91, unit: "percent" }
      ]));
    expect(dailyMetrics({})).toEqual([]);
    expect(() => dailyMetrics({ stress: { avgLevel: -1 } })).toThrow();
  });

  it("uses the primary hydration source once and leaves expenditure separate from intake", () => {
    const observedThrough = new Date(stamp).toISOString();
    const day = connectedDay({ calories: { burnedTotal: 2100, burnedActive: 500 }, hydration: { consumedInFractionalMl: 1250.5 }, movement: { steps: { distanceInMeters: 4000 }, floorsAscended: { value: 7 } } }, date, timezone,
      { observedThrough, observedThroughLocal: `${date}T15:00:00.000` });
    expect(day.nutrition).toEqual({ hydration: { consumedFluidMl: 1250.5 } });
    expect(day.fitness?.energyObservedThrough).toBe(observedThrough);
    expect(day.fitness?.energyMovement).toMatchObject({ activeExpenditureKcal: 500, totalExpenditureKcal: 2100, restingExpenditureKcal: null, movementDistanceMeters: 4000, floorsUp: 7 });
    expect(day.nutrition).not.toHaveProperty("intake");
  });

  it("preserves the distinction between an omitted calories section and an explicit zero", () => {
    const movement = connectedDay({ movement: { steps: { distanceInMeters: 10 } } }, date, timezone,
      { observedThrough: new Date(stamp).toISOString(), observedThroughLocal: `${date}T15:00:00.000` });
    expect(movement.fitness?.energyMovement).not.toHaveProperty("totalExpenditureKcal");
    expect(movement.fitness).not.toHaveProperty("energyObservedThrough");
    const energy = connectedDay({ calories: { burnedActive: 0, burnedTotal: 0 } }, date, timezone);
    expect(energy.fitness).toMatchObject({ energyObservedThrough: null,
      energyMovement: { totalExpenditureKcal: 0, activeExpenditureKcal: 0, restingExpenditureKcal: null } });
  });

  it("does not treat empty logs or goals as measured intake zero", () => {
    expect(nutritionIntake({ mealDate: date, dailyNutritionContent: { calories: 0, protein: 0, fat: 0, carbs: 0 }, dailyNutritionGoals: { calories: 2000 }, loggedFoodsWithServingSizes: [] }, date)).toBeNull();
    expect(nutritionIntake({ mealDate: date, dailyNutritionContent: { calories: 300, protein: 10 } }, date))
      .toEqual({ consumedCaloriesKcal: 300, proteinGrams: 10, fatGrams: null, carbohydrateGrams: null });
    expect(() => nutritionIntake({ mealDate: "2026-01-19" }, date)).toThrow();
  });

  it("normalizes Garmin weight, muscle and bone masses from grams while preserving percentages", () => {
    expect(bodyMeasurements([{ calendarDate: date, timestampGMT: stamp, weight: 80125, bmi: 24, bodyFat: 20, bodyWater: 55, muscleMass: 42125, boneMass: 3125 }], [date], timezone))
      .toEqual([{ identity: "2026-01-20T12:00:00.000Z", localDate: date, timezone, providerCalendarDate: date, measuredAt: "2026-01-20T12:00:00.000Z", weightKg: 80.125,
        composition: { bmi: 24, bodyFatPercent: 20, bodyWaterPercent: 55, muscleMassKg: 42.125, boneMassKg: 3.125 } }]);
    expect(() => bodyMeasurements([{ calendarDate: date, weight: 80.125 }], [date], timezone)).toThrow();
    expect(() => bodyMeasurements([{ calendarDate: date, weight: 700001 }], [date], timezone)).toThrow();
    expect(bodyMeasurements([{ calendarDate: date, bmi: 24 }], [date], timezone)[0]).toMatchObject({ weightKg: null, measuredAt: null });
    expect(bodyMeasurements([], [date], timezone)).toEqual([]);
  });

  it("keeps the original UTC timestamp and resolves each weigh-in's observed local offset", () => {
    const utc = Date.parse("2026-12-24T18:30:00Z");
    const localDate = "2026-12-25";
    const record = { timestampGMT: utc, date: utc + 7 * 3600000, calendarDate: localDate, weight: 80000 };
    const dates = ["2026-12-24", localDate];
    const expected = { identity: "2026-12-24T18:30:00.000Z", measuredAt: "2026-12-24T18:30:00.000Z", localDate, observedOffsetMinutes: 420 };
    expect(bodyMeasurements([record], dates, "Asia/Bangkok")[0]).toMatchObject({ ...expected, timezone: "Asia/Bangkok" });
    expect(bodyMeasurements([record], dates, "Europe/Moscow", "Asia/Bangkok")[0]).toMatchObject({ ...expected, timezone: "Asia/Bangkok" });
    expect(bodyMeasurements([record], dates, "Europe/Moscow", "Europe/Moscow")[0]).toMatchObject({ ...expected, timezone: "+07:00" });
    const fractional = { ...record, date: utc + 345 * 60000, calendarDate: localDate };
    expect(bodyMeasurements([fractional], dates, null)[0]).toMatchObject({ ...expected, observedOffsetMinutes: 345, timezone: "+05:45" });
  });

  it("corroborates historical DST at the measured instant and rejects inconsistent offset evidence", () => {
    const summer = Date.parse("2026-07-01T22:30:00Z");
    const record = { timestampGMT: summer, date: summer + 2 * 3600000, calendarDate: "2026-07-02", weight: 80000 };
    expect(bodyMeasurements([record], ["2026-07-02"], "Europe/Belgrade")[0]).toMatchObject({ timezone: "Europe/Belgrade", observedOffsetMinutes: 120, localDate: "2026-07-02" });
    for (const invalidDate of [summer + 2 * 3600000 + 1, summer + 15 * 3600000, summer - 13 * 3600000]) {
      expect(() => bodyMeasurements([{ ...record, date: invalidDate }], ["2026-07-02"], "Europe/Belgrade")).toThrow();
    }
    expect(() => bodyMeasurements([{ ...record, calendarDate: "2026-07-01" }], ["2026-07-01", "2026-07-02"], "Europe/Belgrade")).toThrow();
    expect(() => bodyMeasurements([{ ...record, date: undefined }], ["2026-07-02"], "UTC")).toThrow();
  });

  it("keeps usable values when individual composition fields are missing or unusable", () => {
    expect(bodyMeasurements([{ calendarDate: date, bodyFat: 20 }], [date], timezone)).toMatchObject([
      { weightKg: null, composition: { bmi: null, bodyFatPercent: 20, bodyWaterPercent: null } }
    ]);
    expect(bodyMeasurements([{ calendarDate: date, weight: 80000, bodyFat: 0, bodyWater: 5500, muscleMass: 0, boneMass: 800000 }], [date], timezone)).toMatchObject([
      { weightKg: 80, composition: null }
    ]);
    expect(bodyMeasurements([{ calendarDate: date, weight: 80000, bmi: 24 }], [date], timezone)).toMatchObject([
      { weightKg: 80, composition: { bmi: 24, bodyFatPercent: null, bodyWaterPercent: null, muscleMassKg: null, boneMassKg: null } }
    ]);
  });
});
