import { ConnectedProviderDataService } from "../connected-provider-data/connected-provider-data.service.js";
import { Inject, Injectable, Optional } from "@nestjs/common";
import type {
  ConnectedDailyFitnessSummary,
  DailyProjection,
  DailyProjectionQuery,
  DaySnapshot,
  RecentEnergyBalance,
  RecentEnergyBalanceQuery,
  WeightMeasurement
} from "@shape-of-you/contracts";

import { BodyMeasurementSessionService } from "../body-measurement-sessions/body-measurement-session.service.js";
import { CoachingService } from "../coaching/coaching.service.js";
import { DailyContextNoteService } from "../daily-context-notes/daily-context-note.service.js";
import { assertIanaTimezone, assertLocalDate } from "../domain/date-context.js";
import { DomainValidationError } from "../domain/errors.js";
import { shiftLocalDate } from "../progress-overview/progress-data-coverage.policy.js";
import { NutritionService } from "../nutrition/nutrition.service.js";
import { RecoveryService } from "../recovery/recovery.service.js";
import { TrainingService } from "../training/training.service.js";
import { WeightMeasurementService } from "../weight-measurements/weight-measurement.service.js";

/** Composes an always-live daily view without owning or freezing domain facts. */
@Injectable()
export class DailyProjectionService {
  public constructor(
    @Inject(WeightMeasurementService) private readonly weights: WeightMeasurementService,
    @Inject(BodyMeasurementSessionService)
    private readonly bodyMeasurements: BodyMeasurementSessionService,
    @Inject(NutritionService) private readonly nutrition: NutritionService,
    @Inject(TrainingService) private readonly training: TrainingService,
    @Inject(RecoveryService) private readonly recovery: RecoveryService,
    @Inject(DailyContextNoteService)
    private readonly dailyContextNotes: DailyContextNoteService,
    @Inject(CoachingService) private readonly coaching: CoachingService,
    @Optional() @Inject(ConnectedProviderDataService) private readonly connectedData: ConnectedProviderDataService | null = null
  ) {}

  /** Returns current owning-domain facts for one exact Person-local date. */
  public async projection(query: DailyProjectionQuery): Promise<DailyProjection> {
    assertLocalDate(query.localDate);
    assertIanaTimezone(query.timezone);
    return {
      localDate: query.localDate,
      timezone: query.timezone,
      asOf: new Date().toISOString(),
      snapshot: await this.compose(query.localDate, query.timezone)
    };
  }

