import { randomUUID } from "node:crypto";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import Fastify, { type FastifyInstance } from "fastify";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { AppConfig } from "@shape-of-you/config";
import type { GarminPersonalConnection } from "@shape-of-you/contracts";
import { buildApp, getFastifyInstance } from "../src/app.js";
import { RequestPersonContext, SyntheticPersonContext } from "../src/application/person-context.js";
import { BodyMeasurementSessionService } from "../src/body-measurement-sessions/body-measurement-session.service.js";
import { CurrentRecoveryContextService } from "../src/coaching/current-recovery-context.service.js";
import { CoachingService } from "../src/coaching/coaching.service.js";
import { DailyAssessmentService } from "../src/coaching/daily-assessment.service.js";
import { DailyDecisionContextService } from "../src/coaching/daily-decision-context.service.js";
import { DailyContextNoteService } from "../src/daily-context-notes/daily-context-note.service.js";
import { DailyProjectionService } from "../src/daily-projections/daily-projection.service.js";
import { createDatabase, type DatabaseContext } from "../src/database/context.js";
import { runMigrations } from "../src/database/migrate.js";
import { ConnectionCredentialCipher } from "../src/integrations/credential-cipher.js";
import { GarminPersonalService } from "../src/integrations/garmin-personal.service.js";
import { GarminPersonalProvider } from "../src/integrations/garmin-personal/provider.js";
import {
  McpAuthorizer, MCP_COACHING_RULES_WRITE_SCOPE, MCP_DAILY_CONTEXT_NOTE_WRITE_SCOPE,
  MCP_PHYSICAL_GOAL_WRITE_SCOPE, MCP_READ_SCOPE, MCP_RECOVERY_WRITE_SCOPE, MCP_WORKOUT_WRITE_SCOPE, type McpAuthorizationBoundary
} from "../src/mcp/oauth.js";
import { registerMcpRoutes } from "../src/mcp/server.js";
import { NutritionService } from "../src/nutrition/nutrition.service.js";
import { PhysicalGoalService } from "../src/physical-goals/physical-goal.service.js";
import { shiftLocalDate } from "../src/progress-overview/progress-data-coverage.policy.js";
import { RecoveryService } from "../src/recovery/recovery.service.js";
import { ConnectedProviderRepository } from "../src/storage/connected-provider-repository.js";
import { IntegrationRepository } from "../src/storage/integration-repository.js";
import { NutritionRepository } from "../src/storage/nutrition-repository.js";
import { RecoveryRepository } from "../src/storage/recovery-repository.js";
import { TrainingRepository } from "../src/storage/training-repository.js";
import { TrainingService } from "../src/training/training.service.js";
import { WeightMeasurementService } from "../src/weight-measurements/weight-measurement.service.js";
import { trackPoolShutdown } from "./support/pool-shutdown.js";

const personId = "00000000-0000-4000-8000-000000000169";
const otherPersonId = "00000000-0000-4000-8000-000000000170";
const issuer = "https://identity.example.test";
const resource = "https://api.example.test/mcp";
let token: string;
let freshToken: string;
let otherToken: string;
let otherFreshToken: string;
let otherReadOnlyToken: string;
let otherLegacyToken: string;
let viewerToken: string;
const logs: string[] = [];
const authorize = vi.fn<McpAuthorizationBoundary["authorize"]>();

let closePool: (() => Promise<void>) | undefined;
let container: StartedPostgreSqlContainer;
let database: DatabaseContext;
let app: NestFastifyApplication;
let server: FastifyInstance;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:17-alpine").start();
  process.env.PERSON_CONTEXT_MODE = "synthetic";
  process.env.SYNTHETIC_PERSON_ID = personId;
  await runMigrations(container.getConnectionUri());
  const config: AppConfig = {
    NODE_ENV: "test", HOST: "127.0.0.1", PORT: 3000, DATABASE_URL: container.getConnectionUri(),
    LOG_LEVEL: "silent", PERSON_CONTEXT_MODE: "synthetic", SYNTHETIC_PERSON_ID: personId,
    SHUTDOWN_TIMEOUT_MS: 1000, INTEGRATION_ENCRYPTION_ACTIVE_KEY_ID: "synthetic",
    INTEGRATION_ENCRYPTION_KEY_RING: `synthetic:${Buffer.alloc(32, 193).toString("base64")}`
  };
  // Exercise deployed pool capacity while disabling background workers in the test app.
  database = createDatabase({ ...config, NODE_ENV: "production" });
  closePool = trackPoolShutdown(database.pool);
  await database.pool.query("insert into persons (id, kind, status) values ($1, 'real', 'active'), ($2, 'real', 'active')", [personId, otherPersonId]);
  const personContext = new RequestPersonContext(personId);
  app = await buildApp({ config, database, personContext,
    garminPersonalProvider: new GarminPersonalProvider({ fetch: vi.fn(async () => { throw Error("Unexpected background read"); }) }) });
  await app.get(DailyAssessmentService).updatePreferences({ timezone: "Europe/Belgrade" });
  await personContext.run(otherPersonId, () => app.get(DailyAssessmentService).updatePreferences({ timezone: "Europe/Belgrade" }));
  await personContext.run(otherPersonId, async () => {
    const goals = app.get(PhysicalGoalService);
    const input = {
      intent: "Improve body composition while maintaining muscle", effectiveFrom: null, targetDate: null, criteria: [],
      sourceReference: { channel: "manual" as const, externalSystem: null, externalRecordId: null, occurredAt: null },
      dedupeKey: "settings-test:goal"
    };
    const { goal } = await goals.create(input);
    const active = await goals.activate(goal.id, 1, { expectedLockVersion: goal.lockVersion });
    await goals.addVersion(active.id, { ...input, intent: "Unactivated draft", dedupeKey: "settings-test:goal-draft" });
  });
  const pair = await generateKeyPair("ES256");
  const jwk = { ...await exportJWK(pair.publicKey), kid: "test-coaching", use: "sig" };
  const ownerScopes = [MCP_READ_SCOPE, MCP_COACHING_RULES_WRITE_SCOPE, MCP_PHYSICAL_GOAL_WRITE_SCOPE,
    MCP_WORKOUT_WRITE_SCOPE, MCP_DAILY_CONTEXT_NOTE_WRITE_SCOPE, MCP_RECOVERY_WRITE_SCOPE].join(" ");
  const sign = (subject: string, session: string, scope = ownerScopes) => new SignJWT({ scope })
    .setProtectedHeader({ alg: "ES256", kid: jwk.kid }).setIssuer(issuer).setAudience(resource)
    .setSubject(subject).setJti(session).setExpirationTime("10m").sign(pair.privateKey);
  [token, freshToken, otherToken, otherFreshToken, otherReadOnlyToken, otherLegacyToken, viewerToken] = await Promise.all([
    sign("primary", "initial"), sign("primary", "fresh"), sign("secondary", "initial"),
    sign("secondary", "fresh"), sign("secondary", "read-only", MCP_READ_SCOPE),
    sign("secondary", "previous-scope", `${MCP_READ_SCOPE} ${MCP_COACHING_RULES_WRITE_SCOPE}`),
    sign("viewer", "viewer-session")
  ]);
  const authorizer = new McpAuthorizer(issuer, `${issuer}/jwks`, resource, {
    resolveAuthorizedPersons: async (_issuer, subject) => {
      if (subject === "primary") return [{ personId, roles: ["owner"] }];
      if (subject === "secondary") return [{ personId: otherPersonId, roles: ["owner"] }];
      if (subject === "viewer") return [{ personId, roles: ["viewer"] }];
      return [];
    }
  }, createLocalJWKSet({ keys: [jwk] }));
  authorize.mockImplementation(authorizer.authorize.bind(authorizer));
  server = Fastify({ logger: { level: "error", stream: { write: (line: string) => logs.push(line) } } });
  registerMcpRoutes({ fastify: server, issuer, resource, authorizer: { authorize }, personContext,
    services: {
      weights: app.get(WeightMeasurementService), bodyMeasurements: app.get(BodyMeasurementSessionService),
      nutrition: app.get(NutritionService), training: app.get(TrainingService), recovery: app.get(RecoveryService),
      dailyContextNotes: app.get(DailyContextNoteService), dailyProjection: app.get(DailyProjectionService),
      currentRecoveryContext: app.get(CurrentRecoveryContextService), dailyDecisionContext: app.get(DailyDecisionContextService),
      coaching: app.get(CoachingService), physicalGoals: app.get(PhysicalGoalService)
    }
  });
  await server.ready();
});

