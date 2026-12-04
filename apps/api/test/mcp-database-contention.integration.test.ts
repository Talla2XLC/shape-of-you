import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import Fastify, { type FastifyInstance } from "fastify";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { AppConfig } from "@shape-of-you/config";
import { buildApp } from "../src/app.js";
import { RequestPersonContext } from "../src/application/person-context.js";
import { BodyMeasurementSessionService } from "../src/body-measurement-sessions/body-measurement-session.service.js";
import { CurrentRecoveryContextService } from "../src/coaching/current-recovery-context.service.js";
import { CoachingService } from "../src/coaching/coaching.service.js";
import { DailyAssessmentService } from "../src/coaching/daily-assessment.service.js";
import { DailyDecisionContextService } from "../src/coaching/daily-decision-context.service.js";
import { DailyContextNoteService } from "../src/daily-context-notes/daily-context-note.service.js";
import { DailyProjectionService } from "../src/daily-projections/daily-projection.service.js";
import { createDatabase, type DatabaseContext } from "../src/database/context.js";
import { runMigrations } from "../src/database/migrate.js";
import { McpAuthorizer, MCP_COACHING_RULES_WRITE_SCOPE, MCP_READ_SCOPE, type McpAuthorizationBoundary } from "../src/mcp/oauth.js";
import { registerMcpRoutes } from "../src/mcp/server.js";
import { NutritionService } from "../src/nutrition/nutrition.service.js";
import { PhysicalGoalService } from "../src/physical-goals/physical-goal.service.js";
import { RecoveryService } from "../src/recovery/recovery.service.js";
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
    SHUTDOWN_TIMEOUT_MS: 1000
  };
  // Exercise deployed pool capacity while disabling background workers in the test app.
  database = createDatabase({ ...config, NODE_ENV: "production" });
  closePool = trackPoolShutdown(database.pool);
  await database.pool.query("insert into persons (id, kind, status) values ($1, 'real', 'active'), ($2, 'real', 'active')", [personId, otherPersonId]);
  const personContext = new RequestPersonContext(personId);
  app = await buildApp({ config, database, personContext });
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
  const ownerScopes = `${MCP_READ_SCOPE} ${MCP_COACHING_RULES_WRITE_SCOPE}`;
  const sign = (subject: string, session: string, scope = ownerScopes) => new SignJWT({ scope })
    .setProtectedHeader({ alg: "ES256", kid: jwk.kid }).setIssuer(issuer).setAudience(resource)
    .setSubject(subject).setJti(session).setExpirationTime("10m").sign(pair.privateKey);
  [token, freshToken, otherToken, otherFreshToken, otherReadOnlyToken] = await Promise.all([
    sign("primary", "initial"), sign("primary", "fresh"), sign("secondary", "initial"),
    sign("secondary", "fresh"), sign("secondary", "read-only", MCP_READ_SCOPE)
  ]);
  const authorizer = new McpAuthorizer(issuer, `${issuer}/jwks`, resource, {
    resolveAuthorizedPersons: async (_issuer, subject) => {
      if (subject === "primary") return [{ personId, roles: ["owner"] }];
      if (subject === "secondary") return [{ personId: otherPersonId, roles: ["owner"] }];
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
      coaching: app.get(CoachingService)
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
