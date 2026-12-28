/** Independent Garmin reads. Derived facts share the cursor of their upstream response. */
export const garminHistorySources = [
  "summary", "battery", "sleep", "pulse", "hrv", "vo2", "fitness_age", "activities", "nutrition", "weight"
] as const;

/** Storage and provider key for a single historical read family. */
export type GarminHistorySource = typeof garminHistorySources[number];

/** Map decoder failures to transport boundaries without parsing diagnostic text. */
export const decoderSources = {
  chronology: "summary", energy_movement: "summary", hydration: "summary", steps: "summary",
  daily_metrics: "summary", battery_daily: "summary", battery_point: "battery",
  naps: "sleep", activity_detail: "activities"
} as const satisfies Record<string, GarminHistorySource>;
