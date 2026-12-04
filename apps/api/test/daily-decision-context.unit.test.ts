import { describe, expect, it, vi } from "vitest";
import { Ajv } from "ajv";
import addFormats from "ajv-formats";

import { DailyDecisionContextResultSchema } from "@shape-of-you/contracts";
import { DailyDecisionContextService } from "../src/coaching/daily-decision-context.service.js";
import { DailyAssessmentEvidenceChangedError } from "../src/domain/errors.js";

const localDate = "2026-09-28";
const timezone = "Europe/Belgrade";
const step = {
  state: "training_options",
  policyVersion: "training-next-step-v4",
  localDate,
  weeklyProgress: { strengthCompleted: 0, strengthTarget: 3, cardioCompleted: 0, cardioTarget: 2 },
  lastStrengthLocalDate: "2026-09-25",
  lastCardioThisWeekLocalDate: null,
  strength: {
    programVersionId: "00000000-0000-4000-8000-000000000101",
    workoutPosition: 2,
    workoutName: "Ahilej B",
    reason: "sequence_continues"
  },
  lightCardio: {
    durationSeconds: 2400, targetAverageHeartRateMin: 135,
    targetAverageHeartRateMax: 145, warmupSeconds: 300, workSeconds: 1800,
    cooldownSeconds: 300
  }
};
const assessment = {
  state: "available",
  policyVersion: "daily-assessment-v6",
  snapshotId: "00000000-0000-4000-8000-000000000110",
  evidenceChecksum: "a".repeat(64),
  localDate, timezone,
  status: "recovery_priority",
  recommendedAction: { type: "recovery_first", text: "Legacy decision" },
  usedFacts: {
    activeTrainingProgramVersionId: "00000000-0000-4000-8000-000000000101",
    trainingNextStep: step,
    coverageReadiness: {
      sleep: "partial", hrv: "sparse", restingHeartRate: "partial",
      bodyBattery: "sparse", training: "good", weight: "partial", nutrition: "partial"
    },
    trainingDensity: {
      from: "2026-09-23", to: "2026-09-27", completedDayCount: 1,
      qualifyingLocalDates: ["2026-09-25"]
    },
    wellbeingSignals: [{
      observationId: "00000000-0000-4000-8000-000000000111",
      signal: "injury_concern"
    }],
    summary: {
      recoveryRiskLevel: "blocked", recoveryHardStop: true,
      sleepMinutes: 390, hrvMs: null, hrvBaselineMs: null,
      restingHeartRateBpm: 61, restingHeartRateBaselineBpm: 58,
      bodyBattery: null, bodyBatteryMin: null, bodyBatteryMax: null,
      recentWorkoutCount: 1, recentExternalActivityCount: 0, recentTrainingLoad: 45,
      nutritionCompleteness: "partial", mealCount: 2, caloriesKcal: null,
      proteinG: null, latestWeightKg: 77.2
    }
  },
  personalBaseline: {
    policyKey: "balanced", policyVersion: "personal-baseline-v2", status: "partial",
    summary: "Limited history",
    comparisons: [
      "sleep_minutes", "hrv_rmssd", "resting_heart_rate", "body_battery",
      "body_battery_min", "body_battery_max", "training_load", "steps"
    ].map((metric) => ({
      metric, availability: "insufficient_history", position: null, severity: null,
      eligibleDayCount: 1, method: null
    }))
  },
  movement: { status: "unavailable", summary: null, current: null }
};
const recovery = {
  state: "available", policyVersion: "connected-recovery-freshness-v2",
  calculatedAt: "2026-09-28T08:00:00.000Z", localDate, timezone,
  syncState: "never_checked", targetDateDelivery: "unknown", checkedAt: null,
  metricDelivery: [
    "sleep", "sleep_score", "resting_heart_rate", "night_heart_rate", "hrv_rmssd",
    "oxygen_saturation", "respiration_rate", "body_battery", "body_battery_min", "body_battery_max", "steps"
  ].map((metric) => ({ metric, state: "unknown", periodState: null, asOf: null })),
  observations: { items: [{
    kind: "subjective", sourceChannel: "manual", observedFrom: null, observedUntil: null,
    temporalPrecision: "local_date", localDate, timezone, quality: "reliable",
    detail: { type: "subjective", signal: "injury_concern" }
  }] }
};
const training = {
  status: "active",
  program: { activeVersionId: "00000000-0000-4000-8000-000000000101" },
  nextStep: step
};

