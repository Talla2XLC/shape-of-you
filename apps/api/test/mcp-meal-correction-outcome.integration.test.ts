import { randomUUID } from "node:crypto";
import type { Meal } from "@shape-of-you/contracts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createDatabase, type DatabaseContext } from "../src/database/context.js";
import { runMigrations } from "../src/database/migrate.js";
import { NutritionRepository } from "../src/storage/nutrition-repository.js";
import { NutritionService } from "../src/nutrition/nutrition.service.js";
import { WeightMeasurementRepository } from "../src/storage/weight-measurement-repository.js";
import { WeightMeasurementService } from "../src/weight-measurements/weight-measurement.service.js";
import { DailyProjectionService } from "../src/daily-projections/daily-projection.service.js";
import { readEvidenceRevision } from "../src/storage/daily-assessment-repository.js";
import { mcpMealServer, decimalMenuMeal } from "./fixtures/mcp-meal-server.js";

import { trackPoolShutdown } from "./support/pool-shutdown.js";

let closePool: (() => Promise<void>) | undefined;
let container: StartedPostgreSqlContainer | undefined;
let database: DatabaseContext;
beforeAll(async () => {
  let url = process.env.SOY_MEAL_TEST_DATABASE_URL;
  if (url) {
    const parsed = new URL(url);
    if (parsed.hostname !== "127.0.0.1" || parsed.pathname !== "/shape_of_you_task0177_test" || !parsed.port || parsed.port === "5432") {
      throw new Error("Expected dedicated isolated loopback test database");
    }
  } else {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    url = container.getConnectionUri();
  }
  vi.stubEnv("PERSON_CONTEXT_MODE", "synthetic");
  vi.stubEnv("SYNTHETIC_PERSON_ID", randomUUID());
  await runMigrations(url);
  database = createDatabase({ NODE_ENV: "test", HOST: "127.0.0.1", PORT: 3000,
    DATABASE_URL: url, LOG_LEVEL: "silent", PERSON_CONTEXT_MODE: "synthetic",
    SYNTHETIC_PERSON_ID: randomUUID(), SHUTDOWN_TIMEOUT_MS: 1000 });
  closePool = trackPoolShutdown(database.pool);
});
afterAll(async () => { await closePool?.(); await container?.stop(); vi.unstubAllEnvs(); });

async function fixture() {
  const personId = randomUUID();
  await database.pool.query("insert into persons (id,kind,status,timezone) values ($1,'real','active','Europe/Belgrade')", [personId]);
  const repository = new NutritionRepository(database);
  const endpoint = mcpMealServer({
    listMeals: (query) => service.listMeals(query),
    createMeal: (input) => service.createMeal(input),
    correctMeal: (id, input) => service.correctMeal(id, input),
    deleteMeal: (input) => service.deleteMeal(input)
  }, personId, { weights: {
    list: (query) => weights.list(query), create: (input) => weights.create(input),
    correct: (id, input) => weights.correct(id, input)
  } });
  const service = new NutritionService(repository, endpoint.context);
  const weights = new WeightMeasurementService(new WeightMeasurementRepository(database), endpoint.context);
  const original = decimalMenuMeal(randomUUID());
  original.items.push({ ...original.items[0]!, label: "Unchanged synthetic side" });
  const meal = (await endpoint.call("record_meal", original)).structuredContent;
  const correction = { ...original, id: meal.id, dedupeKey: randomUUID(), reason: "Synthetic amount clarification",
    items: original.items.map((item, index) => index === 0 ? { ...item, quantity: 2,
      nutrients: { caloriesKcal: 1270, proteinG: 10.2, fatG: 22, carbsG: 138 } } : item) };
  const count = async () => (await database.pool.query("select count(*)::int as count from meals where person_id=$1", [personId])).rows[0].count;
  return { ...endpoint, service, weights, personId, meal, original, correction, count };
}

