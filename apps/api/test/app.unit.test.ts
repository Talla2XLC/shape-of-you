import { describe, expect, it } from "vitest";

import type { AppConfig } from "@shape-of-you/config";
import {
  type CorrectWeightMeasurement,
  CreateWeightMeasurementSchema,
  type CreateWeightMeasurement,
  type WeightMeasurement,
  type WeightMeasurementHistory,
  type WeightMeasurementList
} from "@shape-of-you/contracts";

import { buildApp, getFastifyInstance } from "../src/app.js";
import {
  toNewWeightMeasurement
} from "../src/domain/weight-measurement.js";
import type {
  BodyMeasurementSessionStore
} from "../src/storage/body-measurement-session-repository.js";
import type {
  PhysicalGoalStore
} from "../src/storage/physical-goal-repository.js";
import type {
  NutritionStore
} from "../src/storage/nutrition-repository.js";
import type { TrainingStore } from "../src/storage/training-repository.js";
import type { RecoveryStore } from "../src/storage/recovery-repository.js";
import type { CoachingStore } from "../src/storage/coaching-repository.js";
import type { IntakeStore } from "../src/storage/intake-repository.js";
import type { DailyContextNoteStore } from "../src/storage/daily-context-note-repository.js";
import type {
  CreateWeightMeasurementResult,
  WeightMeasurementStore
} from "../src/storage/weight-measurement-repository.js";

const config: AppConfig = {
  NODE_ENV: "test",
  HOST: "127.0.0.1",
  PORT: 3_000,
  DATABASE_URL: "postgresql://unused:unused@127.0.0.1:1/unused",
  LOG_LEVEL: "silent",
  PERSON_CONTEXT_MODE: "synthetic",
  SYNTHETIC_PERSON_ID: "00000000-0000-4000-8000-000000000001",
  SHUTDOWN_TIMEOUT_MS: 1_000
};

const personId = "00000000-0000-4000-8000-000000000001";
const sourceReferenceId = "01983f6c-e470-7000-8000-000000000002";

const baselineInput: CreateWeightMeasurement = {
  measuredAt: "2026-07-28T05:30:00.000Z",
  timezone: "Europe/Moscow",
  weightKg: 82.125,
  dedupeKey: "manual:2026-07-28T05:30:00Z",
  sourceReference: {
    channel: "manual",
    externalSystem: null,
    externalRecordId: null,
    occurredAt: "2026-07-28T05:30:00.000Z"
  }
};

const baselineMeasurement: WeightMeasurement = {
  id: "01983f6c-e470-7000-8000-000000000001",
  personId,
  measuredAt: baselineInput.measuredAt,
  temporalPrecision: "instant",
  localDate: "2026-07-28",
  timezone: baselineInput.timezone,
  weightKg: baselineInput.weightKg,
  sourceReference: {
    id: sourceReferenceId,
    ...baselineInput.sourceReference,
    ingestedAt: "2026-07-28T05:30:01.000Z"
  },
  dedupeKey: baselineInput.dedupeKey,
  confidence: null,
  supersedesId: null,
  correctionReason: null,
  createdAt: "2026-07-28T05:30:01.000Z"
};

class FakeStore implements WeightMeasurementStore {
  public async create(
    activePersonId: string,
    input: CreateWeightMeasurement
  ): Promise<CreateWeightMeasurementResult> {
    toNewWeightMeasurement(
      activePersonId,
      sourceReferenceId,
      input
    );
    return {
      created: true,
      measurement: {
        ...baselineMeasurement,
        personId: activePersonId,
        measuredAt: input.measuredAt,
        timezone: input.timezone,
        weightKg: input.weightKg,
        sourceReference: {
          ...baselineMeasurement.sourceReference,
          ...input.sourceReference
        },
        dedupeKey: input.dedupeKey,
        confidence: input.confidence ?? null
      }
    };
  }