afterAll(async () => {
  await server?.close();
  await app?.close();
  await closePool?.();
  await container?.stop();
});

async function call(name = "get_daily_decision_context", args = {}, sessionToken = token) {
  const response = await server.inject({ method: "POST", url: "/mcp",
    headers: { accept: "application/json, text/event-stream", authorization: `Bearer ${sessionToken}` },
    payload: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }
  });
  expect(response.statusCode).toBe(200);
  return response.json().result;
}

it("reads persisted coaching rules across stateless calls and isolates them by Person", async () => {
  const rules = { mode: "adaptive", strengthSessionsMin: 2, strengthSessionsMax: 3,
    moderateAerobicMinutesTarget: 150, gradualAerobicBuild: true, preserveProgram: true };
  const name = "set_adaptive_coaching_rules";
  expect((await call()).structuredContent.adaptiveCoachingRules).toBeNull();
  const first = await call(name, { expectedRevision: null, rules });
  expect(first.structuredContent).toEqual({ revision: 1, rules });
  expect(authorize).toHaveBeenLastCalledWith(`Bearer ${token}`, MCP_COACHING_RULES_WRITE_SCOPE, true);
  expect((await call(name, { expectedRevision: null, rules })).structuredContent).toEqual(first.structuredContent);
  const newer = { ...rules, moderateAerobicMinutesTarget: 175 };
  const [updated, stale] = await Promise.all([
    call(name, { expectedRevision: 1, rules: newer }),
    call(name, { expectedRevision: null, rules: { ...rules, strengthSessionsMax: 4 } })
  ]);
  expect(updated.structuredContent).toEqual({ revision: 2, rules: newer });
  expect(stale).toMatchObject({ isError: true });

  const fresh = await call("get_daily_decision_context", {}, freshToken);
  expect(fresh.structuredContent.adaptiveCoachingRules).toEqual(updated.structuredContent);
  expect(fresh.content[0].text).toContain("recommend one concrete activity for today");
  expect((await call("get_daily_decision_context", {}, otherToken)).structuredContent.adaptiveCoachingRules).toBeNull();
});