describe("Current Meal registration across Coach sessions", () => {
  it("finds the existing order on a later page and corrects its portion in the shared daily projection", async () => {
    const f = await fixture();
    const projection = new DailyProjectionService(
      f.weights,
      { listForLocalDate: async () => [] } as never,
      f.service,
      { listWorkoutSessionsForLocalDate: async () => [] } as never,
      { listObservationsForLocalDate: async () => [], listAssessmentsForLocalDate: async () => [] } as never,
      { listForLocalDate: async () => ({ items: [] }) } as never,
      { listForLocalDate: async () => [] } as never
    );
    const secondCoach = mcpMealServer(f.service, f.personId, { dailyProjection: projection });
    const date = "2026-10-08";
    const query = { localDate: date, timezone: "Europe/Belgrade" };
    const order = {
      ...decimalMenuMeal(randomUUID()), occurredAt: `${date}T12:00:00Z`,
      items: [{ label: "Synthetic ordered lunch", quantity: 1, unit: "serving",
        nutrients: { caloriesKcal: 200, proteinG: 10, fatG: 5, carbsG: 20, fiberG: 4, carbsBasis: "available" } }]
    };
    try {
      expect((await f.call("list_meals", { localDate: date })).structuredContent.items).toEqual([]);
      const saved = await f.call("record_meal", order);
      expect(saved.isError).not.toBe(true);
      const separate = await f.call("record_meal", {
        ...order, occurredAt: `${date}T18:00:00Z`, kind: "dinner", dedupeKey: randomUUID()
      });
      expect(separate.isError).not.toBe(true);
      const firstPage = await secondCoach.call("list_meals", { localDate: date, limit: 1 });
      expect(firstPage.structuredContent.items).toMatchObject([{ id: separate.structuredContent.id }]);
      expect(firstPage.structuredContent.nextCursor).toEqual(expect.any(String));
      const secondPage = await secondCoach.call("list_meals", {
        localDate: date, limit: 1, cursor: firstPage.structuredContent.nextCursor
      });
      expect(secondPage.structuredContent.items).toMatchObject([{ id: saved.structuredContent.id }]);
      expect(secondPage.structuredContent.nextCursor).toBeNull();
      expect(secondPage.content[0].text).toContain("including entries from other chats; reuse a matching Meal without another create");
      await f.service.setFiberTarget({ fiberTargetG: 25 });
      expect((await secondCoach.call("get_daily_projection", query)).structuredContent.snapshot.nutrition)
        .toMatchObject({ fiberTargetG: 25, totals: { mealCount: 2, caloriesKcal: 400,
          proteinG: 20, fatG: 10, carbsG: 40, fiberG: 8 } });
      const corrected = await secondCoach.call("correct_meal", {
        ...order, id: saved.structuredContent.id, dedupeKey: randomUUID(), reason: "Half of the ordered portion left over",
        items: [{ ...order.items[0]!, quantity: 0.5,
          nutrients: { caloriesKcal: 100, proteinG: 5, fatG: 2.5, carbsG: 10, fiberG: 2, carbsBasis: "available" } }]
      });
      expect(corrected.isError).not.toBe(true);
      expect(corrected.structuredContent.supersedesId).toBe(saved.structuredContent.id);
      expect(corrected.content[0].text).toContain("Call get_daily_projection for the saved Meal's localDate");
      expect((await secondCoach.call("get_daily_projection", query)).structuredContent.snapshot.nutrition)
        .toMatchObject({ fiberTargetG: 25, totals: { mealCount: 2, caloriesKcal: 300,
          proteinG: 15, fatG: 7.5, carbsG: 30, fiberG: 6 } });
    } finally { await secondCoach.server.close(); await f.server.close(); }
  });
});