  public async correct(
    activePersonId: string,
    id: string,
    input: CorrectWeightMeasurement
  ): Promise<CreateWeightMeasurementResult> {
    return {
      created: true,
      measurement: {
        ...baselineMeasurement,
        id: "01983f6c-e470-7000-8000-000000000003",
        personId: activePersonId,
        measuredAt: input.measuredAt,
        timezone: input.timezone,
        weightKg: input.weightKg,
        sourceReference: {
          ...baselineMeasurement.sourceReference,
          ...input.sourceReference
        },
        dedupeKey: input.dedupeKey,
        confidence: input.confidence ?? null,
        supersedesId: id,
        correctionReason: input.reason
      }
    };
  }

  public async findById(): Promise<WeightMeasurement | null> {
    return baselineMeasurement;
  }

  public async list(): Promise<WeightMeasurementList> {
    return { items: [baselineMeasurement], nextCursor: null };
  }

  public async listForLocalDate(): Promise<readonly WeightMeasurement[]> {
    return [baselineMeasurement];
  }

  public async listForLocalDateRange(): Promise<readonly WeightMeasurement[]> {
    return [baselineMeasurement];
  }

  public async getDataCoverage() {
    return { firstDataDate: null, lastDataDate: null, days: [] };
  }

  public async history(): Promise<WeightMeasurementHistory> {
    return { items: [baselineMeasurement] };
  }
}

const unreachable = async (): Promise<never> => {
  throw new Error("store method was not expected in this test");
};

const bodyMeasurementSessionStore: BodyMeasurementSessionStore = {
  create: unreachable,
  correct: unreachable,
  findById: unreachable,
  list: unreachable,
  listForLocalDate: unreachable,
  listForLocalDateRange: unreachable,
  history: unreachable
};

const physicalGoalStore: PhysicalGoalStore = {
  saveConfirmed: unreachable,
  transitionConfirmed: unreachable,
  create: unreachable,
  addVersion: unreachable,
  activate: unreachable,
  complete: unreachable,
  cancel: unreachable,
  findById: unreachable,
  history: unreachable,
  list: unreachable
};

const nutritionStore: NutritionStore = {
  getFiberTarget: async () => null,
  setFiberTarget: async (_personId, target) => target,
  createBrand: unreachable,
  appendBrandVersion: unreachable,
  findBrand: unreachable,
  createIngredient: unreachable,
  appendIngredientVersion: unreachable,
  findIngredient: unreachable,
  createFood: unreachable,
  appendFoodVersion: unreachable,
  findFood: unreachable,
  upsertFoodOverlay: unreachable,
  createMeal: unreachable,
  correctMeal: unreachable,
  deleteMeal: unreachable,
  findMeal: unreachable,
  listMeals: unreachable,
  listMealsForLocalDate: unreachable,
  listMealsForLocalDateRange: unreachable,
  getDataCoverage: unreachable,
  mealHistory: unreachable,
  dailyTotals: unreachable
};

const trainingStore: TrainingStore = {
  importExternalActivityDetails: unreachable,
  readExternalActivityDetails: unreachable,
  importExternalActivity: unreachable,
  reconcileRecentActivityLinks: unreachable,
  listTrustedExternalActivityTitles: unreachable,
  setTrustedExternalActivityTitle: unreachable,
  readActivityRecordingMode: unreachable,
  setActivityRecordingMode: unreachable,
  confirmWorkoutActivityLink: unreachable,
  listExternalActivities: unreachable,
  listExternalActivitiesForLocalDate: unreachable,
  listExternalActivitiesForLocalDateRange: unreachable,
  hasCompleteConnectedActivityHistory: unreachable,
  listActivityLinkProgramContextForLocalDate: unreachable,
  classifyExternalActivity: unreachable,
  readNextTrainingStep: unreachable,
  listPersonalBaselineDays: unreachable,
  createExercise: unreachable,
  appendExerciseVersion: unreachable,
  findExercise: unreachable,
  upsertExerciseOverlay: unreachable,
  stageExerciseSourceRecord: unreachable,
  createProgram: unreachable,
  appendProgramVersion: unreachable,
  activateProgramVersion: unreachable,
  completeProgram: unreachable,
  listPrograms: unreachable,
  findProgramVersion: unreachable,
  saveConfirmedProgram: unreachable,
  materializeProgramCadence: unreachable,
  findProgram: unreachable,
  findActiveProgram: unreachable,
  createWorkoutSession: unreachable,
  correctWorkoutSession: unreachable,
  findWorkoutSession: unreachable,
  listWorkoutSessions: unreachable,
  listProgressionSessions: unreachable,
  listWorkoutSessionsForLocalDate: unreachable,
  listWorkoutSessionsForLocalDateRange: unreachable,
  readStrengthEvidence: async () => ({ workoutPositions: new Set(), exerciseVersionIds: new Set(), nonStrengthExerciseVersionIds: new Set() }),
  getDataCoverage: unreachable,
  workoutSessionHistory: unreachable,
  personalRecords: unreachable,
  progressionCandidates: unreachable,
  acceptProgressionCandidate: unreachable,
  applyConfirmedWorkingWeight: unreachable,
  findAppliedWorkingWeight: unreachable
};