it("adds, reads, changes and removes Coaching preferences through MCP with durable Person-scoped receipts", async () => {
  const read = "get_coaching_settings";
  const change = "change_coaching_settings";
  const history = "get_coaching_settings_history";
  const empty = { revision: null, adaptiveRules: null, preferences: {} };
  expect((await call(read, {}, otherToken)).structuredContent).toEqual(empty);
  const add = {
    expectedRevision: null, idempotencyKey: "settings:add",
    edits: [
      { action: "add", key: "treadmillRunning", value: "preferred" },
      { action: "add", key: "cardioRole", value: "standalone" }
    ]
  };
  expect((await call(change, add, otherReadOnlyToken)).isError).toBe(true);
  expect((await call(read, {}, otherReadOnlyToken)).structuredContent).toEqual(empty);

  const [created, concurrentRetry] = (await Promise.all([
    call(change, add, otherToken), call(change, add, otherFreshToken)
  ])).map(result => result.structuredContent);
  expect(concurrentRetry).toEqual(created);
  expect(created).toEqual({
    outcome: "applied", idempotencyKey: add.idempotencyKey,
    expectedRevision: null, edits: [add.edits[1], add.edits[0]],
    settings: { ...empty, revision: 1, preferences: { treadmillRunning: "preferred", cardioRole: "standalone" } }
  });
  expect((await call(read, {}, otherFreshToken)).structuredContent).toEqual(created.settings);
  expect((await call("get_daily_decision_context", {}, otherFreshToken)).structuredContent).toMatchObject({
    state: "available", coachingSettings: created.settings, adaptiveCoachingRules: null,
    physicalGoals: { state: "available", items: [{ intent: "Improve body composition while maintaining muscle" }] }
  });
  expect((await call(read, {}, freshToken)).structuredContent.preferences).toEqual({});
  expect((await call("get_daily_decision_context", {}, freshToken)).structuredContent.physicalGoals)
    .toEqual({ state: "available", items: [] });
  expect((await call(history, { idempotencyKey: add.idempotencyKey }, freshToken)).structuredContent)
    .toEqual({ state: "receipt", receipt: null });
  expect((await call(history, {}, freshToken)).structuredContent.items.every((item: { source: string }) =>
    item.source === "legacy_mcp")).toBe(true);

  const update = {
    expectedRevision: 1, idempotencyKey: "settings:update",
    edits: [{ action: "update", key: "treadmillRunning", value: "avoid_by_default" }]
  };
  const legacyRules = { mode: "adaptive", strengthSessionsMin: 2, strengthSessionsMax: 3,
    moderateAerobicMinutesTarget: 150, gradualAerobicBuild: true, preserveProgram: true };
  const legacy = await call("set_adaptive_coaching_rules", { expectedRevision: null, rules: legacyRules }, otherFreshToken);
  expect(legacy.structuredContent).toEqual({ revision: 2, rules: legacyRules });
  expect((await call(change, update, otherToken)).structuredContent.reason).toBe("stale_revision");
  expect((await call(change, { ...update, expectedRevision: 2, edits: [
    { action: "update", key: "cardioRole", value: "standalone" },
    { action: "update", key: "cardioRole", value: "supporting_only" }
  ] }, otherToken)).structuredContent.reason).toBe("duplicate_preference");
  expect((await call(change, { ...update, expectedRevision: 2, edits: [
    { action: "update", key: "treadmillRunning", value: "always_run" }
  ] }, otherToken)).structuredContent.reason).toBe("invalid_input");
  expect((await call(read, {}, otherFreshToken)).structuredContent).toEqual({
    ...created.settings, revision: 2, adaptiveRules: legacyRules
  });

  const coaching = app.get(CoachingService);
  const persist = coaching.changeSettings.bind(coaching);
  const spy = vi.spyOn(coaching, "changeSettings").mockImplementationOnce(async input => {
    await persist(input);
    throw new Error("Synthetic result delivery failure after commit");
  });
  try {
    const uncertain = await call(change, { ...update, expectedRevision: 2 }, otherToken);
    expect(uncertain).toMatchObject({ isError: true, structuredContent: {
      outcome: "unknown", reason: "write_outcome_unverified", recovery: "lookup_original_receipt"
    } });
  } finally {
    spy.mockRestore();
  }
  const verified = await call(history, { idempotencyKey: update.idempotencyKey }, otherFreshToken);
  expect(verified.structuredContent).toMatchObject({ state: "receipt", receipt: {
    outcome: "applied", expectedRevision: 2, edits: update.edits,
    settings: { revision: 3, preferences: { treadmillRunning: "avoid_by_default", cardioRole: "standalone" } }
  } });
  expect((await call(change, { ...update, expectedRevision: 2 }, otherToken)).structuredContent).toEqual(verified.structuredContent.receipt);
  expect((await call(change, { ...update, expectedRevision: 3 }, otherToken)).structuredContent.reason).toBe("idempotency_key_reused");

  const unchanged = { ...update, expectedRevision: 3, idempotencyKey: "settings:unchanged" };
  expect((await call(change, unchanged, otherToken)).structuredContent).toMatchObject({ outcome: "unchanged", settings: { revision: 3 } });
  const removal = await call(change, {
    expectedRevision: 3, idempotencyKey: "settings:remove",
    edits: [{ action: "remove", key: "treadmillRunning" }, { action: "remove", key: "cardioRole" }]
  }, otherToken);
  const after = { revision: 4, adaptiveRules: legacyRules, preferences: {} };
  expect(removal.structuredContent.settings).toEqual(after);
  expect((await call(read, {}, otherFreshToken)).structuredContent).toEqual(after);
  expect((await call("get_daily_decision_context", {}, otherFreshToken)).structuredContent.coachingSettings).toEqual(after);
  expect((await call(change, { ...add, edits: [...add.edits].reverse() }, otherFreshToken)).structuredContent).toEqual(created);
  expect((await call(change, unchanged, otherFreshToken)).structuredContent).toMatchObject({ outcome: "unchanged", settings: { revision: 3 } });
  const page = (await call(history, { limit: 2 }, otherFreshToken)).structuredContent;
  expect(page).toMatchObject({ state: "history", nextBeforeRevision: 3, items: [
    { source: "mcp", before: verified.structuredContent.receipt.settings, after },
    { source: "mcp", after: { revision: 3 } }
  ] });
  expect((await call(history, { beforeRevision: page.nextBeforeRevision }, otherFreshToken)).structuredContent).toMatchObject({
    nextBeforeRevision: null,
    items: [{ source: "legacy_mcp", after: { revision: 2 } }, { source: "mcp", after: { revision: 1 } }]
  });

  const [concurrentLegacy, concurrentPreference] = await Promise.all([
    call("set_adaptive_coaching_rules", { expectedRevision: 4, rules: { ...legacyRules, moderateAerobicMinutesTarget: 175 } }, otherFreshToken),
    call(change, { expectedRevision: 4, idempotencyKey: "settings:concurrent",
      edits: [{ action: "add", key: "stationaryBike", value: "avoid_by_default" }] }, otherToken)
  ]);
  expect([concurrentLegacy, concurrentPreference].filter(result => result.structuredContent.reason === "stale_revision")).toHaveLength(1);
  expect((await call(read, {}, otherFreshToken)).structuredContent.revision).toBe(5);
});