  /** Projects the seven local dates before the supplied anchor from current owner facts. */
  public async recentEnergyBalance(query: RecentEnergyBalanceQuery): Promise<RecentEnergyBalance> {
    assertLocalDate(query.localDate);
    assertIanaTimezone(query.timezone);
    const from = shiftLocalDate(query.localDate, -7);
    const to = shiftLocalDate(query.localDate, -1);
    const priorFrom = shiftLocalDate(query.localDate, -14);
    const incomplete = new Set(query.incompleteIntakeDates ?? []);
    for (const date of incomplete) {
      assertLocalDate(date);
      if (date < from || date > to) throw new DomainValidationError("Incomplete intake date is outside the report");
    }

    const [meals, weights, fitness] = await Promise.all([
      this.nutrition.listMealsForLocalDateRange(from, to),
      this.weights.listForLocalDateRange(priorFrom, to),
      this.connectedData?.isConfigured()
        ? this.connectedData.fitness({ fromDate: from, toDate: to })
        : { items: [] }
    ]);

    const days: RecentEnergyBalance["days"] = Array.from({ length: 7 }, (_, index) => {
      const localDate = shiftLocalDate(from, index);
      const items = meals.filter(meal => meal.localDate === localDate).flatMap(meal => meal.items);
      const calories = items.flatMap(item => item.nutrients.caloriesKcal === null ? [] : [item.nutrients.caloriesKcal]);
      const intakeKcal = calories.length ? round(calories.reduce((sum, value) => sum + value, 0)) : null;
      const intakeCoverage = incomplete.has(localDate) || calories.length < items.length ? "partial"
        : items.length === 0 ? "no_meals" : "recorded_meals_only";
      const summaries = fitness.items.filter(item =>
        item.provider === "garmin_personal" && item.localDate === localDate && !item.withdrawn);
      const summary = summaries.length === 1 ? summaries[0] : undefined;
      const garminTotalExpenditureKcal = summary?.values.totalExpenditureKcal ?? null;
      const garminExpenditure = projectGarminExpenditure(summary);
      const balanceKcal = intakeCoverage === "recorded_meals_only" && intakeKcal !== null &&
        garminTotalExpenditureKcal !== null ? round(intakeKcal - garminTotalExpenditureKcal) : null;
      const balanceStatus = balanceKcal === null ? "unavailable" : garminExpenditure.status;
      return { localDate, intakeKcal, intakeCoverage, garminTotalExpenditureKcal, garminExpenditure, balanceKcal, balanceStatus };
    });
    const balances = days.flatMap(day => day.balanceKcal === null ? [] : [day.balanceKcal]);
    const confirmedBalances = days.flatMap(day =>
      day.balanceStatus === "complete_by_available_evidence" && day.balanceKcal !== null ? [day.balanceKcal] : []);
    const currentWeight = averageWeight(weights.filter(item => item.localDate >= from));
    const previousWeight = averageWeight(weights.filter(item => item.localDate < from));
    return {
      timezone: query.timezone,
      days,
      accumulatedBalanceKcal: balances.length ? round(balances.reduce((sum, value) => sum + value, 0)) : null,
      balanceDayCount: balances.length,
      balanceCoverage: {
        confirmedDayCount: confirmedBalances.length,
        provisionalDayCount: balances.length - confirmedBalances.length,
        unavailableDayCount: days.length - balances.length,
        confirmedAccumulatedBalanceKcal: confirmedBalances.length ? round(confirmedBalances.reduce((sum, value) => sum + value, 0)) : null
      },
      averageWeightKg: currentWeight.average,
      weightDayCount: currentWeight.days,
      previousAverageWeightKg: previousWeight.average,
      previousWeightDayCount: previousWeight.days
    };
  }