const recoveryStore: RecoveryStore = {
  registerDeviceModel: unreachable,
  createConnection: unreachable,
  listConnections: unreachable,
  grantConsent: unreachable,
  revokeConsent: unreachable,
  createObservation: unreachable,
  correctObservation: unreachable,
  withdrawObservation: unreachable,
  findObservation: unreachable,
  listObservations: unreachable,
  listObservationsForLocalDate: unreachable,
  listObservationsForLocalDateRange: unreachable,
  listPersonalBaselineDays: unreachable,
  getDataCoverage: unreachable,
  observationHistory: unreachable,
  registerPolicyVersion: unreachable,
  createAssessment: unreachable,
  findAssessment: unreachable,
  listAssessments: unreachable,
  listAssessmentsForLocalDate: unreachable,
  listAssessmentsForLocalDateRange: unreachable,
  requestErasure: unreachable,
  findErasureRequest: unreachable,
  enqueueExpiredRetention: async () => 0,
  claimErasure: async () => null,
  completeErasure: unreachable,
  failErasure: unreachable,
  replayErasureMarker: unreachable
};

const coachingStore: CoachingStore = {
  readAdaptiveRules: async () => null,
  setAdaptiveRules: unreachable,
  readSettings: async () => ({ revision: null, adaptiveRules: null, preferences: {} }),
  changeSettings: unreachable,
  readSettingsHistory: unreachable,
  registerPolicyVersion: unreachable,
  createTrainingAdjustment: unreachable,
  decide: unreachable,
  find: unreachable,
  list: unreachable,
  listForLocalDate: unreachable,
  listForLocalDateRange: unreachable,
  history: unreachable
};

const intakeStore: IntakeStore = {
  create: unreachable,
  find: unreachable,
  clarify: unreachable,
  decide: unreachable,
  loadParseRequest: unreachable,
  loadClarificationRequest: unreachable,
  claimNextJob: unreachable,
  completeParse: unreachable,
  completeClarification: unreachable,
  routeWeight: unreachable,
  failJob: unreachable
};

const dailyContextNoteStore: DailyContextNoteStore = {
  create: unreachable,
  correct: unreachable,
  listForLocalDate: async () => ({ items: [] }),
  listForLocalDateRange: async () => ({ items: [] }),
  history: unreachable
};

const physicalStateStores = {
  bodyMeasurementSessionStore,
  physicalGoalStore,
  nutritionStore,
  trainingStore,
  recoveryStore,
  coachingStore,
  intakeStore,
  dailyContextNoteStore
};