it("manages active PhysicalGoal versions through MCP and verifies exact replays after an interrupted response", async () => {
  const save = "save_confirmed_physical_goal";
  const list = "list_physical_goals";
  const transition = "transition_physical_goal";
  const create = {
    action: "create", idempotencyKey: "physical-goal:create-1",
    intent: "Lower fat mass while building muscle", effectiveFrom: null, targetDate: null, criteria: []
  };
  expect((await call(list, { status: "active" }, viewerToken)).structuredContent.items).toEqual([]);
  expect((await call(save, create, viewerToken)).isError).toBe(true);
  expect((await call(save, create, otherLegacyToken)).isError).toBe(true);
  expect((await call(save, { ...create, targetDate: "2026-03-01", effectiveFrom: "2026-04-01" }))
    .structuredContent).toMatchObject({ outcome: "not_saved", reason: "invalid_goal" });

  const goals = app.get(PhysicalGoalService);
  const persist = goals.saveConfirmed.bind(goals);
  const interrupted = vi.spyOn(goals, "saveConfirmed").mockImplementationOnce(async input => {
    await persist(input);
    throw new Error("Synthetic interrupted response after commit");
  });
  try {
    expect(await call(save, create)).toMatchObject({ isError: true, structuredContent: {
      outcome: "unknown", reason: "write_outcome_unverified"
    } });
  } finally {
    interrupted.mockRestore();
  }
  const [replay, repeat] = await Promise.all([call(save, create, freshToken), call(save, create)]);
  const original = replay.structuredContent;
  expect(repeat.structuredContent).toEqual(original);
  expect(original).toMatchObject({ outcome: "replayed", savedVersion: { version: 1, intent: create.intent },
    goal: { status: "active", lockVersion: 1 } });
  expect((await call(list, { status: "active" })).structuredContent.items).toEqual([original.goal]);
  expect((await call(save, { ...create, intent: "Another goal" })).structuredContent.reason).toBe("idempotency_key_reused");
  const { sourceReference: savedSource, dedupeKey } = original.savedVersion;
  const { channel, externalSystem, externalRecordId, occurredAt } = savedSource;
  const forged = await getFastifyInstance(app).inject({ method: "POST", url: "/v1/physical-goals", payload: {
    intent: "Different purported draft", effectiveFrom: null, targetDate: null, criteria: [],
    dedupeKey, sourceReference: { channel, externalSystem, externalRecordId, occurredAt }
  } });
  expect(forged.statusCode).toBe(400);
  const legacyDraft = { intent: "Independent draft", effectiveFrom: null, targetDate: null, criteria: [],
    dedupeKey: "physical-goal:legacy-draft",
    sourceReference: { channel: "manual", externalSystem: null, externalRecordId: null, occurredAt: null } };
  const drafted = await getFastifyInstance(app).inject({
    method: "POST", url: "/v1/physical-goals", payload: legacyDraft
  });
  expect(drafted.statusCode).toBe(201);
  const legacyRevision = await getFastifyInstance(app).inject({
    method: "POST", url: `/v1/physical-goals/${drafted.json().id}/versions`, payload: { ...legacyDraft, dedupeKey }
  });
  expect(legacyRevision.statusCode).toBe(201);
  expect((await call(save, create, freshToken)).structuredContent).toEqual(original);

  const update = {
    ...create, action: "update", id: original.goal.id, idempotencyKey: "physical-goal:update-2",
    expectedLockVersion: original.goal.lockVersion, intent: "Preserve muscle and prioritize gradual fat loss"
  };
  expect((await call(save, update, otherToken)).structuredContent.reason).toBe("goal_missing");
  const revisions = await Promise.all([
    call(save, update, freshToken),
    call(save, { ...update, idempotencyKey: "physical-goal:concurrent", intent: "Conflicting concurrent change" })
  ]);
  const saved = revisions.find(result => result.structuredContent.outcome === "saved")?.structuredContent;
  expect(saved).toMatchObject({ savedVersion: { version: 2 }, goal: { status: "active", lockVersion: 2 } });
  expect(revisions.filter(result => result.structuredContent.reason === "stale_goal")).toHaveLength(1);
  const projected = (await call("get_daily_decision_context", {}, freshToken)).structuredContent.physicalGoals.items;
  expect(projected).toMatchObject([{ id: saved.savedVersion.id, intent: saved.savedVersion.intent }]);
  expect((await call(list, {}, otherFreshToken)).structuredContent.items).toHaveLength(1);
  expect((await call(save, create)).structuredContent).toMatchObject({ outcome: "replayed",
    savedVersion: { id: original.savedVersion.id }, goal: { currentVersion: { id: saved.savedVersion.id } } });

  const complete = { id: original.goal.id, action: "complete", expectedLockVersion: 2 };
  expect((await call(transition, complete, otherToken)).structuredContent.reason).toBe("goal_missing");
  expect((await call(transition, complete)).structuredContent).toMatchObject({ outcome: "transitioned", goal: { status: "completed" } });
  expect((await call(transition, complete, freshToken)).structuredContent.outcome).toBe("already_in_state");
  expect((await call(save, create)).structuredContent).toMatchObject({ outcome: "replayed", goal: { status: "completed" } });
  expect((await call("get_daily_decision_context")).structuredContent.physicalGoals.items).toEqual([]);
  expect((await goals.history(original.goal.id)).versions.map(version => version.version)).toEqual([1, 2]);

  const second = (await call(save, { ...create, intent: "Second goal", idempotencyKey: "physical-goal:create-2" })).structuredContent;
  expect(second).toMatchObject({ outcome: "saved", goal: { status: "active" } });
  const cancelled = await call(transition, { id: second.goal.id, action: "cancel", expectedLockVersion: 1 });
  expect(cancelled.structuredContent).toMatchObject({ outcome: "transitioned", goal: { status: "cancelled" } });
  expect((await call(list, { status: "active" })).structuredContent.items).toEqual([]);
});

it("keeps historical strength in daily totals after a confirmed program start at B", async () => {
  const { localDate, timezone } = (await call()).structuredContent;
  const cadence = { kind: "rolling_weekly", strengthSessionsPerWeek: 2, workoutSequence: [1, 2], lightCardio: null };
  const workouts = ["A", "B"].map(name => ({ name: `Example ${name}`, prescriptions: [{
    exercise: { name: "Synthetic press", category: "strength", movementPattern: null, equipment: null,
      instructions: null, note: null },
    loadBasis: "external_weight", targetWeightKg: 20, targetSets: 3, targetRepsMin: 8, targetRepsMax: 12,
    targetRir: null, progressionIncrementKg: null, note: null
  }] }));
  const save = "save_confirmed_training_program";
  const first = (await call(save, { name: "Original A/B", note: null, expectedActiveProgramId: null,
    expectedLockVersion: null, cadence, workouts: [...workouts, {
      name: "Mobility",
      prescriptions: [{ ...workouts[0]!.prescriptions[0]!, exercise: {
        name: "Synthetic mobility", category: "mobility", movementPattern: null, equipment: null,
        instructions: null, note: null
      } }]
    }] })).structuredContent.program;
  const recordSession = async (date: string, versionId: string, position: number, dedupeKey: string,
    completionState = "completed") => (await call("record_workout_session_v2", {
    localDate: date, timezone, occurredAt: null, temporalPrecision: "local_date", completionState,
    programVersionId: versionId, programWorkoutPosition: position, workoutName: `Example ${position === 1 ? "A" : "B"}`,
    externalActivityId: null, venueLabel: null, feeling: null, note: null,
    exercises: [], confidence: 1, dedupeKey,
    sourceReference: { channel: "manual", externalSystem: null, externalRecordId: null, occurredAt: null }
  })).structuredContent;
  const before = [
    await recordSession(shiftLocalDate(localDate, -6), first.activeVersionId, 2, "training:older-b"),
    await recordSession(shiftLocalDate(localDate, -1), first.activeVersionId, 1, "training:latest-a")
  ];
  await recordSession(shiftLocalDate(localDate, -7), first.activeVersionId, 1, "training:outside-window");
  await recordSession(shiftLocalDate(localDate, -2), first.activeVersionId, 3, "training:mobility");
  await recordSession(localDate, first.activeVersionId, 2, "training:unfinished", "in_progress");

  const replacement = {
    name: "Restored A/B", note: null, workouts, newProgramId: randomUUID(), expectedActiveProgramId: first.id,
    expectedActiveVersionId: first.activeVersionId, expectedLockVersion: first.lockVersion,
    cadence: { ...cadence, workoutSequence: [2, 1] }
  };
  const second = (await call(save, replacement)).structuredContent;
  expect(second).toMatchObject({ outcome: "created", program: { id: replacement.newProgramId } });
  expect((await call(save, replacement, freshToken)).structuredContent).toMatchObject({
    outcome: "unchanged", program: { activeVersionId: second.program.activeVersionId }
  });
  const daily = (await call("get_daily_decision_context", {}, freshToken)).structuredContent;
  expect(daily).toMatchObject({
    recentTrainingActivity: { from: shiftLocalDate(localDate, -6), to: localDate, confirmedStrengthSessions: 2 },
    training: { nextStep: { state: "training_options", recentProgress: { strengthCompleted: 0 },
      strength: { workoutPosition: 2, reason: "sequence_start" } } }
  });
  for (const previous of before) {
    expect((await call("list_workout_sessions_v2", { localDate: previous.localDate })).structuredContent.items)
      .toContainEqual(previous);
  }
  expect((await call("get_daily_decision_context", {}, otherToken)).structuredContent.recentTrainingActivity)
    .toMatchObject({ confirmedStrengthSessions: 0 });

  await recordSession(localDate, second.program.activeVersionId, 2, "training:restored-b");
  const next = (await call("get_training_context_v2", { localDate: shiftLocalDate(localDate, 1), historyLimit: 1 })).structuredContent.nextStep;
  expect(next).toMatchObject({
    state: "training_options", recentProgress: { strengthCompleted: 1 },
    strength: { workoutPosition: 1, reason: "sequence_continues" }
  });
  const updated = (await call(save, { ...replacement, newProgramId: undefined, expectedActiveProgramId: second.program.id,
    expectedActiveVersionId: second.program.activeVersionId, expectedLockVersion: second.program.lockVersion,
    note: "Compatible change after recorded B" })).structuredContent.program;
  expect(updated.activeVersionId).not.toBe(second.program.activeVersionId);
  expect((await call("get_training_context_v2", { localDate: shiftLocalDate(localDate, 1) })).structuredContent.nextStep)
    .toMatchObject({ state: "training_options", strength: { workoutPosition: 1, reason: "sequence_continues" } });
  const successor = (await call(save, { ...replacement, newProgramId: randomUUID(), expectedActiveProgramId: updated.id,
    expectedActiveVersionId: updated.activeVersionId, expectedLockVersion: updated.lockVersion, cadence })).structuredContent.program;
  expect((await call("get_training_context_v2", { localDate: shiftLocalDate(localDate, 1) })).structuredContent.nextStep)
    .toMatchObject({ state: "training_options", recentProgress: { strengthCompleted: 0 },
      strength: { programVersionId: successor.activeVersionId, workoutPosition: 1, reason: "sequence_start" } });
});

