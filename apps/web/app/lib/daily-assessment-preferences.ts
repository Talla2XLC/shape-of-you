import { journalRequest } from "./session-scope";

/** Browser-visible subset of Person preferences used for day context. */
export interface DailyAssessmentPreferences {
  readonly timezone: string | null;
  readonly updatedAt: string;
}

function browserTimezone(): string | null {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (!timezone || timezone.length > 64) return null;
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone }).format();
    return timezone;
  } catch {
    return null;
  }
}

async function requestPreferences(
  init: RequestInit = {}
): Promise<DailyAssessmentPreferences> {
  const response = await journalRequest("/api/v1/daily-assessment/preferences", init);
  if (!response.ok) throw Object.assign(new Error("Daily context preferences unavailable"), {
    status: response.status
  });
  return await response.json() as DailyAssessmentPreferences;
}

let bootstrap: Promise<string | null> | null = null;
let savedZone: string | null = null;

/** Reads the persisted zone without bootstrapping a missing preference from this device. */
export async function readCalendarTimezone(): Promise<string | null> {
  const { timezone } = await requestPreferences();
  if (timezone !== null) new Intl.DateTimeFormat("en", { timeZone: timezone });
  return timezone;
}

/** Synchronizes the navigation cache only after the caller accepts the latest read. */
export function acceptCalendarTimezone(timezone: string | null) {
  savedZone = timezone;
}

/** Updates the shared day context only after explicit user selection. */
export async function saveCalendarTimezone(timezone: string): Promise<string> {
  const result = await requestPreferences({ method: "PUT", body: JSON.stringify({ timezone }) });
  if (result.timezone !== timezone) throw new Error("Unconfirmed calendar timezone");
  savedZone = result.timezone;
  return savedZone;
}

/** Prefer the saved calendar context, bootstrapping from the device only when unset. */
export function ensureDailyAssessmentTimezone(refresh = false): Promise<string | null> {
  if (savedZone && !refresh) return Promise.resolve(savedZone);
  bootstrap ??= (async () => {
    const preferences = await requestPreferences();
    if (preferences.timezone !== null) return preferences.timezone;
    const timezone = browserTimezone();
    if (timezone === null) return null;
    return (await requestPreferences({
      method: "PUT",
      body: JSON.stringify({ timezone, ifTimezoneUnset: true })
    })).timezone;
  })().then(
    value => {
      if (!value) return null;
      new Intl.DateTimeFormat("en", { timeZone: value });
      savedZone = value;
      return value;
    }
  ).catch(
    () => savedZone
  ).finally(() => { bootstrap = null; });
  return bootstrap;
}