function fixture(connectedData: unknown = null) {
  const summary = Object.fromEntries(Object.entries(assessment.usedFacts.summary).filter(
    ([key]) => key !== "recoveryRiskLevel" && key !== "recoveryHardStop"
  ));
  const daily = {
    read: vi.fn(),
    readDecisionFacts: vi.fn().mockResolvedValue({
      state: "available", localDate, timezone,
      evidenceChecksum: assessment.evidenceChecksum,
      activeTrainingProgramVersionId: assessment.usedFacts.activeTrainingProgramVersionId,
      trainingNextStep: step,
      recentTrainingLoads: new Map([[localDate, { value: 30, basisVersion: "fixture-v1" }]]),
      facts: {
        summary,
        coverageReadiness: assessment.usedFacts.coverageReadiness,
        trainingDensity: assessment.usedFacts.trainingDensity,
        wellbeingSignals: assessment.usedFacts.wellbeingSignals,
        personalBaseline: assessment.personalBaseline,
        movement: assessment.movement
      }
    })
  };
  const currentRecovery = { read: vi.fn().mockResolvedValue(recovery) };
  const trainingService = { getTrainingContext: vi.fn().mockResolvedValue(training) };
  const coaching = { readSettings: vi.fn().mockResolvedValue({ revision: null, adaptiveRules: null, preferences: {} }) };
  const goals = { list: vi.fn().mockResolvedValue({ items: [] }) };
  return {
    daily, currentRecovery, trainingService, coaching, goals,
    service: new DailyDecisionContextService(daily as never, currentRecovery as never, trainingService as never, coaching as never, goals as never, connectedData as never)
  };
}

