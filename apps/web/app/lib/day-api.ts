import { journalRequest } from "./session-scope";
import type { DailyProjection } from "../../../../packages/contracts/src/daily-projection";
export type { DailyProjection } from "../../../../packages/contracts/src/daily-projection";

export class DayApiError extends Error {
  public constructor(public readonly status: number) { super("Daily request was not accepted"); }
}

/** Same-origin browser adapter for the published daily projection contract. */
export const dayApi = {
  async projection(localDate: string, timezone: string, signal?: AbortSignal): Promise<DailyProjection> {
    const query = new URLSearchParams({ localDate, timezone });
    const response = await journalRequest("/api/v1/day-projections?" + query, {
      signal: signal ?? null
    });
    if (!response.ok) throw new DayApiError(response.status);
    return await response.json() as DailyProjection;
  }
};