describe("Meal withdrawal through MCP and PostgreSQL", () => {
  it("excludes only the selected Meal from daily and weekly projections and delivers the receipt through the SDK", async () => {
    const f = await fixture();
    const client = new Client({ name: "meal-withdrawal-test", version: "1" });
    const transport = new StreamableHTTPClientTransport(new URL("https://api.example.test/mcp"), {
      fetch: async (_url, init) => {
        const response = await f.server.inject({
          method: (init?.method ?? "GET") as "GET" | "POST" | "DELETE",
          url: "/mcp",
          headers: Object.fromEntries(new Headers(init?.headers)),
          ...(typeof init?.body === "string" ? { payload: init.body } : {})
        });
        return new Response(response.body || null, {
          status: response.statusCode,
          headers: { "content-type": String(response.headers["content-type"] ?? "application/json") }
        });
      }
    });
    try {
      const duplicateInput = decimalMenuMeal(randomUUID());
      const duplicate = (await f.call("record_meal", duplicateInput)).structuredContent;
      const date = "2026-10-07";
      const query = { localDate: "2026-10-08", timezone: "Europe/Belgrade" };
      const projection = new DailyProjectionService(
        f.weights,
        { listForLocalDate: async () => [] } as never,
        f.service,
        { listWorkoutSessionsForLocalDate: async () => [] } as never,
        { listObservationsForLocalDate: async () => [], listAssessmentsForLocalDate: async () => [] } as never,
        { listForLocalDate: async () => ({ items: [] }) } as never,
        { listForLocalDate: async () => [] } as never,
        { isConfigured: () => true, fitness: async () => ({ items: [{
          localDate: date, provider: "garmin_personal", withdrawn: false,
          values: { totalExpenditureKcal: 2000, activeExpenditureKcal: 400, restingExpenditureKcal: 1600 }
        }] }), nutrition: async () => ({ item: null }), bodyComposition: async () => ({ items: [] }) } as never
      );
      expect(await f.service.dailyTotals(date)).toMatchObject({ mealCount: 2, totals: { caloriesKcal: 1905 } });
      expect(await projection.recentEnergyBalance(query)).toMatchObject({
        accumulatedBalanceKcal: -95, balanceDayCount: 1
      });
      const revision = await readEvidenceRevision(database.db, f.personId, date, date);
      await client.connect(transport as Transport);
      const { tools } = await client.listTools();
      expect(tools.find(tool => tool.name === "delete_meal")).toMatchObject({
        annotations: { destructiveHint: true, idempotentHint: true },
        outputSchema: { $id: "DeleteNutritionMealMcpOutput" }
      });
      expect((await f.list()).tools.find((tool: { name: string }) => tool.name === "delete_meal")).toMatchObject({
        securitySchemes: [{ type: "oauth2", scopes: ["meal:write"] }]
      });
      const invalid = await client.callTool({ name: "delete_meal", arguments: { id: duplicate.id } });
      expect(invalid).toMatchObject({ isError: true, structuredContent: { state: "not_saved", reason: "invalid_input" } });
      const command = { id: duplicate.id, reason: "Synthetic duplicate", dedupeKey: randomUUID() };
      const deleted = await client.callTool({ name: "delete_meal", arguments: command });
      expect(deleted).toMatchObject({ structuredContent: {
        outcome: "withdrawn", withdrawal: { mealId: duplicate.id, localDate: date, dedupeKey: command.dedupeKey }
      } });
      const current = await f.call("list_meals", { localDate: date });
      expect(current.structuredContent.items.map((meal: Meal) => meal.id)).toEqual([f.meal.id]);
      expect(await f.service.listMealsForLocalDate(date)).toEqual(current.structuredContent.items);
      expect(await f.service.dailyTotals(date)).toMatchObject({ mealCount: 1, totals: { caloriesKcal: 1270 } });
      expect(await projection.projection({ localDate: date, timezone: query.timezone })).toMatchObject({
        snapshot: { nutrition: { totals: { mealCount: 1, caloriesKcal: 1270 }, meals: [{ id: f.meal.id }] } }
      });
      expect(await projection.recentEnergyBalance(query)).toMatchObject({
        accumulatedBalanceKcal: -730, balanceDayCount: 1
      });
      expect(await readEvidenceRevision(database.db, f.personId, date, date)).not.toEqual(revision);
      expect(await f.service.mealHistory(duplicate.id)).toMatchObject({
        items: [{ id: duplicate.id }], withdrawal: { mealId: duplicate.id, reason: command.reason }
      });
      const replay = await client.callTool({ name: "delete_meal", arguments: command });
      expect(replay).toMatchObject({
        structuredContent: { outcome: "already_withdrawn", withdrawal: (deleted.structuredContent as { withdrawal: unknown }).withdrawal }
      });
      expect(await f.call("delete_meal", { ...command, dedupeKey: randomUUID() })).toMatchObject({
        isError: true, structuredContent: { state: "not_saved", reason: "stale_or_missing_target" }
      });
      expect(await f.call("delete_meal", { ...command, reason: "Different synthetic reason" })).toMatchObject({
        isError: true, structuredContent: { state: "not_saved", reason: "stale_or_missing_target" }
      });
      expect(await client.callTool({ name: "record_meal", arguments: duplicateInput })).toMatchObject({ isError: true });
      expect(await client.callTool({ name: "correct_meal", arguments: { ...f.correction, id: duplicate.id } })).toMatchObject({ isError: true });
      expect(await f.call("delete_meal", { ...command, id: f.meal.id })).toMatchObject({
        isError: true, structuredContent: { state: "not_saved", reason: "stale_or_missing_target" }
      });
      expect(await f.count()).toBe(2);
      const withdrawalCount = await database.pool.query("select count(*)::int as count from meal_withdrawals where person_id=$1", [f.personId]);
      expect(withdrawalCount.rows[0].count).toBe(1);
      expect(await f.service.getDataCoverage(date, date, date)).toMatchObject({ days: [{ localDate: date, usable: true }] });
      await f.call("delete_meal", { id: f.meal.id, reason: "Synthetic remaining Meal", dedupeKey: randomUUID() });
      expect(await f.service.getDataCoverage(date, date, date)).toMatchObject({ firstDataDate: null, lastDataDate: null, days: [] });
      expect(await projection.recentEnergyBalance(query)).toMatchObject({
        accumulatedBalanceKcal: null, balanceDayCount: 0
      });
    } finally { await client.close(); await f.server.close(); }
  });

  it("withdraws a corrected lineage exactly once even after a lost acknowledgement", async () => {
    const f = await fixture();
    try {
      const corrected = (await f.call("correct_meal", f.correction)).structuredContent;
      const command = { id: corrected.id, reason: "Synthetic withdrawal", dedupeKey: randomUUID() };
      expect(await f.call("delete_meal", { ...command, id: f.meal.id })).toMatchObject({ isError: true });
      const other = await fixture();
      try {
        expect(await other.call("delete_meal", command)).toMatchObject({ isError: true });
      } finally { await other.server.close(); }
      const real = f.service.deleteMeal.bind(f.service);
      vi.spyOn(f.service, "deleteMeal").mockImplementationOnce(async input => {
        await real(input);
        throw new Error("Synthetic withdrawal acknowledgement loss");
      });
      expect(await f.call("delete_meal", command)).toMatchObject({
        isError: true, structuredContent: { state: "unknown", reason: "retryable_failure" }
      });
      expect(await f.call("delete_meal", command)).toMatchObject({
        structuredContent: { outcome: "already_withdrawn", withdrawal: { mealId: corrected.id } }
      });
      expect(await f.call("list_meals", { localDate: "2026-10-07" })).toMatchObject({ structuredContent: { items: [] } });
      expect(await f.call("record_meal", f.original)).toMatchObject({ isError: true });
      expect(await f.call("correct_meal", f.correction)).toMatchObject({ isError: true });
      expect(await f.service.mealHistory(f.meal.id)).toMatchObject({
        items: [{ id: f.meal.id }, { id: corrected.id }], withdrawal: { mealId: corrected.id }
      });
      expect(await f.count()).toBe(2);
    } finally { await f.server.close(); }
  });

  it("serializes concurrent deletion and correction of the exact current Meal", async () => {
    const f = await fixture();
    try {
      const [deleted, corrected] = await Promise.all([
        f.call("delete_meal", { id: f.meal.id, reason: "Synthetic withdrawal", dedupeKey: randomUUID() }),
        f.call("correct_meal", f.correction)
      ]);
      expect(Number(deleted.isError !== true) + Number(corrected.isError !== true)).toBe(1);
      const current = await f.call("list_meals", { localDate: "2026-10-07" });
      expect(current.structuredContent.items).toHaveLength(deleted.isError ? 1 : 0);
      if (deleted.isError) expect(current.structuredContent.items[0].id).toBe(corrected.structuredContent.id);
    } finally { await f.server.close(); }
  });
});