describe("daily decision context", () => {
  it("exposes explicit injury concern and exact B/cardio options without the legacy decision", async () => {
    const { service, trainingService, daily } = fixture();
    const result = await service.read();
    expect(result).toMatchObject({
      state: "available", policyVersion: "daily-decision-context-v1",
      facts: { wellbeingSignals: [{ signal: "injury_concern" }] },
      recovery: { observations: { items: [{ detail: { signal: "injury_concern" } }] } },
      training: { nextStep: { strength: { workoutName: "Ahilej B" }, lightCardio: expect.any(Object) } }
    });
    expect(result).not.toHaveProperty("status");
    expect(result).not.toHaveProperty("recommendedAction");
    expect(result).not.toHaveProperty("alternatives");
    if (result.state !== "available") throw new Error("Expected available context");
    expect(result.facts.summary).not.toHaveProperty("recoveryHardStop");
    expect(result.facts.summary).not.toHaveProperty("recoveryRiskLevel");
    expect(trainingService.getTrainingContext).toHaveBeenCalledWith({ localDate, historyLimit: 20 });
    expect(daily.read).not.toHaveBeenCalled();
  });

  it("includes current imported nutrition separately and invalidates the evidence checksum on correction", async () => {
    const nutrition = { id: "00000000-0000-4000-8000-000000000201", values: { consumedCaloriesKcal: 650 } };
    const connected = { isConfigured: () => true, nutrition: vi.fn().mockResolvedValue({ item: nutrition }), fitness: vi.fn().mockResolvedValue({ items: [] }) };
    const { service } = fixture(connected);
    const first = await service.read();
    expect(first).toMatchObject({ connectedNutritionDay: nutrition, facts: { summary: { caloriesKcal: null } } });
    expect(first).not.toHaveProperty("connectedDailyFitness");
    const corrected = { ...nutrition, id: "00000000-0000-4000-8000-000000000202" };
    connected.nutrition.mockResolvedValue({ item: corrected });
    const second = await service.read();
    expect(first.state === "available" && second.state === "available" && first.evidenceChecksum !== second.evidenceChecksum).toBe(true);
  });

  it("includes seven local dates and preserves observed zero and ambiguous or absent minutes", async () => {
    const observed = (id: string, localDate: string, moderateMinutes: number) => ({
      id, localDate, provider: "garmin_personal", values: { moderateMinutes }
    });
    const connected = {
      isConfigured: () => true,
      nutrition: vi.fn().mockResolvedValue({ item: null }),
      fitness: vi.fn().mockResolvedValue({ items: [
        observed("before-window", "2026-09-21", 90),
        observed("start", "2026-09-22", 0),
        observed("duplicate", "2026-09-22", 0),
        observed("ambiguous-one", "2026-09-23", 15),
        observed("ambiguous-two", "2026-09-23", 22),
        observed("covered", "2026-09-24", 24)
      ] })
    };
    const { service, coaching } = fixture(connected);
    const rules = { revision: 1, rules: { mode: "adaptive", strengthSessionsMin: 2,
      strengthSessionsMax: 3, moderateAerobicMinutesTarget: 150, gradualAerobicBuild: true, preserveProgram: true } };
    coaching.readSettings.mockResolvedValue({ revision: rules.revision, adaptiveRules: rules.rules, preferences: {} });
    const result = await service.read();
    expect(result).toMatchObject({ adaptiveCoachingRules: rules, recentActivityEvidence: [
      { localDate: "2026-09-22", moderateMinutes: 0 },
      { localDate: "2026-09-23", moderateMinutes: null },
      { localDate: "2026-09-24", moderateMinutes: 24 },
      { localDate: "2026-09-25", moderateMinutes: null },
      { localDate: "2026-09-26", moderateMinutes: null },
      { localDate: "2026-09-27", moderateMinutes: null },
      { localDate: "2026-09-28", moderateMinutes: null, trainingLoad: { value: 30, basisVersion: "fixture-v1" } }
    ] });
    expect(connected.fitness).toHaveBeenCalledWith({ fromDate: "2026-09-22", toDate: "2026-09-28" });
  });

  it("fails closed if imported source facts change throughout the consistency check", async () => {
    let version = 0;
    const connected = { isConfigured: () => true, nutrition: vi.fn().mockImplementation(async () => ({ item: { id: String(version++) } })), fitness: vi.fn().mockResolvedValue({ items: [] }) };
    const { service } = fixture(connected);
    await expect(service.read()).rejects.toBeInstanceOf(DailyAssessmentEvidenceChangedError);
  });

  it("preserves timezone absence without inventing a local day", async () => {
    const { service, daily, currentRecovery, coaching } = fixture();
    daily.readDecisionFacts.mockResolvedValue({ state: "timezone_required", timezone: null });
    const settings = { revision: 1, adaptiveRules: null, preferences: { treadmillRunning: "preferred" } };
    coaching.readSettings.mockResolvedValue(settings);
    expect(await service.read()).toEqual({
      state: "timezone_required", timezone: null, adaptiveCoachingRules: null,
      coachingSettings: settings, physicalGoals: { state: "available", items: [] }
    });
    expect(currentRecovery.read).not.toHaveBeenCalled();
  });

  it("retries when a goal version or settings revision changes during composition", async () => {
    const { service, goals, coaching } = fixture();
    const goal = {
      goalId: "00000000-0000-4000-8000-000000000250", id: "00000000-0000-4000-8000-000000000251",
      intent: "Lower fat mass and maintain muscle", criteria: [], effectiveFrom: null, targetDate: null
    };
    const correctedGoal = { ...goal, id: "00000000-0000-4000-8000-000000000252", intent: "Lower fat mass and build muscle" };
    const currentGoal = { items: [{ currentVersion: correctedGoal, latestVersion: { intent: "Unactivated draft" } }] };
    const settings = { revision: 2, adaptiveRules: null, preferences: { localRecovery: "require_local_evidence" } };
    goals.list.mockResolvedValueOnce({ items: [{ currentVersion: goal }] }).mockResolvedValue(currentGoal);
    coaching.readSettings.mockResolvedValueOnce({ ...settings, revision: 1 }).mockResolvedValue(settings);
    expect(await service.read()).toMatchObject({
      coachingSettings: settings, physicalGoals: { state: "available", items: [correctedGoal] }
    });
    expect(goals.list).toHaveBeenCalledTimes(4);
    expect(goals.list).toHaveBeenCalledWith({ status: "active" });
    expect(coaching.readSettings).toHaveBeenCalledTimes(4);
  });

  it("marks a failed goal read independently of available activity facts", async () => {
    const { service, goals } = fixture();
    goals.list.mockRejectedValue(new Error("Goal read unavailable"));
    expect(await service.read()).toMatchObject({ state: "available", physicalGoals: { state: "unavailable" } });
  });

  it("fails closed after repeated date mismatch or changed owner evidence", async () => {
    const { service, daily, currentRecovery } = fixture();
    currentRecovery.read.mockResolvedValue({ ...recovery, localDate: "2026-09-27" });
    await expect(service.read()).rejects.toBeInstanceOf(DailyAssessmentEvidenceChangedError);
    expect(daily.readDecisionFacts).toHaveBeenCalledTimes(6);
  });

  it("rejects a changed active program version even when its next step is identical", async () => {
    const { service, daily, trainingService } = fixture();
    trainingService.getTrainingContext.mockResolvedValue({
      ...training,
      program: { activeVersionId: "00000000-0000-4000-8000-000000000102" }
    });
    await expect(service.read()).rejects.toBeInstanceOf(DailyAssessmentEvidenceChangedError);
    expect(daily.readDecisionFacts).toHaveBeenCalledTimes(6);
  });

  it("validates current facts and rejects prescription fields from the public contract", async () => {
    const ajv = new Ajv({ strict: false });
    (addFormats as unknown as (instance: Ajv) => Ajv)(ajv);
    const validate = ajv.compile(DailyDecisionContextResultSchema);
    expect(validate({ state: "timezone_required", timezone: null })).toBe(true);
    expect(validate({ state: "timezone_required", timezone: null, recommendedAction: {} })).toBe(false);
    const available = await fixture().service.read();
    expect(validate(available), JSON.stringify(validate.errors)).toBe(true);
    expect(validate({ ...available, recommendedAction: { type: "recovery_first" } })).toBe(false);
    expect(DailyDecisionContextResultSchema.oneOf[1].properties).not.toHaveProperty("status");
    expect(DailyDecisionContextResultSchema.oneOf[1].properties).not.toHaveProperty("recommendedAction");
  });
});