  private async compose(localDate: string, timezone: string): Promise<DaySnapshot> {
    const [
      weights,
      bodySessions,
      dailyTotals,
      fiberTarget,
      meals,
      workoutSessions,
      contextNotes,
      observations,
      assessments,
      recommendations
    ] = await Promise.all([
      this.weights.listForLocalDate(localDate),
      this.bodyMeasurements.listForLocalDate(localDate),
      this.nutrition.dailyTotals(localDate),
      this.nutrition.getFiberTarget(),
      this.nutrition.listMealsForLocalDate(localDate),
      this.training.listWorkoutSessionsForLocalDate(localDate),
      this.dailyContextNotes.listForLocalDate(localDate),
      this.recovery.listObservationsForLocalDate(localDate),
      this.recovery.listAssessmentsForLocalDate(localDate),
      this.coaching.listForLocalDate(localDate, timezone)
    ]);
    const connected = this.connectedData?.isConfigured() ? this.connectedData : null;
    const [fitness, nutrition, composition] = connected ? await Promise.all([
      connected.fitness({ fromDate: localDate, toDate: localDate }),
      connected.nutrition(localDate),
      connected.bodyComposition({ fromDate: localDate, toDate: localDate, limit: 100 })
    ]) : [{ items: [] }, { item: null }, { items: [] }];
    return {
      physical: {
        ...(composition.items.length ? { bodyCompositionObservations: composition.items } : {}),
        weightMeasurements: weights.map((item) => ({
          id: item.id,
          measuredAt: item.measuredAt,
          temporalPrecision: item.temporalPrecision,
          weightKg: item.weightKg
        })),
        bodyMeasurementSessions: bodySessions.map((item) => ({
          id: item.id,
          measuredAt: item.measuredAt,
          temporalPrecision: item.temporalPrecision,
          values: item.values.map((value) => ({
            metric: value.metric,
            value: value.value,
            unit: value.unit
          }))
        }))
      },
      nutrition: {
        ...(nutrition.item ? { connectedDay: nutrition.item } : {}),
        fiberTargetG: fiberTarget.fiberTargetG,
        totals: {
          mealCount: dailyTotals.mealCount,
          caloriesKcal: dailyTotals.totals.caloriesKcal,
          proteinG: dailyTotals.totals.proteinG,
          fatG: dailyTotals.totals.fatG,
          carbsG: dailyTotals.totals.carbsG,
          carbsBasis: dailyTotals.totals.carbsBasis ?? null,
          fiberG: dailyTotals.totals.fiberG ?? null,
          alcoholG: dailyTotals.totals.alcoholG ?? null,
          alcoholCaloriesKcal: dailyTotals.alcoholCaloriesKcal ?? null,
          ...(dailyTotals.nutrientCoverage ? { nutrientCoverage: dailyTotals.nutrientCoverage } : {}),
          nutritionCompleteness: dailyTotals.nutritionCompleteness,
          incompleteMealCount: dailyTotals.incompleteMealCount
        },
        meals: meals.map((item) => ({
          id: item.id,
          occurredAt: item.occurredAt,
          temporalPrecision: item.temporalPrecision,
          kind: item.kind
        }))
      },
      training: {
        ...(fitness.items.length ? { connectedDailyFitness: fitness.items } : {}),        workoutSessions: workoutSessions.filter((item) => item.completionState !== "in_progress").map((item) => ({
          id: item.id,
          occurredAt: item.occurredAt,
          temporalPrecision: item.temporalPrecision,
          workoutName: item.workoutName
        }))
      },
      ...(contextNotes.items.length > 0
        ? { contextNotes: contextNotes.items.map((item) => ({ id: item.id, text: item.text })) }
        : {}),
      recovery: {
        observations: observations.map((item) => ({
          id: item.id,
          kind: item.kind,
          observedUntil: item.observedUntil,
          temporalPrecision: item.temporalPrecision
        })),
        assessments: assessments.map((item) => ({
          id: item.id,
          readinessScore: item.readinessScore,
          riskLevel: item.riskLevel
        }))
      },
      coaching: {
        recommendations: recommendations.map((item) => ({
          id: item.id,
          asOf: item.asOf,
          state: item.state
        }))
      }
    };
  }
}

function projectGarminExpenditure(summary: ConnectedDailyFitnessSummary | undefined): NonNullable<RecentEnergyBalance["days"][number]["garminExpenditure"]> {
  const evidence = summary?.energyEvidence;
  const observedThrough = evidence?.observedThrough ?? null;
  const observedThroughLocal = evidence?.observedThroughLocal ?? null;
  const restingKcal = summary?.values.restingExpenditureKcal ?? null;
  const activeKcal = summary?.values.activeExpenditureKcal ?? null;
  const dayBoundaryReached = Boolean(summary && evidence && observedThrough !== null &&
    Date.parse(observedThrough) <= Date.parse(evidence.updatedAt) &&
    observedThroughLocal === `${shiftLocalDate(summary.localDate, 1)}T00:00:00.000`);
  const total = summary?.values.totalExpenditureKcal ?? null;
  const complete = dayBoundaryReached && restingKcal !== null && activeKcal !== null;
  return {
    status: total === null ? "unavailable" : complete ? "complete_by_available_evidence" : "provisional",
    restingKcal, activeKcal, observedThrough, observedThroughLocal, updatedAt: evidence?.updatedAt ?? null,
    dayBoundaryReached
  };
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function averageWeight(weights: readonly WeightMeasurement[]): { average: number | null; days: number } {
  const byDate = new Map<string, { sum: number; count: number }>();
  for (const weight of weights) {
    const previous = byDate.get(weight.localDate) ?? { sum: 0, count: 0 };
    byDate.set(weight.localDate, { sum: previous.sum + weight.weightKg, count: previous.count + 1 });
  }
  const average = byDate.size ? round([...byDate.values()].reduce((sum, day) => sum + day.sum / day.count, 0) / byDate.size) : null;
  return { average, days: byDate.size };
}