describe("Meal and Weight unknown outcomes through MCP and PostgreSQL", () => {
  it.each([false, true])("verifies Meal creation before exact retry; committed=%s", async (committed) => {
    const f = await fixture();
    try {
      const input = decimalMenuMeal(randomUUID());
      const real = f.service.createMeal.bind(f.service);
      vi.spyOn(f.service, "createMeal").mockImplementationOnce(async (command) => {
        if (committed) await real(command);
        throw new Error("Synthetic Meal acknowledgement failure");
      });
      const uncertain = await f.call("record_meal", input);
      expect(uncertain).toMatchObject({ isError: true, structuredContent: { state: "unknown" } });
      expect(uncertain.content[0].text).toContain("list_meals");
      const current = await f.call("list_meals", { localDate: "2026-10-07" });
      expect(JSON.parse(current.content[1].text)).toEqual(current.structuredContent);
      expect(current.structuredContent.items.filter((meal: Meal) => meal.dedupeKey === input.dedupeKey)).toHaveLength(committed ? 1 : 0);
      if (!committed) {
        const saved = await f.call("record_meal", input);
        expect(saved.isError).not.toBe(true);
        expect(JSON.parse(saved.content[1].text)).toEqual(saved.structuredContent);
      }
      expect(await f.count()).toBe(2);
      const replay = await f.call("record_meal", input);
      expect(replay.isError).not.toBe(true);
      expect(await f.count()).toBe(2);
    } finally { await f.server.close(); }
  });

  it.each([false, true])("verifies Weight creation before exact retry; committed=%s", async (committed) => {
    const f = await fixture();
    try {
      const input = { measuredAt: "2026-11-15T07:00:00.000Z", timezone: "Europe/Belgrade", weightKg: 76.4,
        sourceReference: { channel: "manual", externalSystem: null, externalRecordId: null, occurredAt: null }, dedupeKey: randomUUID() };
      const real = f.weights.create.bind(f.weights);
      vi.spyOn(f.weights, "create").mockImplementationOnce(async (command) => {
        if (committed) await real(command);
        throw new Error("Synthetic Weight acknowledgement failure");
      });
      expect(await f.call("record_weight_measurement", input)).toMatchObject({ isError: true, structuredContent: { state: "unknown" } });
      const current = await f.call("list_weight_measurements", {});
      expect(JSON.parse(current.content[1].text)).toEqual(current.structuredContent);
      expect(current.structuredContent.items).toHaveLength(committed ? 1 : 0);
      if (!committed) expect((await f.call("record_weight_measurement", input)).isError).not.toBe(true);
      const replay = await f.call("record_weight_measurement", input);
      expect(replay.isError).not.toBe(true);
      expect(JSON.parse(replay.content[1].text)).toEqual(replay.structuredContent);
      expect((await f.call("list_weight_measurements", {})).structuredContent.items).toHaveLength(1);
    } finally { await f.server.close(); }
  });

  it("verifies committed replacement after acknowledgement loss and keeps exact replay idempotent", async () => {
    const f = await fixture();
    try {
      const real = f.service.correctMeal.bind(f.service);
      vi.spyOn(f.service, "correctMeal").mockImplementationOnce(async (id, input) => {
        await real(id, input);
        throw new Error("Synthetic acknowledgement loss after commit");
      });
      const lost = await f.call("correct_meal", f.correction);
      expect(lost).toMatchObject({ isError: true, structuredContent: { state: "unknown", recovery: "read_current_meal_verify_before_retry" } });
      expect(lost.content[0].text).toContain("before retrying");
      const read = await f.call("list_meals", { localDate: "2026-10-07" });
      const current = read.structuredContent.items[0];
      expect(current.supersedesId).toBe(f.meal.id);
      expect(current.items[0].quantity).toBe(2);
      expect(current.items[1]).toEqual(f.meal.items[1]);
      expect(read.content[0].text).toContain("without another correction");
      expect(await f.count()).toBe(2);
      const replay = await f.call("correct_meal", f.correction);
      expect(replay.isError).not.toBe(true);
      expect(replay.structuredContent.id).toBe(current.id);
      expect(await f.count()).toBe(2);
      expect(replay.content[0].text).toContain("sufficient typed verification");
      const jsonOnly = JSON.parse(replay.content[1].text);
      expect(jsonOnly).toEqual(replay.structuredContent);
      expect(jsonOnly.id).toBe(current.id);
      expect(jsonOnly.items[1]).toEqual(f.meal.items[1]);
      const tools = await f.list();
      const schema = tools.tools.find((tool: { name: string }) => tool.name === "correct_meal").outputSchema;
      expect(schema.required).toEqual(expect.arrayContaining(["id", "items", "totals"]));
      expect(lost.content).toHaveLength(2);
      expect(JSON.parse(lost.content[1].text)).toEqual(lost.structuredContent);
      expect(lost.content[0].text).not.toContain('"supersedesId"');
    } finally { await f.server.close(); }
  });

  it("rejects an empty success payload instead of claiming that a correction was saved", async () => {
    const f = await fixture();
    try {
      vi.spyOn(f.service, "correctMeal").mockResolvedValueOnce({ created: true, meal: {} as Meal });
      const result = await f.call("correct_meal", f.correction);
      expect(result).toMatchObject({ isError: true, structuredContent: { state: "unknown" } });
      expect(result.content).toHaveLength(2);
      expect(JSON.parse(result.content[1].text)).toEqual(result.structuredContent);
      expect(result.content[0].text).not.toContain("The Meal correction has been committed");
      expect(await f.count()).toBe(1);
    } finally { await f.server.close(); }
  });

  it("keeps unknown when verification fails, retries unchanged target, and preserves concurrent changes", async () => {
    const f = await fixture();
    try {
      vi.spyOn(f.service, "correctMeal").mockRejectedValueOnce(new Error("Synthetic failure before commit"));
      expect((await f.call("correct_meal", f.correction)).structuredContent.state).toBe("unknown");
      vi.spyOn(f.service, "listMeals").mockRejectedValueOnce(new Error("Synthetic verification read failure"));
      expect((await f.call("list_meals", { localDate: "2026-10-07" })).isError).toBe(true);
      expect(await f.count()).toBe(1);
      expect((await f.call("list_meals", { localDate: "2026-10-07" })).structuredContent.items[0].id).toBe(f.meal.id);
      const saved = await f.call("correct_meal", f.correction);
      expect(saved.isError).not.toBe(true);
      expect(await f.count()).toBe(2);
      const concurrent = { ...f.correction, id: saved.structuredContent.id, dedupeKey: randomUUID(), description: "Concurrent description" };
      const newer = await f.call("correct_meal", concurrent);
      expect(newer.isError).not.toBe(true);
      const stale = await f.call("correct_meal", { ...f.correction, dedupeKey: randomUUID() });
      expect(stale).toMatchObject({ isError: true, structuredContent: { state: "not_saved", reason: "stale_or_missing_target" } });
      const read = await f.call("list_meals", { localDate: "2026-10-07" });
      expect(read.structuredContent.items[0].description).toBe("Concurrent description");
      expect(read.structuredContent.items[0].items[1]).toEqual(f.meal.items[1]);
      expect(await f.count()).toBe(3);
      const other = await fixture();
      try {
        expect((await other.call("correct_meal", { ...f.correction, id: newer.structuredContent.id, dedupeKey: randomUUID() })).isError).toBe(true);
        expect(await f.count()).toBe(3);
      } finally { await other.server.close(); }
    } finally { await f.server.close(); }
  });
});