it("projects current same-date context notes alongside the soreness signal through authorized MCP", async () => {
  const { localDate, timezone } = (await call()).structuredContent;
  const sourceReference = { channel: "manual", externalSystem: null, externalRecordId: null, occurredAt: null };
  const note = { localDate, timezone, sourceReference, contextKind: "general",
    dedupeKey: "recovery:details", text: "Synthetic note: both calves sore on stairs." };
  const saved = (await call("record_daily_context_note", note)).structuredContent;
  await call("record_daily_context_note", { ...note, localDate: shiftLocalDate(localDate, -1),
    dedupeKey: "recovery:other-date", text: "Earlier note that should not appear." });
  const observed = (await call("record_recovery_observation", {
    localDate, timezone, kind: "subjective", temporalPrecision: "local_date", quality: "reliable",
    sourceReference, detail: { type: "subjective", signal: "sore" }, dedupeKey: "recovery:subjective"
  })).structuredContent;
  expect(observed.detail.signal).toBe("sore");
  const first = (await call("get_daily_decision_context", {}, freshToken)).structuredContent;
  expect(first).toMatchObject({
    facts: { wellbeingSignals: [{ signal: "sore" }] },
    contextNotes: [{ id: saved.id, localDate, contextKind: "general", text: note.text }]
  });
  expect(first.contextNotes).toHaveLength(1);
  const text = "Corrected synthetic note: only the left calf is sore on stairs.";
  const corrected = (await call("correct_daily_context_note", {
    ...note, id: saved.id, dedupeKey: "recovery:details-correction", reason: "Corrected location", text
  })).structuredContent;
  const current = (await call("get_daily_decision_context", {}, freshToken)).structuredContent;
  expect(current.contextNotes).toEqual([{ id: corrected.id, localDate, contextKind: "general", text }]);
  expect(current.evidenceChecksum).not.toBe(first.evidenceChecksum);
  const http = await getFastifyInstance(app).inject({ method: "GET", url: "/v1/daily-assessment/context" });
  expect(http.statusCode, http.body).toBe(200);
  expect(http.json()).toMatchObject({ contextNotes: current.contextNotes, recentTrainingActivity: current.recentTrainingActivity });
  expect((await call("get_daily_decision_context", {}, otherFreshToken)).structuredContent.contextNotes).toEqual([]);
});

it("keeps prior recovery evidence dated when midnight passes in the Person timezone", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date("2026-03-29T21:59:00Z"));
    const localDate = "2026-03-29";
    const timezone = "Europe/Belgrade";
    const sourceReference = { channel: "manual", externalSystem: null, externalRecordId: null, occurredAt: null };
    const note = { localDate, timezone, sourceReference, contextKind: "general", text: "Synthetic calf soreness after the run.",
      dedupeKey: "midnight:note" };
    const saved = (await call("record_daily_context_note", note)).structuredContent;
    const oldestIncluded = (await call("record_daily_context_note", { ...note, localDate: "2026-03-28",
      dedupeKey: "midnight:two-days" })).structuredContent;
    await call("record_daily_context_note", { ...note, localDate: "2026-03-27", dedupeKey: "midnight:outside" });
    const observed = (await call("record_recovery_observation", {
      localDate, timezone, kind: "subjective", temporalPrecision: "instant", observedFrom: "2026-03-29T20:00:00Z",
      observedUntil: "2026-03-29T20:00:00Z", quality: "reliable", sourceReference, detail: { type: "subjective", signal: "sore" },
      dedupeKey: "midnight:subjective"
    })).structuredContent;
    expect((await call()).structuredContent).toMatchObject({ localDate,
      contextNotes: [{ id: saved.id }], facts: { wellbeingSignals: [{ signal: "sore" }] } });

    vi.setSystemTime(new Date("2026-03-29T22:01:00Z"));
    const beforeCorrection = (await call("get_daily_decision_context", {}, freshToken)).structuredContent;
    expect(beforeCorrection).toMatchObject({ localDate: "2026-03-30", contextNotes: [], facts: { wellbeingSignals: [] },
      historicalRecovery: { observations: [{ id: observed.id, localDate, observedFrom: "2026-03-29T20:00:00.000Z",
        detail: { type: "subjective", signal: "sore" } }] } });
    expect(beforeCorrection.historicalRecovery.contextNotes.map((item: { id: string }) => item.id))
      .toEqual([oldestIncluded.id, saved.id]);
    const correctedText = "Synthetic correction: soreness was limited to the left calf.";
    const corrected = (await call("correct_daily_context_note", { ...note, id: saved.id, text: correctedText,
      reason: "Corrected symptoms", dedupeKey: "midnight:correction" })).structuredContent;
    const next = (await call()).structuredContent;
    expect(next.historicalRecovery.contextNotes).toEqual([
      { id: oldestIncluded.id, localDate: "2026-03-28", contextKind: "general", text: note.text },
      { id: corrected.id, localDate, contextKind: "general", text: correctedText }
    ]);
    expect(next.evidenceChecksum).not.toBe(beforeCorrection.evidenceChecksum);
    expect((await call("get_daily_decision_context", {}, otherFreshToken)).structuredContent.historicalRecovery)
      .toEqual({ contextNotes: [], observations: [] });
    const http = await getFastifyInstance(app).inject({ method: "GET", url: "/v1/daily-assessment/context" });
    expect(http.json().historicalRecovery).toEqual(next.historicalRecovery);
  } finally {
    vi.useRealTimers();
  }
});