describe("API bootstrap", () => {
  it("serves health and OpenAPI generated from route schemas", async () => {
    const app = await buildApp({
      config,
      store: new FakeStore(),
      ...physicalStateStores,
      readinessProbe: async () => undefined
    });

    const fastify = getFastifyInstance(app);
    const health = await fastify.inject({ method: "GET", url: "/health" });
    const openapi = await fastify.inject({
      method: "GET",
      url: "/openapi.json"
    });

    expect(health.statusCode).toBe(200);
    expect(health.json()).toEqual({ status: "ok" });
    expect(openapi.statusCode).toBe(200);
    expect(openapi.json().paths).toHaveProperty(
      "/v1/weight-measurements"
    );
    expect(
      openapi.json().paths["/v1/weight-measurements"].post.requestBody
        .content["application/json"].schema
    ).toEqual(CreateWeightMeasurementSchema);
    expect(
      openapi.json().paths["/v1/weight-measurements"].post.requestBody
    ).toBeDefined();
    expect(openapi.json().paths).toHaveProperty(
      "/v1/body-measurement-sessions"
    );
    expect(openapi.json().paths).toHaveProperty("/v1/physical-goals");
    expect(openapi.json().paths).toHaveProperty(
      "/v1/nutrition/catalog/foods"
    );
    expect(openapi.json().paths).toHaveProperty("/v1/nutrition/meals");
    expect(openapi.json().paths).toHaveProperty("/v1/recovery/observations");
    expect(openapi.json().paths).toHaveProperty("/v1/recovery/assessments");
    expect(openapi.json().paths).toHaveProperty("/v1/recovery/erasure-requests/{id}");
    expect(openapi.json().paths).toHaveProperty(
      "/v1/coaching/recommendations/training-adjustments"
    );
    expect(openapi.json().paths).toHaveProperty("/v1/intake/requests");
    const manualSync = openapi.json().paths["/v1/integrations/garmin-personal/sync"].post;
    expect(manualSync.responses["202"].content["application/json"].schema.required).toContain("sync");
    expect(manualSync.requestBody).toMatchObject({ required: false, content: { "application/json": { schema: { additionalProperties: false } } } });
    expect(manualSync.parameters).toContainEqual(expect.objectContaining({ name: "X-CSRF-Token", required: true }));
    expect(openapi.json().paths).toHaveProperty("/v1/day-projections");
    expect(openapi.json().paths).toHaveProperty("/v1/daily-context-notes");
    expect(openapi.json().paths).toHaveProperty("/v1/progress-overview");
    expect(openapi.json().paths).toHaveProperty("/v1/progress-data-coverage");
    expect(openapi.json().paths).toHaveProperty("/v1/integrations/garmin-intervals");
    expect(openapi.json().paths).toHaveProperty("/v1/integrations/garmin-intervals/historical-import");

    const integration = await fastify.inject({
      method: "GET",
      url: "/v1/integrations/garmin-intervals"
    });
    expect(integration.statusCode).toBe(200);
    expect(integration.json()).toMatchObject({
      provider: "intervals_icu",
      lifecycle: "unavailable",
      recoveryConnectionId: null,
      historicalImport: { status: "not_requested", processedThroughDate: null }
    });
    const direct = await fastify.inject({ method: "GET", url: "/v1/integrations/garmin-personal" });
    expect(direct.statusCode).toBe(200);
    expect(direct.json().sync).toEqual({ state: "blocked", nextAttemptAt: null });
    expect((await fastify.inject({ method: "POST", url: "/v1/integrations/garmin-personal/sync" })).statusCode).toBe(503);

    await app.close();
  });

  it("returns 503 when the PostgreSQL readiness probe fails", async () => {
    const app = await buildApp({
      config,
      store: new FakeStore(),
      ...physicalStateStores,
      readinessProbe: async () => {
        throw new Error("database unavailable");
      }
    });

    const response = await getFastifyInstance(app).inject({
      method: "GET",
      url: "/ready"
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      status: "not_ready",
      database: "down"
    });

    await app.close();
  });

  it("serves the bounded progress read model without exact-day reads", async () => {
    const emptyCoverage = async () => ({ firstDataDate: null, lastDataDate: null, days: [] });
    const app = await buildApp({
      config,
      store: Object.assign(new FakeStore(), { listForLocalDateRange: async () => [], getDataCoverage: emptyCoverage }),
      ...physicalStateStores,
      bodyMeasurementSessionStore: { ...bodyMeasurementSessionStore, listForLocalDateRange: async () => [] },
      nutritionStore: { ...nutritionStore, listMealsForLocalDateRange: async () => [], getDataCoverage: emptyCoverage },
      trainingStore: { ...trainingStore, listWorkoutSessionsForLocalDateRange: async () => [], getDataCoverage: emptyCoverage },
      recoveryStore: {
        ...recoveryStore,
        listObservationsForLocalDateRange: async () => [],
        listAssessmentsForLocalDateRange: async () => [],
        getDataCoverage: async () => ({
          sleep: await emptyCoverage(), hrv: await emptyCoverage(),
          restingHeartRate: await emptyCoverage(), bodyBattery: await emptyCoverage()
        })
      },
      coachingStore: { ...coachingStore, listForLocalDateRange: async () => [] },
      readinessProbe: async () => undefined
    });

    const response = await getFastifyInstance(app).inject({
      method: "GET",
      url: "/v1/progress-overview?from=2026-08-12&to=2026-08-18&timezone=Europe%2FMoscow"
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      from: "2026-08-12",
      to: "2026-08-18",
      timezone: "Europe/Moscow",
      metricSetVersion: "progress-metrics-v1"
    });
    expect(response.json().metrics).toHaveLength(5);

    const invalid = await getFastifyInstance(app).inject({
      method: "GET",
      url: "/v1/progress-overview?from=2025-08-17&to=2026-08-18&timezone=UTC"
    });
    expect(invalid.statusCode).toBe(400);
    const unknown = await getFastifyInstance(app).inject({
      method: "GET",
      url: "/v1/progress-overview?from=2026-08-12&to=2026-08-18&timezone=UTC&extra=forbidden"
    });
    expect(unknown.statusCode).toBe(400);
    const coverage = await getFastifyInstance(app).inject({
      method: "GET",
      url: "/v1/progress-data-coverage?localDate=2026-08-18&timezone=Europe%2FMoscow"
    });
    expect(coverage.statusCode, coverage.body).toBe(200);
    expect(coverage.json()).toMatchObject({
      localDate: "2026-08-18",
      completedThrough: "2026-08-17",
      timezone: "Europe/Moscow",
      policyVersion: "profile-data-coverage-v1"
    });
    expect(coverage.json().directions).toHaveLength(7);
    await app.close();
  });

  it("rejects an invalid weight before storage", async () => {
    const app = await buildApp({
      config,
      store: new FakeStore(),
      ...physicalStateStores,
      readinessProbe: async () => undefined
    });

    const response = await getFastifyInstance(app).inject({
      method: "POST",
      url: "/v1/weight-measurements",
      payload: { ...baselineInput, weightKg: 0 }
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error).toBe("VALIDATION_ERROR");

    await app.close();
  });

  it("keeps evidence purpose out of the public provenance input", async () => {
    const app = await buildApp({
      config,
      store: new FakeStore(),
      ...physicalStateStores,
      readinessProbe: async () => undefined
    });

    const response = await getFastifyInstance(app).inject({
      method: "POST",
      url: "/v1/weight-measurements",
      payload: {
        ...baselineInput,
        sourceReference: {
          ...baselineInput.sourceReference,
          evidencePurpose: "operational_verification"
        }
      }
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error).toBe("VALIDATION_ERROR");
    await app.close();
  });

  it("rejects an invalid IANA timezone", async () => {
    const app = await buildApp({
      config,
      store: new FakeStore(),
      ...physicalStateStores,
      readinessProbe: async () => undefined
    });

    const response = await getFastifyInstance(app).inject({
      method: "POST",
      url: "/v1/weight-measurements",
      payload: { ...baselineInput, timezone: "Mars/Olympus_Mons" }
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().message).toContain("IANA timezone");

    await app.close();
  });

  it("rejects handler output that violates the shared response schema", async () => {
    const store = new FakeStore();
    store.list = async () =>
      ({ items: [{ invalid: true }], nextCursor: null }) as unknown as
        WeightMeasurementList;
    const app = await buildApp({
      config,
      store,
      ...physicalStateStores,
      readinessProbe: async () => undefined
    });

    const response = await getFastifyInstance(app).inject({
      method: "GET",
      url: "/v1/weight-measurements"
    });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      statusCode: 500,
      error: "INTERNAL_SERVER_ERROR",
      message: "Internal server error"
    });

    await app.close();
  });
});
