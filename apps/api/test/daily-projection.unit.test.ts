import { describe, expect, it, vi } from "vitest";

import { DailyProjectionService } from "../src/daily-projections/daily-projection.service.js";

describe("DailyProjectionService", () => {
  it("composes current facts without a day lifecycle state", async () => {
    const service = new DailyProjectionService(
      { listForLocalDate: vi.fn().mockResolvedValue([]) } as never,
      { listForLocalDate: vi.fn().mockResolvedValue([]) } as never,
      {
        getFiberTarget: vi.fn().mockResolvedValue({ fiberTargetG: 30 }),
        dailyTotals: vi.fn().mockResolvedValue({
          mealCount: 0,
          totals: { caloriesKcal: null, proteinG: null, fatG: null, carbsG: null },
          nutritionCompleteness: "complete",
          incompleteMealCount: 0
        }),
        listMealsForLocalDate: vi.fn().mockResolvedValue([])
      } as never,
      { listWorkoutSessionsForLocalDate: vi.fn().mockResolvedValue([]) } as never,
      {
        listObservationsForLocalDate: vi.fn().mockResolvedValue([]),
        listAssessmentsForLocalDate: vi.fn().mockResolvedValue([])
      } as never,
      { listForLocalDate: vi.fn().mockResolvedValue({ items: [], nextCursor: null }) } as never,
      { listForLocalDate: vi.fn().mockResolvedValue([]) } as never
    );

    const projection = await service.projection({
      localDate: "2026-08-29",
      timezone: "Europe/Moscow"
    });

    expect(projection).toMatchObject({
      localDate: "2026-08-29",
      timezone: "Europe/Moscow",
      snapshot: {
        physical: { weightMeasurements: [], bodyMeasurementSessions: [] },
        nutrition: { fiberTargetG: 30, totals: { mealCount: 0, caloriesKcal: null }, meals: [] },
        training: { workoutSessions: [] },
        recovery: { observations: [], assessments: [] },
        coaching: { recommendations: [] }
      }
    });
    expect(projection).not.toHaveProperty("state");
    expect(projection).not.toHaveProperty("closure");
    expect(Number.isNaN(Date.parse(projection.asOf))).toBe(false);
  });
  it("compares seven prior local dates using recorded energy and only Garmin total expenditure", async () => {
    const item = (caloriesKcal: number | null) => ({ nutrients: { caloriesKcal } });
    const meals = vi.fn().mockResolvedValue([
      { localDate: "2026-10-25", items: [item(1800)] },
      { localDate: "2026-10-26", items: [item(1000), item(null)] },
      { localDate: "2026-10-27", items: [item(1900)] },
      { localDate: "2026-10-29", items: [item(0)] },
      { localDate: "2026-10-30", items: [item(1750)] }
    ]);
    const weights = vi.fn().mockResolvedValue([
      { localDate: "2026-10-18", weightKg: 82 },
      { localDate: "2026-10-25", weightKg: 80 },
      { localDate: "2026-10-25", weightKg: 82 },
      { localDate: "2026-10-26", weightKg: 79 }
    ]);
    const day = (localDate: string, totalExpenditureKcal: number | null, provider = "garmin_personal") => ({
      localDate, provider, withdrawn: false,
      values: { totalExpenditureKcal, activeExpenditureKcal: 600, restingExpenditureKcal: 1600 }
    });
    const fitness = vi.fn().mockResolvedValue({ items: [
      day("2026-10-25", 2000), day("2026-10-26", 2100), day("2026-10-27", null),
      day("2026-10-28", 2100), day("2026-10-29", 900, "intervals_icu"),
      day("2026-10-29", 1000), day("2026-10-30", 2400)
    ] });
    const service = new DailyProjectionService(
      { listForLocalDateRange: weights } as never, {} as never,
      { listMealsForLocalDateRange: meals } as never, {} as never, {} as never, {} as never, {} as never,
      { isConfigured: () => true, fitness } as never
    );
    const result = await service.recentEnergyBalance({
      localDate: "2026-10-31", timezone: "Europe/Berlin", incompleteIntakeDates: ["2026-10-30"]
    });
    expect(fitness).toHaveBeenCalledWith({ fromDate: "2026-10-24", toDate: "2026-10-30" });
    expect(weights).toHaveBeenCalledWith("2026-10-17", "2026-10-30");
    expect(result.days).toMatchObject([
      { localDate: "2026-10-24", intakeKcal: null, balanceKcal: null },
      { localDate: "2026-10-25", balanceKcal: -200 },
      { localDate: "2026-10-26", intakeKcal: 1000, intakeCoverage: "partial", balanceKcal: null },
      { localDate: "2026-10-27", garminTotalExpenditureKcal: null, balanceKcal: null },
      { localDate: "2026-10-28", intakeCoverage: "no_meals", balanceKcal: null },
      { localDate: "2026-10-29", intakeKcal: 0, balanceKcal: -1000 },
      { localDate: "2026-10-30", intakeCoverage: "partial", balanceKcal: null }
    ]);
    expect(result).toMatchObject({
      accumulatedBalanceKcal: -1200, balanceDayCount: 2, averageWeightKg: 80,
      balanceCoverage: { provisionalDayCount: 2, confirmedDayCount: 0, unavailableDayCount: 5, confirmedAccumulatedBalanceKcal: null },
      weightDayCount: 2, previousAverageWeightKg: 82, previousWeightDayCount: 1
    });
  });

  it("checks the reported local cutoff without relying on the profile timezone across DST", async () => {
    const asOf = "2026-10-30T00:00:00Z";
    const day = (localDate: string, observedThrough: string, observedThroughLocal: string | null, activeExpenditureKcal: number | null = 0) => ({
      localDate, provider: "garmin_personal", timezone: "UTC", withdrawn: false,
      values: { totalExpenditureKcal: 1900, activeExpenditureKcal, restingExpenditureKcal: 1900 },
      energyEvidence: { updatedAt: asOf, observedThrough, observedThroughLocal }
    });
    const service = new DailyProjectionService(
      { listForLocalDateRange: vi.fn().mockResolvedValue([]) } as never, {} as never,
      { listMealsForLocalDateRange: vi.fn().mockResolvedValue([]) } as never,
      {} as never, {} as never, {} as never, {} as never,
      { isConfigured: () => true, fitness: vi.fn().mockResolvedValue({ items: [
        day("2026-10-25", "2026-10-25T23:00:00Z", "2026-10-26T00:00:00.000"),
        day("2026-10-26", "2026-10-26T22:00:00Z", "2026-10-26T23:00:00.000"),
        day("2026-10-27", "2026-10-27T23:00:00Z", "2026-10-28T00:00:00.000", null),
        day("2026-10-28", "2026-10-30T23:00:00Z", "2026-10-29T00:00:00.000"),
        day("2026-10-29", "2026-10-29T23:00:00Z", null)
      ] }) } as never
    );
    const { days } = await service.recentEnergyBalance({ localDate: "2026-10-31", timezone: "UTC" });
    expect(days.slice(1, 6)).toMatchObject([
      { garminExpenditure: { status: "complete_by_available_evidence", dayBoundaryReached: true, activeKcal: 0 }, balanceStatus: "unavailable" },
      { garminExpenditure: { status: "provisional", dayBoundaryReached: false } },
      { garminExpenditure: { status: "provisional", dayBoundaryReached: true, activeKcal: null } },
      { garminExpenditure: { status: "provisional", dayBoundaryReached: false } },
      { garminExpenditure: { status: "provisional", dayBoundaryReached: false, observedThroughLocal: null } }
    ]);
  });
});