it("keeps observed Garmin minutes separate from overlapping and unclassified episodes", async () => {
  const { localDate, timezone } = (await call()).structuredContent;
  const date = shiftLocalDate(localDate, -1);
  const start = shiftLocalDate(localDate, -6);
  const excluded = shiftLocalDate(localDate, -7);
  const providerId = randomUUID(), recoveryConnectionId = randomUUID(), consentId = randomUUID(), connectionId = randomUUID();
  await database.pool.query("insert into recovery_providers (id, key, name) values ($1,$2,'Garmin evidence test')", [providerId, providerId]);
  await database.pool.query("insert into recovery_connections (id, person_id, provider_id, dedupe_key) values ($1,$2,$3,$4)", [recoveryConnectionId, personId, providerId, providerId]);
  await database.pool.query("insert into recovery_consents (id, person_id, connection_id, purpose, retention_mode, integration_import_scopes) values ($1,$2,$3,'training','indefinite',ARRAY['training'])", [consentId, personId, recoveryConnectionId]);
  await database.pool.query("insert into integration_connections (id, person_id, recovery_connection_id, consent_id, provider_key) values ($1,$2,$3,$4,'garmin_personal')", [connectionId, personId, recoveryConnectionId, consentId]);
  const fitness = new ConnectedProviderRepository(database);
  const connection = { id: connectionId, personId, consentId, providerKey: "garmin_personal" };
  for (const [summaryDate, moderateMinutes] of [[start, 0], [date, 42], [excluded, 90]] as const) {
    expect(await fitness.importFitnessDay(connection, { identity: summaryDate, localDate: summaryDate, timezone,
      fitness: { energyMovement: { moderateMinutes, vigorousMinutes: null, restingExpenditureKcal: null,
        activeExpenditureKcal: null, totalExpenditureKcal: null, movementDistanceMeters: null, floorsUp: null, floorsDown: null } } }))
      .toBe("created");
  }
  const training = new TrainingRepository(database);
  const seed = async (factDate: string, hour: string, name: string, durationSeconds: number, sport: string | null) => {
    const input = { personId, connectionId, consentId, providerIdentity: randomUUID(), normalizedChecksum: "a".repeat(64),
      occurredAt: `${factDate}T${hour}:00Z`, localDate: factDate, timezone, name, durationSeconds, distanceMeters: null,
      trainingLoad: null, trainingLoadBasis: null, trainingLoadBasisVersion: null, averageHeartRate: null,
      maximumHeartRate: null, deviceName: null, sourceProvider: "garmin_personal", garminAttributed: true };
    expect(await training.importExternalActivity(input)).toBe("created");
    if (sport !== null) expect(await training.importExternalActivityDetails({ ...input, fileChecksum: "c".repeat(64),
      normalizationVersion: "standard-fit-details-v1", payload: { sessions: [{ startTimestamp: input.occurredAt,
        elapsedSeconds: durationSeconds, timerSeconds: durationSeconds, sport, records: [], laps: [], timerEvents: [] }] } })).toBe(true);
    return input;
  };
  const run = await seed(date, "08:00", "Standalone Run", 1800, "running");
  expect(await training.importExternalActivity({ ...run, name: "Corrected Standalone Run", normalizedChecksum: "b".repeat(64) })).toBe("corrected");
  await seed(date, "10:00", "Treadmill", 600, "running");
  await seed(date, "10:05", "Recorded Strength", 1800, "training");
  await seed(date, "12:30", "Other Activity", 1800, "swimming");
  await seed(date, "14:30", "Unknown Activity", 300, null);
  await seed(excluded, "14:30", "Outside", 300, null);
  const strength = (await training.listExternalActivitiesForLocalDate(personId, date)).find(activity => activity.name === "Recorded Strength")!;
  const manual = await call("record_workout_session_v2", { localDate: date, timezone, occurredAt: strength.occurredAt,
    completionState: "completed", programVersionId: null, programWorkoutPosition: null, workoutName: "Manual strength",
    externalActivityId: strength.id, venueLabel: null, feeling: null, note: null, exercises: [], confidence: 1,
    dedupeKey: "garmin-minute-test:strength", sourceReference: { channel: "manual", externalSystem: null, externalRecordId: null, occurredAt: null } });
  expect(manual.structuredContent.externalActivityId).toBe(strength.id);
  const noteText = "The 10:00 UTC treadmill was a warmup for strength. The 08:00 UTC run was standalone.";
  const roleNote = (await call("record_daily_context_note", { localDate: date, timezone, contextKind: "general", text: noteText,
    dedupeKey: "garmin-minute-test:roles", sourceReference: { channel: "manual", externalSystem: null, externalRecordId: null, occurredAt: null } })).structuredContent;

  const result = (await call()).structuredContent;
  expect(result.recentActivityEvidence).toHaveLength(7);
  expect(result.recentActivityEvidence.map((item: { moderateMinutes: number | null }) => item.moderateMinutes))
    .toEqual([0, null, null, null, null, 42, null]);
  expect(result.recentGarminActivities).toHaveLength(5);
  expect(result.recentGarminActivities).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: "Corrected Standalone Run", durationSeconds: 1800, fitSports: ["running"], sessionEvidence: "unlinked" }),
    expect.objectContaining({ name: "Treadmill", durationSeconds: 600, fitSports: ["running"], sessionEvidence: "possible_overlap" }),
    expect.objectContaining({ id: strength.id, fitSports: ["training"], sessionEvidence: "linked_session" }),
    expect.objectContaining({ name: "Other Activity", fitSports: ["swimming"] }),
    expect.objectContaining({ name: "Unknown Activity", fitSports: [] })
  ]));
  expect(result.historicalRecovery.contextNotes).toContainEqual({ id: roleNote.id, localDate: date, contextKind: "general", text: noteText });
  const step = (await call("get_training_context_v2", { localDate })).structuredContent.nextStep;
  expect(step.state).not.toBe("needs_classification");
  expect((await call("get_daily_decision_context", {}, otherFreshToken)).structuredContent.recentGarminActivities).toEqual([]);
  await database.pool.query("update recovery_consents set status='revoked', revoked_at=now(), revocation_reason='test' where id=$1", [consentId]);
  const revoked = (await call()).structuredContent;
  expect(revoked.recentGarminActivities.every((activity: { fitSports: string[] }) => activity.fitSports.length === 0)).toBe(true);
  expect(revoked.evidenceChecksum).not.toBe(result.evidenceChecksum);
});

it("imports historical Garmin updates on a scheduled pass and rereads both MCP balance totals", async () => {
  const anchor = new Date().toISOString().slice(0, 10);
  const date = shiftLocalDate(anchor, -3);
  const stableDate = shiftLocalDate(anchor, -4);
  const after = `${date}T21:00:00Z`;
  const localBoundary = `${shiftLocalDate(date, 1)}T00:00:00.000`;
  const partialCutoff = `${date}T16:30:00Z`;
  const accessToken = `header.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}.signature`;
  let summary: { calories?: { burnedTotal: number; burnedResting: number; burnedActive: number };
    wellnessChronology: { endTimestampGmt: string; endTimestampLocal?: string }; movement: { steps: { distanceInMeters: number } } } = {
    calories: { burnedTotal: 1700, burnedResting: 1500, burnedActive: 200 },
    wellnessChronology: { endTimestampGmt: partialCutoff, endTimestampLocal: `${date}T19:30:00` }, movement: { steps: { distanceInMeters: 500 } } };
  let profileTimezone = "UTC";
  const watchDate = (await call("get_current_recovery_context", {}, otherToken)).structuredContent.localDate;
  let watch: "off" | "full" | "partial" | "malformed" = "off";
  const provider = new GarminPersonalProvider({ fetch: vi.fn(async input => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/token")) return new Response(accessToken);
    if (url.pathname.endsWith("/settings")) return Response.json({ timeZone: profileTimezone });
    if (watch !== "off" && url.searchParams.get("date") === watchDate) {
      if (url.pathname.endsWith("/dailySleep") && watch === "malformed")
        return Response.json({ calendarDate: watchDate, userProfilePK: 193, sleepTimeSeconds: -1 });
      if (url.pathname.endsWith("/dailySleep")) return Response.json(watch === "full"
        ? { calendarDate: watchDate, userProfilePK: 193, sleepTimeSeconds: 25200, dailyNapDTOS: [
          { calendarDate: watchDate, userProfilePK: 193, napTimeSec: 1200,
            napStartTimestampGMT: `${watchDate}T11:00:00Z`, napEndTimestampGMT: `${watchDate}T11:20:00Z` }
        ] }
        : { calendarDate: null, userProfilePK: null, id: null, sleepNeed: { actual: 480 } });
      if (url.pathname.endsWith("/dailyHeartRate")) return Response.json({
        calendarDate: watchDate, userProfilePK: 193, restingHeartRate: watch === "full" ? 51 : 52 });
    }
    if (watch !== "off" && url.pathname.includes("/hrv-service/") && url.pathname.endsWith(watchDate)) {
      if (watch === "malformed") return Response.json({ hrvSummaries: [] });
      return Response.json({ userProfilePk: 193, hrvSummaries: [
        { calendarDate: watchDate, lastNightAvg: watch === "full" ? 71 : "malformed" }
      ] });
    }
    if (url.pathname.endsWith("/dailysummaries")) return Response.json({ data: [
      { calendarDate: date, userProfilePk: 193, ...summary },
      { calendarDate: stableDate, userProfilePk: 193, calories: { burnedTotal: 1800, burnedResting: 1800, burnedActive: 0 },
        wellnessChronology: { endTimestampGmt: `${shiftLocalDate(stableDate, 1)}T00:00:00Z`,
          endTimestampLocal: `${shiftLocalDate(stableDate, 1)}T00:00:00` } }
    ].filter(row => row.calendarDate >= url.searchParams.get("startDate")! && row.calendarDate <= url.searchParams.get("endDate")!) });
    if (url.pathname.endsWith("/activities")) return Response.json([]);
    return new Response(null, { status: 204 });
  }) as typeof fetch });
  const store = new IntegrationRepository<GarminPersonalConnection>(database, "garmin_personal");
  const fitness = new ConnectedProviderRepository(database);
  const cipher = new ConnectionCredentialCipher("synthetic", new Map([["synthetic", Buffer.alloc(32, 193)]]));
  const worker = new GarminPersonalService(new SyntheticPersonContext(otherPersonId), new RecoveryRepository(database),
    new TrainingRepository(database), { store, provider, cipher }, null, fitness);
  await worker.connect({ apiKey: "synthetic-garmin-personal-key", consent: true });
  const meals = new NutritionRepository(database);
  for (const [mealDate, caloriesKcal] of [[date, 1900], [stableDate, 2000]] as const) {
    await meals.createMeal(otherPersonId, { occurredAt: `${mealDate}T12:00:00Z`, timezone: "UTC", kind: "lunch",
      sourceReference: { channel: "manual", externalSystem: null, externalRecordId: null, occurredAt: null },
      dedupeKey: `energy-test:${mealDate}`, items: [{ foodVersionId: null, label: "Synthetic meal", amountKind: "quantified",
        quantity: 1, unit: "serving", amountDescription: null, estimateMethod: null, amountConfidence: null,
        nutrients: { caloriesKcal, proteinG: null, fatG: null, carbsG: null, fiberG: null, alcoholG: null, carbsBasis: null } }] });
  }
  const scheduledPass = async (partial = false) => {
    const previousSuccess = (await worker.status()).lastSuccessfulSyncAt;
    // Advance only this isolated connection to its next scheduled deadline; do not request a manual sync.
    await database.pool.query(`update integration_connections set next_attempt_at = case when person_id=$1
      then clock_timestamp()-interval '1 minute' else clock_timestamp()+interval '1 day' end`, [otherPersonId]);
    expect(await worker.processNext("energy-test-worker", 60_000)).toBe(true);
    const status = await worker.status();
    expect(status.failureCode).toBeNull();
    if (partial) expect(status.lastSuccessfulSyncAt).toBe(previousSuccess);
    else expect(status.lastSuccessfulSyncAt).not.toBe(previousSuccess);
    return status;
  };
  const query = { localDate: anchor, timezone: "UTC" };
  const report = async (sessionToken = otherToken) => {
    const response = await call("get_recent_energy_balance", query, sessionToken);
    expect(response.isError, response.content?.[0]?.text).not.toBe(true);
    return response.structuredContent;
  };
  await scheduledPass();
  const initial = await report();
  expect(initial).toMatchObject({ accumulatedBalanceKcal: 400, balanceDayCount: 2,
    balanceCoverage: { provisionalDayCount: 1, confirmedDayCount: 1, unavailableDayCount: 5, confirmedAccumulatedBalanceKcal: 200 } });
  expect(initial.days[4]).toMatchObject({ localDate: date, garminTotalExpenditureKcal: 1700,
    balanceKcal: 200, balanceStatus: "provisional", garminExpenditure: { status: "provisional", dayBoundaryReached: false,
      observedThrough: new Date(partialCutoff).toISOString(), updatedAt: expect.any(String) } });
  const [before] = await fitness.readFitnessDays(otherPersonId, date, date);

  summary = { ...summary, calories: { burnedTotal: 2200, burnedResting: 1900, burnedActive: 300 },
    wellnessChronology: { endTimestampGmt: after, endTimestampLocal: `${localBoundary}+03:00` } };
  await scheduledPass();
  const correctedReport = await report(otherFreshToken);
  expect(correctedReport).toMatchObject({ accumulatedBalanceKcal: -100, balanceDayCount: 2,
    balanceCoverage: { provisionalDayCount: 0, confirmedDayCount: 2, unavailableDayCount: 5, confirmedAccumulatedBalanceKcal: -100 } });
  expect(correctedReport.days[4]).toMatchObject({ localDate: date, garminTotalExpenditureKcal: 2200, balanceKcal: -300,
    balanceStatus: "complete_by_available_evidence", garminExpenditure: { dayBoundaryReached: true, observedThroughLocal: localBoundary,
      observedThrough: new Date(after).toISOString(), updatedAt: expect.any(String) } });
  expect(correctedReport.days[3].garminExpenditure.activeKcal).toBe(0);
  const [updated] = await fitness.readFitnessDays(otherPersonId, date, date);
  expect(updated).toMatchObject({ version: before!.version + 1, supersedesId: before!.id });
  expect(updated!.energyEvidence!.updatedAt).not.toBe(before!.energyEvidence!.updatedAt);
  expect((await report(token)).days[4]).toMatchObject({ balanceKcal: null, garminTotalExpenditureKcal: null,
    garminExpenditure: { status: "unavailable", updatedAt: null } });

  await scheduledPass();
  expect((await fitness.readFitnessDays(otherPersonId, date, date))[0]!.id).toBe(updated!.id);
  profileTimezone = "Asia/Tokyo";
  summary = { wellnessChronology: summary.wellnessChronology, movement: { steps: { distanceInMeters: 725 } } };
  await scheduledPass();
  const [movementOnly] = await fitness.readFitnessDays(otherPersonId, date, date);
  expect(movementOnly).toMatchObject({ version: updated!.version + 1, energyEvidence: updated!.energyEvidence,
    values: { totalExpenditureKcal: 2200, movementDistanceMeters: 725 } });
  expect(await report()).toEqual(correctedReport);

  watch = "full";
  const healthy = await scheduledPass();
  await database.pool.query(`update integration_connections set lifecycle='degraded', failure_code='provider_timeout'
    where person_id=$1 and provider_key='garmin_personal'`, [otherPersonId]);
  watch = "partial";
  summary = { ...summary, calories: { burnedTotal: 2300, burnedResting: 1900, burnedActive: 400 } };
  const partial = await scheduledPass(true);
  expect(partial).toMatchObject({ lifecycle: "active", failureCode: null, historicalImport: healthy.historicalImport });
  expect(partial.lastDataAt).not.toBe(healthy.lastDataAt);
  const replay = await scheduledPass(true);
  expect(replay.lastDataAt).toBe(partial.lastDataAt);
  watch = "malformed";
  for (let attempt = 0; attempt < 2; attempt++) {
    const retried = await scheduledPass(true);
    expect(retried.lastDataAt).toBe(partial.lastDataAt);
    expect(retried.historicalImport).toEqual(healthy.historicalImport);
  }
  expect((await report()).days[4]).toMatchObject({ garminTotalExpenditureKcal: 2300, balanceKcal: -400 });
  const current = await call("get_current_recovery_context", {}, otherFreshToken);
  const daily = await call("get_daily_decision_context", {}, otherToken);
  for (const response of [current, daily]) expect(response.isError, response.content?.[0]?.text).not.toBe(true);
  for (const recovery of [current.structuredContent, daily.structuredContent.recovery]) {
    expect(recovery.localDate).toBe(watchDate);
    expect(recovery.targetDateDelivery).toBe("supported_facts_present");
    expect(recovery.metricDelivery).toEqual(expect.arrayContaining([
      expect.objectContaining({ metric: "resting_heart_rate", state: "confirmed_present" }),
      expect.objectContaining({ metric: "sleep", state: "retained_unconfirmed" }),
      expect.objectContaining({ metric: "hrv_rmssd", state: "retained_unconfirmed" }),
      expect.objectContaining({ metric: "sleep_score", state: "unknown" })
    ]));
    const observations = recovery.observations.items.map((row: { detail: unknown }) => row.detail);
    expect(observations).toHaveLength(4);
    expect(observations).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "sleep", totalSleepMinutes: 420 }),
      expect.objectContaining({ type: "sleep", sleepKind: "nap", totalSleepMinutes: 20 }),
      expect.objectContaining({ metric: "resting_heart_rate", value: 52 }),
      expect.objectContaining({ metric: "hrv_rmssd", value: 71 })
    ]));
  }
});

async function occupyPool(): Promise<PoolClient[]> {
  expect(database.pool.options.max).toBe(10);
  const clients: PoolClient[] = [];
  try {
    for (let index = 0; index < 10; index += 1) clients.push(await database.pool.connect());
    return clients;
  } catch (error) {
    for (const client of clients) client.release();
    throw error;
  }
}

async function waitForQueue(): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (database.pool.waitingCount > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("MCP did not reach the database pool queue");
}

describe("Daily MCP reads with the deployed database pool capacity", () => {
  it("waits beyond the old one-second budget and reads real owner facts after release", async () => {
    const clients = await occupyPool();
    const logCount = logs.length;
    let settled = false;
    const pending = call().finally(() => { settled = true; });
    try {
      await waitForQueue();
      await new Promise((resolve) => setTimeout(resolve, 1500));
      expect(settled).toBe(false);
      for (const client of clients.splice(0)) client.release();
      const result = await pending;
      expect(result.isError).not.toBe(true);
      expect(result.structuredContent).toMatchObject({ state: "available", timezone: "Europe/Belgrade" });
      expect(logs).toHaveLength(logCount);
      expect(authorize).toHaveBeenCalledWith(`Bearer ${token}`, MCP_READ_SCOPE, false);
    } finally {
      for (const client of clients) client.release();
      await pending;
    }
  });

  it("bounds sustained exhaustion, correlates a private reason and recovers after release", async () => {
    const clients = await occupyPool();
    const logCount = logs.length;
    const started = performance.now();
    try {
      const failed = await call();
      expect(performance.now() - started).toBeGreaterThanOrEqual(4500);
      expect(performance.now() - started).toBeLessThan(10000);
      expect(failed).toMatchObject({ isError: true, structuredContent: {
        outcome: "unknown", reason: "read_failed", diagnosticId: expect.any(String)
      } });
      expect(logs).toHaveLength(logCount + 1);
      const log = JSON.parse(logs.at(-1)!);
      expect(log).toMatchObject({ event: "mcp_context_read_failed", tool: "get_daily_decision_context",
        failureStage: "execute", failureReason: "pool_acquisition_timeout", diagnosticId: failed.structuredContent.diagnosticId });
      expect(log).not.toHaveProperty("databaseCode");
      expect(Object.keys(failed.structuredContent).sort()).toEqual(["diagnosticId", "outcome", "reason"]);
      const output = JSON.stringify(failed) + logs.slice(logCount).join("");
      for (const privateValue of [token, personId, container.getConnectionUri(), "timeout exceeded when trying to connect"])
        expect(output).not.toContain(privateValue);
    } finally { for (const client of clients) client.release(); }
    expect((await call()).structuredContent.state).toBe("available");
    expect(logs).toHaveLength(logCount + 1);
  });
});
