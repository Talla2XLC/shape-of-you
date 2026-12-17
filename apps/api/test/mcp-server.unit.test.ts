import Fastify from "fastify";
import { Ajv } from "ajv";
import addFormats from "ajv-formats";
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT
} from "jose";
import { afterAll, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { ListToolsResultSchema, ToolSchema } from "@modelcontextprotocol/sdk/types.js";
import type {
  CreateRecoveryObservation,
  DailyAssessmentResult,
  DailyRecommendationCompletionAssessment,
  ListRecoveryObservationsQuery,
  RecoveryObservation,
  WorkoutSession
} from "@shape-of-you/contracts";

import { RequestPersonContext } from "../src/application/person-context.js";
import type { DailyAssessmentCoachContext } from "../src/coaching/daily-assessment.service.js";
import {
  ConflictError,
  DomainValidationError,
  NotFoundError
} from "../src/domain/errors.js";
import {
  MCP_BODY_MEASUREMENT_WRITE_SCOPE,
  MCP_DAILY_CONTEXT_NOTE_WRITE_SCOPE,
  MCP_DAILY_RECOMMENDATION_FEEDBACK_WRITE_SCOPE,
  MCP_MEAL_WRITE_SCOPE,
  MCP_PERSON_TIMEZONE_WRITE_SCOPE,
  MCP_READ_SCOPE,
  MCP_RECOVERY_WRITE_SCOPE,
  MCP_WEIGHT_WRITE_SCOPE,
  MCP_WORKOUT_WRITE_SCOPE,
  McpAuthorizer,
  McpAuthorizationError,
  type McpAuthorizationBoundary
} from "../src/mcp/oauth.js";
import {
  MCP_COACH_FINAL_RESPONSE_REQUIREMENT,
  MCP_COACH_REPLY_POLICY,
  MCP_OPERATIONAL_INSTRUCTIONS,
  MCP_ROUTINE_COACH_RESPONSE_EXAMPLES,
  registerMcpRoutes
} from "../src/mcp/server.js";

function completeSyntheticMeal(snapshot: {
  id: string; description?: string; supersedesId?: string; items: Array<Record<string, unknown>>;
}) {
  const occurredAt = "2026-09-02T07:00:00.000Z";
  const totals = { caloriesKcal: 0, proteinG: 0, fatG: 0, carbsG: 0 };
  for (const item of snapshot.items) {
    for (const key of Object.keys(totals) as Array<keyof typeof totals>) {
      totals[key] += (item.nutrients as Record<string, number>)[key]!;
    }
  }
  return { personId: "00000000-0000-4000-8000-000000000001", occurredAt,
    temporalPrecision: "instant", localDate: "2026-09-02", timezone: "Europe/Moscow", kind: "breakfast",
    description: null, note: null, photoMediaId: null, totals, nutritionCompleteness: "complete",
    sourceReference: { id: "00000000-0000-4000-8000-000000000999", channel: "manual",
      externalSystem: null, externalRecordId: null, occurredAt, ingestedAt: occurredAt },
    dedupeKey: "synthetic-correction", confidence: null, supersedesId: null,
    correctionReason: null, createdAt: occurredAt, ...snapshot,
    items: snapshot.items.map((item, i) => ({ position: i + 1, foodVersionId: null,
      amountDescription: null, estimateMethod: null, amountConfidence: null, ...item })) };
}

function completeSyntheticFact(kind: "weight" | "body" | "workout" | "note" | "recovery", snapshot: Record<string, unknown> = {}) {
  const instant = "2026-09-02T07:00:00.000Z";
  const base = { id: "00000000-0000-4000-8000-000000000201",
    personId: "00000000-0000-4000-8000-000000000001", localDate: "2026-09-02", timezone: "Europe/Moscow",
    sourceReference: { id: "00000000-0000-4000-8000-000000000999", channel: "manual",
      externalSystem: null, externalRecordId: null, occurredAt: instant, ingestedAt: instant },
    dedupeKey: "synthetic-fact", supersedesId: null, correctionReason: null, createdAt: instant };
  const fields = {
    weight: { measuredAt: instant, temporalPrecision: "instant", weightKg: 77.1, confidence: null },
    body: { measuredAt: instant, temporalPrecision: "instant", values: [{ metric: "waist", value: 82, unit: "cm" }],
      confidence: null, photoMediaId: null, note: null },
    workout: { occurredAt: instant, temporalPrecision: "instant", programVersionId: null, programWorkoutPosition: null,
      externalActivityId: null, venueLabel: null, workoutName: "Synthetic workout", feeling: null, note: null,
      exercises: [], confidence: null, completionState: "completed" },
    note: { text: "Synthetic context", contextKind: "general", baselineEligibility: "include", confidence: null },
    recovery: { kind: "metric", observedFrom: null, observedUntil: null, temporalPrecision: "local_date",
      quality: "reliable", connectionId: null, consentId: null,
      detail: { type: "metric", metric: "hrv_rmssd", value: 48, unit: "ms" } }
  };
  return { ...base, ...fields[kind], ...snapshot };
}

function completeSyntheticProgram(snapshot: Record<string, unknown>) {
  const version = { id: "00000000-0000-4000-8000-000000000403", version: 1,
    name: "Synthetic program", note: null, cadence: null, workouts: [], createdAt: "2026-09-02T07:00:00.000Z" };
  return { id: "00000000-0000-4000-8000-000000000401", personId: "00000000-0000-4000-8000-000000000001",
    lockVersion: 1, activeVersionId: version.id, activeVersion: version, currentVersion: version,
    createdAt: version.createdAt, ...snapshot };
}

const legacyMealToolCompatibilityContracts = {
  record_meal: {
    required: ["occurredAt", "timezone", "kind", "items", "dedupeKey"],
    properties: [
      "occurredAt", "timezone", "kind", "description", "note", "photoMediaId",
      "items", "sourceReference", "dedupeKey", "confidence"
    ]
  },
  correct_meal: {
    required: ["id", "occurredAt", "timezone", "kind", "items", "dedupeKey", "reason"],
    properties: [
      "id", "occurredAt", "timezone", "kind", "description", "note", "photoMediaId",
      "items", "sourceReference", "dedupeKey", "confidence", "reason"
    ]
  }
} as const;

const confirmedAbsentRecoveryMetrics = [
  "sleep",
  "sleep_score",
  "resting_heart_rate",
  "night_heart_rate",
  "hrv_rmssd",
  "oxygen_saturation",
  "respiration_rate",
  "body_battery",
  "body_battery_min",
  "body_battery_max",
  "steps"
].map((metric) => ({ metric, state: "confirmed_absent", periodState: null, asOf: null }));

const safeCurrentRecoveryObservation = {
  kind: "metric",
  sourceChannel: "account",
  observedFrom: null,
  observedUntil: null,
  temporalPrecision: "local_date",
  localDate: "2026-09-18",
  timezone: "Europe/Belgrade",
  quality: "reliable",
  detail: { type: "metric", metric: "steps", value: 2_834, unit: "count" }
} as const;

const forbiddenCurrentRecoveryIdentityKeys = [
  "id",
  "personId",
  "connectionId",
  "consentId",
  "dedupeKey",
  "sourceReference",
  "supersedesId",
  "correctionReason",
  "createdAt"
] as const;

function expectNoCurrentRecoveryIdentity(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) expectNoCurrentRecoveryIdentity(item);
    return;
  }
  if (value === null || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    expect(forbiddenCurrentRecoveryIdentityKeys).not.toContain(key);
    expectNoCurrentRecoveryIdentity(child);
  }
}

const legacyMealItemCompatibilityContract = {
  required: ["label"],
  properties: [
    "foodVersionId",
    "label",
    "amountKind",
    "quantity",
    "unit",
    "amountDescription",
    "estimateMethod",
    "amountConfidence",
    "nutrients"
  ],
  enums: {
    kind: ["breakfast", "lunch", "dinner", "snack", "other"],
    amountKind: ["unknown", "described", "quantified", "estimated"],
    unit: ["g", "ml", "serving", "piece"]
  },
  nutrientProperties: ["caloriesKcal", "proteinG", "fatG", "carbsG"]
} as const;

interface CompatibilitySchema {
  required?: string[];
  properties?: Record<string, CompatibilitySchema>;
  enum?: string[];
  anyOf?: CompatibilitySchema[];
  items?: CompatibilitySchema;
}

function expectLegacyMealToolCompatibility(
  toolName: keyof typeof legacyMealToolCompatibilityContracts,
  schema: CompatibilitySchema
): void {
  const toolContract = legacyMealToolCompatibilityContracts[toolName];
  for (const requiredProperty of schema.required ?? []) {
    expect(toolContract.required).toContain(requiredProperty);
  }
  for (const property of toolContract.properties) {
    expect(schema.properties).toHaveProperty(property);
  }
  expect(schema.properties?.kind?.enum).toEqual(expect.arrayContaining(
    [...legacyMealItemCompatibilityContract.enums.kind]
  ));

  const itemSchema = schema.properties?.items?.items;
  expect(itemSchema).toBeDefined();
  for (const requiredProperty of itemSchema?.required ?? []) {
    expect(legacyMealItemCompatibilityContract.required).toContain(requiredProperty);
  }
  for (const property of legacyMealItemCompatibilityContract.properties) {
    expect(itemSchema?.properties).toHaveProperty(property);
  }
  expect(itemSchema?.properties?.amountKind?.enum).toEqual(expect.arrayContaining(
    [...legacyMealItemCompatibilityContract.enums.amountKind]
  ));
  const unitEnum = itemSchema?.properties?.unit?.anyOf
    ?.find((candidate) => candidate.enum)?.enum;
  expect(unitEnum).toEqual(expect.arrayContaining(
    [...legacyMealItemCompatibilityContract.enums.unit]
  ));
  const nutrientSchema = itemSchema?.properties?.nutrients;
  expect(nutrientSchema?.required).toBeUndefined();
  for (const property of legacyMealItemCompatibilityContract.nutrientProperties) {
    expect(nutrientSchema?.properties).toHaveProperty(property);
  }
}

const fastify = Fastify();
const unreachable = async (): Promise<never> => {
  throw new Error("Domain service must not be called without authorization");
};
const denied: McpAuthorizationBoundary = {
  authorize: async () => {
    throw new McpAuthorizationError(
      "A bearer access token is required",
      "invalid_token"
    );
  }
};
const unavailableServices = {
  weights: { list: unreachable, create: unreachable, correct: unreachable },
  bodyMeasurements: { list: unreachable, create: unreachable, correct: unreachable },
  nutrition: { listMeals: unreachable, createMeal: unreachable, correctMeal: unreachable },
  training: {
    getExternalActivityDetails: unreachable,
    listWorkoutSessions: unreachable,
    createWorkoutSession: unreachable,
    correctWorkoutSession: unreachable,
    findActiveProgram: unreachable,
    completeProgram: unreachable,
  listPrograms: unreachable,
  findProgramVersion: unreachable,
  saveConfirmedProgram: unreachable,
    materializeProgramCadence: unreachable,
    classifyExternalActivity: unreachable,
    setTrustedExternalActivityTitle: unreachable,
    setActivityRecordingMode: unreachable,
    confirmWorkoutActivityLink: unreachable,
    getTrainingContext: unreachable
  },
  recovery: {
    listObservations: unreachable,
    createObservation: unreachable,
    correctObservation: unreachable
  },
  currentRecoveryContext: { read: unreachable },
  dailyContextNotes: { list: unreachable, create: unreachable, correct: unreachable },
  dailyProjection: { projection: unreachable },
  personalInsights: { read: unreachable }
};

registerMcpRoutes({
  fastify,
  issuer: "https://identity.example.test",
  resource: "https://api.example.test/api/mcp",
  authorizer: denied,
  personContext: new RequestPersonContext(),
  services: unavailableServices
});

afterAll(async () => {
  await fastify.close();
});

function expectCurrentMealRegistrationPolicy(instructions: string) {
  for (const rule of [
    "A concrete portion ordered for the current meal, delivered, served at the table, or about to be eaten immediately authorizes registration",
    "‘заказал’, ‘на ужин съем’, ‘сейчас съем’, ‘приехало’ with a specific dish are sufficient",
    "‘получил доставку’ and ‘сел за стол’ with a concrete dish for the current meal",
    "never wait for or request confirmation that it was eaten",
    "Do not record hypothetical dishes, menu discussion, or plans for future meals",
    "‘что заказать?’ or ‘завтра съем пасту’",
    "Before creating a Meal, call list_meals for the corresponding Person-local date with localDate and follow cursor pagination until the complete date has been checked",
    "including entries from other chats; reuse a matching Meal without another create",
    "Equal food or calories alone do not prove the same meal",
    "If the date check fails, do not create a potentially duplicate Meal",
    "For a new current meal, immediately call record_meal with a stable key",
    "For later leftovers, an addition, or a changed order affecting that same meal, read the current matching Meal and apply correct_meal with the complete replacement, preserving unchanged items",
    "Never create a second Meal for such a clarification",
    "call get_daily_projection for the saved Meal's localDate and the Person's applicable timezone",
    "daily calories, protein, fat, carbohydrates and fiber from snapshot.nutrition.totals",
    "progress or remaining amounts against known targets, and coverage or unknowns honestly",
    "Never repeat a verified write to recover totals"
  ]) expect(instructions, rule).toContain(rule);
  expect(instructions).not.toContain("without a pre-read");
  expect(instructions).not.toContain("use a later date-scoped read only when the user also requested");
}

describe("MCP HTTP adapter", () => {
  it("publishes durable PostgreSQL authority and fail-closed instructions", async () => {
    const response = await fastify.inject({
      method: "POST",
      url: "/mcp",
      headers: { accept: "application/json, text/event-stream" },
      payload: {
        jsonrpc: "2.0",
        id: 0,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "authority-policy-test", version: "1.0.0" }
        }
      }
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().result.instructions).toBe(MCP_OPERATIONAL_INSTRUCTIONS);
    expectCurrentMealRegistrationPolicy(response.json().result.instructions);
    for (const instruction of [
      "PostgreSQL is fact authority and a knowledge store",
      "Coach owns interpretation, recommendations and consented program changes",
      "there is no mandatory tool sequence or full-context prerequisite for advice",
      "A failed read does not block advice from other available evidence and direct reports",
      "authorization and ownership failures must never be bypassed",
      "Google Sheets is a frozen non-authoritative legacy source",
      "no training-count, mandatory RIR, Recovery-score, fixed-increment, percentage",
      "Preserve qualitative effort in notes without inventing numeric RIR",
      "Preserve restaurant-supplied nutrition as the baseline",
      "read the report's local date using the same fromDate and toDate",
      "never present a previous day's measurement as today's",
      "An uncertain write outcome must be checked before retry",
      "a direct instruction or consent already given is sufficient"
    ]) expect(MCP_OPERATIONAL_INSTRUCTIONS).toContain(instruction);
    expect(MCP_OPERATIONAL_INSTRUCTIONS).toContain(MCP_COACH_REPLY_POLICY);
    expect(MCP_OPERATIONAL_INSTRUCTIONS).toContain(MCP_COACH_FINAL_RESPONSE_REQUIREMENT);
    expect(MCP_OPERATIONAL_INSTRUCTIONS).not.toContain("MUST call get_daily_decision_context first");
    const forbiddenRoutineReplyTerms = [
      "amountKind",
      "list_meals",
      "null",
      "partial",
      "read-back",
      "typed"
    ];
    for (const example of MCP_ROUTINE_COACH_RESPONSE_EXAMPLES) {
      const sentenceCount = example.split(/[.!?]+/u).filter(Boolean).length;
      expect(sentenceCount).toBeGreaterThanOrEqual(1);
      expect(sentenceCount).toBeLessThanOrEqual(2);
      for (const forbidden of forbiddenRoutineReplyTerms) {
        expect(example.toLowerCase()).not.toContain(forbidden.toLowerCase());
      }
      expect(MCP_OPERATIONAL_INSTRUCTIONS).toContain(example);
    }
    expect(MCP_ROUTINE_COACH_RESPONSE_EXAMPLES).toContain(
      "Записал заказанный обед: чечевичный суп и говядину. За день пока примерно 1380 ккал, белки 82 г, жиры 48 г, углеводы 155 г, клетчатка 17 из 25 г."
    );
    expect(MCP_ROUTINE_COACH_RESPONSE_EXAMPLES).toContain(
      "По фото оценил ужин примерно в 670 ккал: около 44 г белка, 29 г жиров и 59 г углеводов. За день примерно 2080 ккал, белки 125 г, жиры 72 г, углеводы 230 г, клетчатка 24 из 25 г."
    );
    expect(MCP_OPERATIONAL_INSTRUCTIONS).not.toContain(
      "Confirm writes"
    );
  });

  it("discovers the universal consented save without legacy progression gates", async () => {
    const response = await fastify.inject({
      method: "POST", url: "/mcp",
      headers: { accept: "application/json, text/event-stream" },
      payload: { jsonrpc: "2.0", id: 137, method: "tools/list", params: {} }
    });
    expect(response.statusCode).toBe(200);
    const { tools } = ListToolsResultSchema.parse(response.json().result);
    for (const name of ["get_training_progression", "get_working_weight_proposals", "apply_confirmed_working_weight"])
      expect(tools.find((tool) => tool.name === name)).toBeUndefined();
    const { description = "", inputSchema } = tools.find((tool) => tool.name === "save_confirmed_training_program")!;
    expect(description).toContain("without another confirmation or pain checklist");
    expect(description).toContain("No training history, RIR, Recovery readiness, fixed increment, percentage or next-workout eligibility is required");
    expect(description).toContain("preserve untouched workouts, prescriptions and cadence");
    expect(description).toContain("expectedActiveProgramId/expectedLockVersion");

    const examples = (description.match(/\{"newProgramId":[^{}]+\}/gu) ?? []).map((json) => JSON.parse(json));
    expect(examples).toEqual([
      {
        newProgramId: expect.any(String),
        expectedActiveProgramId: expect.any(String),
        expectedActiveVersionId: expect.any(String),
        expectedLockVersion: expect.any(Number)
      },
      {
        newProgramId: expect.any(String),
        expectedActiveProgramId: null,
        expectedActiveVersionId: null,
        expectedLockVersion: null
      }
    ]);

    const ajv = new Ajv({ strict: false });
    const installFormats = addFormats as unknown as (instance: Ajv) => Ajv;
    installFormats(ajv);
    const validate = ajv.compile(inputSchema);
    for (const example of examples) {
      expect(validate({
        ...example,
        name: "Synthetic program",
        note: null,
        workouts: [{
          name: "A", prescriptions: [{
            exerciseVersionId: "00000000-0000-4000-8000-000000000105",
            loadBasis: "body_weight", targetWeightKg: null, targetSets: 3,
            targetRepsMin: 8, targetRepsMax: 10, targetRir: null,
            progressionIncrementKg: null, note: null
          }]
        }]
      }), JSON.stringify(validate.errors)).toBe(true);
    }
  });

  it("delivers program input diagnostics to an MCP client after tool discovery", async () => {
    const client = new Client({ name: "program-save-regression", version: "1" });
    const transport = new StreamableHTTPClientTransport(new URL("https://api.example.test/mcp"), {
      fetch: async (_url, init) => {
        const response = await fastify.inject({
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
      await client.connect(transport as Transport);
      await client.listTools();
      const result = await client.callTool({ name: "save_confirmed_training_program", arguments: {} });
      expect(result).toMatchObject({
        isError: true,
        structuredContent: {
          reason: "invalid_snapshot",
          issues: expect.arrayContaining([{ path: "/workouts", code: "missing_required_field" }])
        }
      });
    } finally {
      await client.close();
    }
  });

  it("publishes OAuth protected-resource metadata", async () => {
    const response = await fastify.inject({
      method: "GET",
      url: "/.well-known/oauth-protected-resource"
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      resource: "https://api.example.test/api/mcp",
      authorization_servers: ["https://identity.example.test"]
    });
  });

  it("delivers the unchanged personal-insights API result through the authorized Coach tool", async () => {
    const server = Fastify();
    const result = {
      localDate: "2026-09-29", completedThrough: "2026-09-28", timezone: "UTC",
      policyVersion: "personal-insights-v1" as const, insights: [],
      suppressed: [
        { kind: "weight_direction" as const, reason: "insufficient_data" as const },
        { kind: "training_rhythm" as const, reason: "ambiguous_evidence" as const },
        { kind: "post_training_sleep_association" as const, reason: "insufficient_data" as const }
      ]
    };
    const read = vi.fn().mockResolvedValue(result);
    registerMcpRoutes({
      fastify: server, issuer: "https://identity.example.test", resource: "https://api.example.test/api/mcp",
      authorizer: { authorize: async () => ({ personId: "00000000-0000-4000-8000-000000000001", roles: ["owner"] }) },
      personContext: new RequestPersonContext(),
      services: { ...unavailableServices, personalInsights: { read } }
    });
    try {
      const response = await server.inject({ method: "POST", url: "/mcp", headers: {
        accept: "application/json, text/event-stream", authorization: "Bearer test"
      }, payload: { jsonrpc: "2.0", id: 144, method: "tools/call", params: {
        name: "get_personal_insights", arguments: { localDate: "2026-09-29", timezone: "UTC" }
      } } });
      expect(response.statusCode).toBe(200);
      expect(response.json().result.structuredContent).toEqual(result);
      expect(read).toHaveBeenCalledWith({ localDate: "2026-09-29", timezone: "UTC" });
    } finally { await server.close(); }
  });

  it("publishes and dispatches owner-authorized imported body composition with a valid SDK schema", async () => {
    const server = Fastify();
    const result = { items: [{ id: "00000000-0000-4000-8000-000000000201", personId: "00000000-0000-4000-8000-000000000001", provider: "garmin_personal", connectionId: "00000000-0000-4000-8000-000000000202", consentId: "00000000-0000-4000-8000-000000000203", sourceIdentity: "synthetic-sample", localDate: "2026-11-21", timezone: "UTC", version: 1, supersedesId: null, withdrawn: false, createdAt: "2026-11-21T10:00:00Z", measuredAt: null, temporalPrecision: "local_date", weightMeasurementId: null, values: { bodyFatPercent: 18, bodyWaterPercent: null, muscleMassKg: null, boneMassKg: null, bmi: 23 } }] };
    const read = vi.fn().mockResolvedValue(result);
    registerMcpRoutes({ fastify: server, issuer: "https://identity.example.test", resource: "https://api.example.test/api/mcp",
      authorizer: { authorize: async () => ({ personId: result.items[0]!.personId, roles: ["owner"] }) }, personContext: new RequestPersonContext(),
      services: { ...unavailableServices, connectedProviderData: { bodyComposition: read } } });
    try {
      const headers = { accept: "application/json, text/event-stream", authorization: "Bearer test" };
      const listed = (await server.inject({ method: "POST", url: "/mcp", headers, payload: { jsonrpc: "2.0", id: 145, method: "tools/list", params: {} } })).json();
      expect(() => ListToolsResultSchema.parse(listed.result)).not.toThrow();
      const tool = listed.result.tools.find((item: { name: string }) => item.name === "list_body_composition_observations");
      expect(tool.annotations).toMatchObject({ readOnlyHint: true });
      const response = await server.inject({ method: "POST", url: "/mcp", headers, payload: { jsonrpc: "2.0", id: 146, method: "tools/call", params: { name: tool.name, arguments: { fromDate: "2026-11-21", limit: 10 } } } });
      expect(response.json().result.structuredContent).toEqual(result);
      expect(read).toHaveBeenCalledWith({ fromDate: "2026-11-21", limit: 10 });
    } finally { await server.close(); }
  });

  it("advertises the scoped tools without exposing domain data", async () => {
    const response = await fastify.inject({
      method: "POST",
      url: "/mcp",
      headers: { accept: "application/json, text/event-stream" },
      payload: {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: {}
      }
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.result.tools).toHaveLength(42);
    expect(() => ListToolsResultSchema.parse(body.result)).not.toThrow();
    expect(body.result.tools).toSatisfy((tools: Array<{ description?: string }>) =>
      tools.every((tool) =>
        tool.description?.startsWith(
          "PostgreSQL authority; no Google Sheets fallback. Never bypass authorization"
        )
      )
    );
    expect(body.result.tools[0]._meta.securitySchemes).toEqual([
      { type: "oauth2", scopes: [MCP_READ_SCOPE] }
    ]);
    expect(body.result.tools[0].securitySchemes).toEqual([
      { type: "oauth2", scopes: [MCP_READ_SCOPE] }
    ]);
    expect(Object.fromEntries(body.result.tools.map((tool: {
      name: string;
      securitySchemes: Array<{ scopes: string[] }>;
    }) => [tool.name, tool.securitySchemes[0]?.scopes[0]]))).toEqual({
      list_weight_measurements: MCP_READ_SCOPE,
      record_weight_measurement: MCP_WEIGHT_WRITE_SCOPE,
      correct_weight_measurement: MCP_WEIGHT_WRITE_SCOPE,
      list_body_measurements: MCP_READ_SCOPE,
      record_body_measurements: MCP_BODY_MEASUREMENT_WRITE_SCOPE,
      correct_body_measurements: MCP_BODY_MEASUREMENT_WRITE_SCOPE,
      list_meals: MCP_READ_SCOPE,
      record_meal: MCP_MEAL_WRITE_SCOPE,
      correct_meal: MCP_MEAL_WRITE_SCOPE,
      get_active_training_program: MCP_READ_SCOPE,
      get_training_context: MCP_READ_SCOPE,
      get_external_activity_details: MCP_READ_SCOPE,
      complete_training_program: MCP_WORKOUT_WRITE_SCOPE,
      list_training_programs: MCP_READ_SCOPE,
      get_training_program_version: MCP_READ_SCOPE,
      save_confirmed_training_program: MCP_WORKOUT_WRITE_SCOPE,
      materialize_training_program_cadence: MCP_WORKOUT_WRITE_SCOPE,
      classify_external_activity: MCP_WORKOUT_WRITE_SCOPE,
      set_trusted_external_activity_title: MCP_WORKOUT_WRITE_SCOPE,
      set_activity_recording_mode: MCP_WORKOUT_WRITE_SCOPE,
      confirm_workout_activity_link: MCP_WORKOUT_WRITE_SCOPE,
      get_training_context_v2: MCP_READ_SCOPE,
      list_workout_sessions_v2: MCP_READ_SCOPE,
      record_workout_session_v2: MCP_WORKOUT_WRITE_SCOPE,
      correct_workout_session_v2: MCP_WORKOUT_WRITE_SCOPE,
      list_workout_sessions: MCP_READ_SCOPE,
      record_workout_session: MCP_WORKOUT_WRITE_SCOPE,
      correct_workout_session: MCP_WORKOUT_WRITE_SCOPE,
      list_recovery_observations: MCP_READ_SCOPE,
      get_current_recovery_context: MCP_READ_SCOPE,
      record_recovery_observation: MCP_RECOVERY_WRITE_SCOPE,
      correct_recovery_observation: MCP_RECOVERY_WRITE_SCOPE,
      list_daily_context_notes: MCP_READ_SCOPE,
      record_daily_context_note: MCP_DAILY_CONTEXT_NOTE_WRITE_SCOPE,
      correct_daily_context_note: MCP_DAILY_CONTEXT_NOTE_WRITE_SCOPE,
      set_current_timezone: MCP_PERSON_TIMEZONE_WRITE_SCOPE,
      get_daily_decision_context: MCP_READ_SCOPE,
      get_daily_assessment: MCP_READ_SCOPE,
      get_daily_recommendation_completion: MCP_READ_SCOPE,
      record_daily_recommendation_feedback: MCP_DAILY_RECOMMENDATION_FEEDBACK_WRITE_SCOPE,
      get_daily_projection: MCP_READ_SCOPE,
      get_personal_insights: MCP_READ_SCOPE
    });
    expect(body.result.tools.find((tool: { name: string }) =>
      tool.name === "record_daily_context_note"
    )?.description).toContain("canonical result verifies this note");
    const detailsTool = body.result.tools.find((tool: { name: string }) => tool.name === "get_external_activity_details");
    expect(detailsTool).toMatchObject({ annotations: { readOnlyHint: true }, inputSchema: { additionalProperties: false, required: ["activityId"] } });
    expect(detailsTool.description).toContain("never reconstruct a timeline from workout averages");
    expect(detailsTool.description).toContain("Provider total training load must not be divided into segment loads");
    const dailyAssessmentTool = body.result.tools.find((tool: { name: string }) =>
      tool.name === "get_daily_assessment"
    );
    expect(dailyAssessmentTool).toMatchObject({
      inputSchema: { $id: "GetDailyAssessmentInput", additionalProperties: false },
      outputSchema: { $id: "DailyAssessmentResult", oneOf: expect.any(Array) },
      annotations: { readOnlyHint: true, destructiveHint: false },
      securitySchemes: [{ scopes: [MCP_READ_SCOPE] }]
    });
    expect(dailyAssessmentTool.description).toContain("legacy deterministic");
    const decisionContextTool = body.result.tools.find((tool: { name: string }) =>
      tool.name === "get_daily_decision_context"
    );
    expect(decisionContextTool).toMatchObject({
      inputSchema: { $id: "GetDailyDecisionContextInput", additionalProperties: false },
      outputSchema: { $id: "DailyDecisionContextResult", oneOf: expect.any(Array) },
      annotations: { readOnlyHint: true, destructiveHint: false },
      securitySchemes: [{ scopes: [MCP_READ_SCOPE] }]
    });
    expect(decisionContextTool.outputSchema.oneOf[1].properties).not.toHaveProperty("recommendedAction");
    expect(decisionContextTool.outputSchema.oneOf[1].properties).not.toHaveProperty("status");
    const currentRecoveryContextTool = body.result.tools.find((tool: { name: string }) =>
      tool.name === "get_current_recovery_context"
    );
    expect(currentRecoveryContextTool).toMatchObject({
      inputSchema: { $id: "GetCurrentRecoveryContextInput", additionalProperties: false },
      outputSchema: { $id: "CurrentRecoveryContextResult", oneOf: expect.any(Array) },
      annotations: { readOnlyHint: true, destructiveHint: false },
      securitySchemes: [{ scopes: [MCP_READ_SCOPE] }]
    });
    const rawRecoveryTool = body.result.tools.find((tool: { name: string }) =>
      tool.name === "list_recovery_observations"
    );
    expect(rawRecoveryTool.outputSchema.properties.items.items.properties).toHaveProperty("id");
    expect(rawRecoveryTool.outputSchema.properties.items.items.properties).toHaveProperty("dedupeKey");
    const dailyAssessmentAjv = new Ajv({ strict: false });
    const installFormats = addFormats as unknown as (instance: Ajv) => Ajv;
    installFormats(dailyAssessmentAjv);
    const validateDailyAssessment = dailyAssessmentAjv.compile(dailyAssessmentTool.outputSchema);
    expect(validateDailyAssessment({ state: "timezone_required", timezone: null })).toBe(true);
    expect(validateDailyAssessment({ state: "timezone_required", timezone: "UTC" })).toBe(false);
    const validateCurrentRecoveryContext = dailyAssessmentAjv.compile(
      currentRecoveryContextTool.outputSchema
    );
    expect(validateCurrentRecoveryContext({
      state: "available",
      policyVersion: "connected-recovery-freshness-v2",
      calculatedAt: "2026-09-18T08:30:00.000Z",
      localDate: "2026-09-18",
      timezone: "Europe/Belgrade",
      syncState: "fresh_success",
      targetDateDelivery: "record_without_supported_facts",
      checkedAt: "2026-09-18T08:29:00.000Z",
      metricDelivery: confirmedAbsentRecoveryMetrics,
      observations: { items: [] }
    })).toBe(true);
    expect(validateCurrentRecoveryContext({
      state: "available",
      policyVersion: "connected-recovery-freshness-v1",
      calculatedAt: "2026-09-18T08:30:00.000Z",
      localDate: "2026-09-18",
      timezone: "Europe/Belgrade",
      syncState: "never_checked",
      targetDateDelivery: "unknown",
      checkedAt: null,
      observations: { items: [] }
    })).toBe(false);
    const safeCurrentContext = {
      state: "available",
      policyVersion: "connected-recovery-freshness-v2",
      calculatedAt: "2026-09-18T08:30:00.000Z",
      localDate: "2026-09-18",
      timezone: "Europe/Belgrade",
      syncState: "fresh_success",
      targetDateDelivery: "supported_facts_present",
      checkedAt: "2026-09-18T08:29:00.000Z",
      metricDelivery: confirmedAbsentRecoveryMetrics,
      observations: { items: [safeCurrentRecoveryObservation] }
    };
    expect(validateCurrentRecoveryContext(safeCurrentContext)).toBe(true);
    for (const forbiddenKey of forbiddenCurrentRecoveryIdentityKeys) {
      expect(validateCurrentRecoveryContext({
        ...safeCurrentContext,
        observations: {
          items: [{ ...safeCurrentRecoveryObservation, [forbiddenKey]: "internal" }]
        }
      }), forbiddenKey).toBe(false);
    }
    expect(validateCurrentRecoveryContext({
      state: "available",
      policyVersion: "connected-recovery-freshness-v2",
      calculatedAt: "2026-09-18T08:30:00.000Z",
      localDate: "2026-09-18",
      timezone: "Europe/Belgrade",
      syncState: "fresh_success",
      targetDateDelivery: "record_without_supported_facts",
      checkedAt: "2026-09-18T08:29:00.000Z",
      metricDelivery: confirmedAbsentRecoveryMetrics,
      observations: { items: [] },
      provider: "garmin"
    })).toBe(false);
    expect(validateCurrentRecoveryContext({
      state: "available",
      policyVersion: "connected-recovery-freshness-v2",
      calculatedAt: "2026-09-18T08:30:00.000Z",
      localDate: "2026-09-18",
      timezone: "Europe/Belgrade",
      syncState: "fresh_success",
      targetDateDelivery: "record_without_supported_facts",
      checkedAt: "2026-09-18T08:29:00.000Z",
      metricDelivery: Array.from({ length: 10 }, () => ({
        metric: "sleep",
        state: "confirmed_absent",
        periodState: null,
        asOf: null
      })),
      observations: { items: [] }
    })).toBe(false);
    expect(validateCurrentRecoveryContext({
      state: "available",
      policyVersion: "connected-recovery-freshness-v2",
      calculatedAt: "2026-09-18T08:30:00.000Z",
      localDate: "2026-09-18",
      timezone: "Europe/Belgrade",
      syncState: "fresh_success",
      targetDateDelivery: "record_without_supported_facts",
      checkedAt: "2026-09-18T08:29:00.000Z",
      metricDelivery: confirmedAbsentRecoveryMetrics.map((item) => item.metric === "sleep"
        ? { ...item, periodState: "partial_day", asOf: "2026-09-18T08:00:00.000Z" }
        : item),
      observations: { items: [] }
    })).toBe(false);
    const timezoneTool = body.result.tools.find((tool: { name: string }) =>
      tool.name === "set_current_timezone"
    );
    expect(timezoneTool).toMatchObject({
      inputSchema: { $id: "SetCurrentTimezoneInput", additionalProperties: false },
      outputSchema: { $id: "PersonPreferences" },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      securitySchemes: [{ scopes: [MCP_PERSON_TIMEZONE_WRITE_SCOPE] }]
    });
    expect(timezoneTool.inputSchema.properties).toEqual({
      timezone: expect.objectContaining({ type: "string" })
    });
    const feedbackTool = body.result.tools.find((tool: { name: string }) =>
      tool.name === "record_daily_recommendation_feedback"
    );
    expect(feedbackTool).toMatchObject({
      inputSchema: {
        $id: "CreateDailyRecommendationFeedback",
        additionalProperties: false,
        required: ["snapshotId", "status", "idempotencyKey"],
        properties: {
          status: {
            enum: ["accepted", "completed", "skipped", "too_heavy", "unsuitable"]
          }
        }
      },
      outputSchema: { $id: "DailyRecommendationFeedback" },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      securitySchemes: [{ scopes: [MCP_DAILY_RECOMMENDATION_FEEDBACK_WRITE_SCOPE] }]
    });
    for (const toolName of [
      "record_weight_measurement",
      "correct_weight_measurement"
    ]) {
      const weightSchema = body.result.tools.find(
        (tool: { name: string }) => tool.name === toolName
      )?.inputSchema.properties.weightKg;
      expect(weightSchema).toEqual({
        type: "number",
        minimum: 0.5,
        maximum: 700
      });
      const validateWeight = new Ajv({ strict: false }).compile(weightSchema);
      expect(validateWeight(77.1), toolName).toBe(true);
      expect(validateWeight("77.1"), toolName).toBe(false);
      expect(validateWeight(0.499), toolName).toBe(false);
      expect(validateWeight(700.001), toolName).toBe(false);
    }
    const recordMealTool = body.result.tools.find((tool: { name: string }) =>
      tool.name === "record_meal"
    );
    expect(recordMealTool?.description).toContain(
      "reply in natural coach language"
    );
    expect(recordMealTool?.description).toContain(
      "Estimate ordinary photo/text reports"
    );
    expect(recordMealTool?.inputSchema.properties.items.items).toMatchObject({
      required: ["label"],
      properties: {
        amountKind: {
          enum: ["unknown", "described", "quantified", "estimated"]
        },
        nutrients: {
          type: "object",
          additionalProperties: false,
          properties: expect.any(Object)
        }
      }
    });
    expect(recordMealTool?.inputSchema.properties.items.items.properties.amountKind.description)
      .toContain("Omitted values are inferred");
    expect(recordMealTool?.inputSchema.properties.items.items.properties.nutrients.description)
      .toContain("Unknown values are allowed only when there is no reasonable estimation basis");
    for (const nutrient of ["caloriesKcal", "proteinG", "fatG", "carbsG"]) {
      expect(recordMealTool?.inputSchema.properties.items.items.properties.nutrients
        .properties[nutrient].type).toEqual(["number", "null"]);
    }
    const correctMealTool = body.result.tools.find((tool: { name: string }) =>
      tool.name === "correct_meal"
    );
    for (const name of ["list_meals", "record_meal", "correct_meal"]) {
      const tool = body.result.tools.find((candidate: { name: string }) => candidate.name === name);
      expectCurrentMealRegistrationPolicy(tool.description);
    }
    expect(correctMealTool?.outputSchema).toMatchObject({ type: "object", required: expect.arrayContaining(["id", "items", "totals"]) });
    expect(correctMealTool?.description).toContain(
      "returned canonical Meal is sufficient typed verification"
    );
    expect(correctMealTool?.description).toContain(
      "never reapply an already successful correction"
    );
    expect(correctMealTool?.description).not.toContain(
      "Follow with date-scoped read-back"
    );
    expectLegacyMealToolCompatibility("record_meal", recordMealTool?.inputSchema);
    expectLegacyMealToolCompatibility("correct_meal", correctMealTool?.inputSchema);
    expect(recordMealTool?.inputSchema.required).not.toContain("sourceReference");
    expect(recordMealTool?.inputSchema.properties.sourceReference.required).toBeUndefined();
    const recordRecoveryTool = body.result.tools.find((tool: { name: string }) =>
      tool.name === "record_recovery_observation"
    );
    expect(recordRecoveryTool?.inputSchema.required).toEqual([
      "kind",
      "timezone",
      "dedupeKey",
      "detail"
    ]);
    const recoveryDetailSchemas = recordRecoveryTool?.inputSchema.properties.detail.oneOf;
    const qualitativeDetailSchema = recoveryDetailSchemas.find((detail: {
      properties: { signal?: { enum: string[] } };
    }) => detail.properties.signal !== undefined);
    expect(qualitativeDetailSchema.required).toEqual(["type", "signal"]);
    expect(qualitativeDetailSchema.properties.signal.enum).toContain("fatigued");
    expect(qualitativeDetailSchema.properties).not.toHaveProperty("energy");
    expect(recordRecoveryTool?.description).toContain("do not ask for a routine check-in");
    expect(recordRecoveryTool?.description).toContain("never a seven-day average");
    expect(MCP_OPERATIONAL_INSTRUCTIONS).toContain("resleep with unknown duration");
    expect(MCP_OPERATIONAL_INSTRUCTIONS).toContain("Missing facts stay unknown");
    expect(MCP_OPERATIONAL_INSTRUCTIONS).toContain("Never retry or reroute a safety-blocked");
    const contextNoteTool = body.result.tools.find((tool: { name: string }) => tool.name === "record_daily_context_note");
    expect(contextNoteTool?.description).toContain("labelled seven-day HRV");
    expect(contextNoteTool?.description).toContain("bypass a safety-blocked write");
    const sleepDetailSchema = recoveryDetailSchemas.find((detail: {
      properties: { type: { const: string } };
    }) => detail.properties.type.const === "sleep");
    expect(sleepDetailSchema.required).toEqual(["type", "totalSleepMinutes"]);
    const metricDetailSchema = recoveryDetailSchemas.find((detail: {
      properties: { type: { const: string } };
    }) => detail.properties.type.const === "metric");
    expect(metricDetailSchema.properties.metric.enum).toContain("sleep_score");
    expect(metricDetailSchema.allOf).toContainEqual(expect.objectContaining({
      if: { properties: { metric: { enum: expect.arrayContaining(["body_battery", "body_battery_min", "body_battery_max", "sleep_score"]) } } },
      then: {
        properties: {
          value: { minimum: 0, maximum: 100 },
          unit: { const: "score" }
        }
      }
    }));
    const workoutSetSchema = body.result.tools.find((tool: { name: string }) =>
      tool.name === "record_workout_session"
    )?.inputSchema.properties.exercises.items.properties.sets.items;
    expect(workoutSetSchema).toMatchObject({
      type: "object",
      additionalProperties: false,
      properties: {
        weightKg: expect.any(Object),
        reps: expect.any(Object),
        durationSeconds: expect.any(Object),
        distanceMeters: expect.any(Object),
        rir: expect.any(Object)
      }
    });
    expect(workoutSetSchema.required).toBeUndefined();
    const recordWorkoutTool = body.result.tools.find((tool: { name: string }) =>
      tool.name === "record_workout_session"
    );
    expect(recordWorkoutTool?.description).toContain(
      "Immediately record one idempotent workout session"
    );
    expect(recordWorkoutTool?.description).toContain(
      "never ask whether to save it"
    );
    expect(body.result.tools.find((tool: { name: string }) =>
      tool.name === "correct_workout_session"
    )?.description).toContain("Do not ask for duplicate confirmation");
    expect(body.result.tools.find((tool: { name: string }) =>
      tool.name === "list_workout_sessions"
    )?.description).toContain("For one-day Workout read-back pass localDate");
    const activeTrainingProgramTool = body.result.tools.find((tool: { name: string }) =>
      tool.name === "get_active_training_program"
    );
    expect(activeTrainingProgramTool).toMatchObject({
      outputSchema: {
        $id: "ActiveTrainingProgramResult",
        type: "object",
        oneOf: [
          {
            required: ["status", "program"],
            properties: {
              status: { const: "active" },
              program: expect.any(Object)
            }
          },
          {
            required: ["status", "program"],
            properties: {
              status: { const: "absent" },
              program: { type: "null" }
            }
          }
        ]
      },
      annotations: { readOnlyHint: true },
      securitySchemes: [{ scopes: [MCP_READ_SCOPE] }]
    });
    expect(ToolSchema.safeParse(activeTrainingProgramTool).success).toBe(true);
    const trainingContextTool = body.result.tools.find(
      (tool: { name: string }) => tool.name === "get_training_context"
    );
    expect(trainingContextTool).toMatchObject({
      inputSchema: {
        $id: "TrainingContextQuery",
        properties: { historyLimit: { minimum: 1, maximum: 50 } }
      },
      outputSchema: { $id: "TrainingContext", oneOf: expect.any(Array) },
      annotations: { readOnlyHint: true },
      securitySchemes: [{ scopes: [MCP_READ_SCOPE] }]
    });
    for (const branch of trainingContextTool.outputSchema.oneOf) {
      expect(branch.required).toContain("recentExternalActivities");
      expect(branch.properties.recentExternalActivities).toMatchObject({
        type: "array",
        items: {
          additionalProperties: false,
          required: expect.arrayContaining([
            "id",
            "occurredAt",
            "localDate",
            "name",
            "durationSeconds",
            "garminAttributed"
          ])
        }
      });
      expect(Object.keys(
        branch.properties.recentExternalActivities.items.properties
      ).sort()).toEqual([
        "aerobicTrainingEffect", "anaerobicTrainingEffect", "averageHeartRate", "averagePowerWatts", "bodyBatteryDelta", "caloriesKcal",
        "classification", "deviceName", "distanceMeters", "durationSeconds", "garminAttributed", "id", "intensityFactor", "localDate",
        "maximumHeartRate", "maximumPowerWatts", "name", "normalizedPowerWatts", "occurredAt", "providerExerciseLoad", "providerExerciseLoadBasis",
        "timezone", "trainingLoad", "trainingStressScore"
      ].sort());
      const classification = branch.properties.recentExternalActivities.items
        .properties.classification.anyOf[0];
      expect(Object.keys(classification.properties).sort()).toEqual([
        "classification",
        "createdAt",
        "id",
        "programId",
        "programVersionId"
      ]);
    }
    expect(trainingContextTool.description).toContain(
      "separate detailed sessions/connected summaries"
    );
    expect(trainingContextTool.description).toContain(
      "pending identity question does not block unrelated actions"
    );
    const classifyActivityTool = body.result.tools.find(
      (tool: { name: string }) => tool.name === "classify_external_activity"
    );
    expect(classifyActivityTool).toMatchObject({
      inputSchema: {
        $id: "ClassifyExternalActivity",
        additionalProperties: false
      },
      outputSchema: {
        $id: "ClassifyExternalActivityResult",
        additionalProperties: false
      },
      securitySchemes: [{ scopes: [MCP_WORKOUT_WRITE_SCOPE] }]
    });
    expect(classifyActivityTool.description).toContain(
      "Never infer from sequence, activity name, program note, time, or exercise similarity"
    );
    expect(classifyActivityTool.description).toContain(
      "Set expectedLocalDate to nextStep.localDate from the context that displayed the question"
    );
    const saveProgramTool = body.result.tools.find(
      (tool: { name: string }) =>
        tool.name === "save_confirmed_training_program"
    );
    expect(saveProgramTool).toMatchObject({
      inputSchema: {
        $id: "SaveConfirmedTrainingProgram",
        additionalProperties: false,
        dependencies: { newProgramId: ["expectedActiveVersionId"] },
        properties: {
          expectedActiveProgramId: expect.any(Object),
          expectedActiveVersionId: expect.any(Object),
          expectedLockVersion: expect.any(Object),
          workouts: {
            type: "array",
            items: {
              type: "object",
              required: ["name", "prescriptions"],
              properties: {
                prescriptions: {
                  type: "array",
                  items: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                      exerciseVersionId: { type: "string", format: "uuid" },
                      exercise: {
                        type: "object",
                        properties: { name: { type: "string" } }
                      },
                      targetSets: { type: "integer" }
                    }
                  }
                }
              }
            }
          }
        }
      },
      outputSchema: {
        $id: "SaveConfirmedTrainingProgramMcpOutput",
        oneOf: expect.any(Array)
      },
      annotations: { readOnlyHint: false },
      securitySchemes: [{ scopes: [MCP_WORKOUT_WRITE_SCOPE] }]
    });
    expect(saveProgramTool.description).toContain("Save the complete program snapshot or exact changes already accepted");
    expect(saveProgramTool.description).toContain("without another confirmation or pain checklist");
    expect(saveProgramTool.description).toContain("preserve untouched workouts, prescriptions and cadence");
    expect(saveProgramTool.description).toContain("ask only if identity is materially ambiguous");
    expect(saveProgramTool.description).toContain("Its typed result verifies the transaction");
    expect(ToolSchema.safeParse(trainingContextTool).success).toBe(true);
    expect(ToolSchema.safeParse(saveProgramTool).success).toBe(true);
    const materializeCadenceTool = body.result.tools.find(
      (tool: { name: string }) =>
        tool.name === "materialize_training_program_cadence"
    );
    expect(materializeCadenceTool).toMatchObject({
      inputSchema: {
        $id: "MaterializeTrainingProgramCadence",
        required: expect.arrayContaining([
          "expectedActiveProgramId",
          "expectedActiveVersionId",
          "expectedLockVersion",
          "cadence"
        ])
      },
      outputSchema: { $id: "MaterializeTrainingProgramCadenceResult" },
      annotations: { readOnlyHint: false },
      securitySchemes: [{ scopes: [MCP_WORKOUT_WRITE_SCOPE] }]
    });
    expect(materializeCadenceTool.description).toContain("Preserve other program fields");
    expect(materializeCadenceTool.description).toContain("typed result verifies this write");
    expect(ToolSchema.safeParse(materializeCadenceTool).success).toBe(true);
  });

  it("returns the OAuth challenge from a protected tool call", async () => {
    const response = await fastify.inject({
      method: "POST",
      url: "/mcp",
      headers: { accept: "application/json, text/event-stream" },
      payload: {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "list_weight_measurements", arguments: {} }
      }
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().result).toMatchObject({
      isError: true,
      content: expect.arrayContaining([{ type: "text", text: expect.stringContaining("Do not claim that an unverified read or failed change succeeded") }]),
      _meta: {
        "mcp/www_authenticate": [
          'Bearer resource_metadata="https://api.example.test/api/.well-known/oauth-protected-resource", scope="person:read", error="invalid_token", error_description="A bearer access token is required"'
        ]
      }
    });
  });

  it("dispatches composed training context and confirmed program persistence", async () => {
    const authorizedFastify = Fastify();
    const pair = await generateKeyPair("ES256");
    const jwk = await exportJWK(pair.publicKey);
    const token = await new SignJWT({
      client_id: "chatgpt-runtime",
      scope: [MCP_READ_SCOPE, MCP_WORKOUT_WRITE_SCOPE].join(" ")
    })
      .setProtectedHeader({ alg: "ES256", kid: "training-program-v1" })
      .setIssuer("https://identity.example.test")
      .setSubject("identity-account-1")
      .setAudience("https://api.example.test/api/mcp")
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(pair.privateKey);
    const programId = "00000000-0000-4000-8000-000000000401";
    const exerciseVersionId = "00000000-0000-4000-8000-000000000402";
    const activeVersionId = "00000000-0000-4000-8000-000000000403";
    const getTrainingContext = vi
      .fn()
      .mockResolvedValueOnce({
        status: "absent",
        program: null,
        recentSessions: { items: [{ id: "historical-session", completionState: "completed", exercises: [] }] },
        recentExternalActivities: [{
          id: "00000000-0000-4000-8000-000000000403",
          occurredAt: "2026-09-13T06:00:00.000Z",
          localDate: "2026-09-13",
          timezone: "Europe/Moscow",
          name: "Morning run",
          durationSeconds: 2_400,
          distanceMeters: 6_000,
          trainingLoad: 55,
          averageHeartRate: 144,
          maximumHeartRate: 168,
          deviceName: "Garmin Test",
          garminAttributed: true
        }]
      })
      .mockResolvedValueOnce({
        status: "active",
        program: completeSyntheticProgram({ id: programId, lockVersion: 1 }),
        recentSessions: { items: [] },
        recentExternalActivities: []
      })
      .mockResolvedValueOnce({
        status: "absent",
        program: null,
        recentSessions: { items: [] },
        recentExternalActivities: []
      })
      .mockRejectedValueOnce(new Error("Training repository unavailable"));
    const saveConfirmedProgram = vi
      .fn()
      .mockResolvedValueOnce({
        outcome: "created",
        program: completeSyntheticProgram({ id: programId, lockVersion: 1 })
      })
      .mockResolvedValueOnce({
        outcome: "needs_clarification",
        program: null,
        ambiguities: [{
          requestedName: "Тяга",
          candidates: [
            {
              exerciseId: "00000000-0000-4000-8000-000000000411",
              exerciseVersionId: "00000000-0000-4000-8000-000000000412",
              name: "Тяга",
              category: "strength",
              movementPattern: "pull",
              equipment: "cable"
            },
            {
              exerciseId: "00000000-0000-4000-8000-000000000413",
              exerciseVersionId: "00000000-0000-4000-8000-000000000414",
              name: "Тяга",
              category: "strength",
              movementPattern: "pull",
              equipment: "machine"
            }
          ]
        }]
      })
      .mockRejectedValueOnce(new ConflictError("Active program changed"))
      .mockRejectedValueOnce(new Error("Training repository unavailable"));
    const materializeProgramCadence = vi
      .fn()
      .mockResolvedValueOnce({
        outcome: "updated",
        program: completeSyntheticProgram({
          id: programId, activeVersionId: "00000000-0000-4000-8000-000000000404", lockVersion: 2
        })
      })
      .mockResolvedValueOnce({
        outcome: "unchanged",
        program: completeSyntheticProgram({ id: programId, activeVersionId, lockVersion: 2 })
      })
      .mockRejectedValueOnce(new DomainValidationError(
        "cadence workoutSequence must reference an existing workout position"
      ))
      .mockRejectedValueOnce(new ConflictError("Active program changed"))
      .mockRejectedValueOnce(new Error("Training repository unavailable"));
    const classifyExternalActivity = vi.fn().mockResolvedValue({
      outcome: "created",
      classification: {
        id: "00000000-0000-4000-8000-000000000451",
        programId,
        programVersionId: activeVersionId,
        classification: { kind: "program_workout", workoutPosition: 1 },
        createdAt: "2026-09-23T19:00:00.000Z"
      }
    });
    const setTrustedExternalActivityTitle = vi.fn().mockResolvedValue({
      outcome: "created", currentTitle: "Ahilej B"
    });
    const setActivityRecordingMode = vi.fn().mockResolvedValue({
      outcome: "created",
      current: { title: "Силовая тренировка", lockVersion: 1,
        updatedAt: "2026-09-25T12:00:00.000Z" }
    });
    const confirmWorkoutActivityLink = vi.fn().mockResolvedValue({
      outcome: "created",
      sessionId: "00000000-0000-4000-8000-000000000471",
      externalActivityId: "00000000-0000-4000-8000-000000000472"
    });
    registerMcpRoutes({
      fastify: authorizedFastify,
      issuer: "https://identity.example.test",
      resource: "https://api.example.test/api/mcp",
      authorizer: new McpAuthorizer(
        "https://identity.example.test",
        "https://unused.test/jwks",
        "https://api.example.test/api/mcp",
        {
          resolveAuthorizedPersons: async () => [
            {
              personId: "00000000-0000-4000-8000-000000000001",
              roles: ["owner"]
            }
          ]
        },
        createLocalJWKSet({
          keys: [{ ...jwk, kid: "training-program-v1", use: "sig" }]
        })
      ),
      personContext: new RequestPersonContext(),
      services: {
        ...unavailableServices,
        training: {
          ...unavailableServices.training,
          getTrainingContext,
          saveConfirmedProgram,
          materializeProgramCadence,
          classifyExternalActivity,
          setTrustedExternalActivityTitle,
          setActivityRecordingMode,
          confirmWorkoutActivityLink
        }
      }
    });
    const call = (id: number, name: string, args: Record<string, unknown>) =>
      authorizedFastify.inject({
        method: "POST",
        url: "/mcp",
        headers: {
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${token}`
        },
        payload: {
          jsonrpc: "2.0",
          id,
          method: "tools/call",
          params: { name, arguments: args }
        }
      });
    const confirmedProgram = {
      expectedActiveProgramId: null,
      expectedLockVersion: null,
      name: "Confirmed A/B",
      note: null,
      workouts: [
        {
          name: "A",
          prescriptions: [
            {
              exerciseVersionId,
              loadBasis: "external_weight",
              targetWeightKg: 20,
              targetSets: 3,
              targetRepsMin: 8,
              targetRepsMax: 10,
              targetRir: 2,
              progressionIncrementKg: 2,
              note: null
            }
          ]
        }
      ]
    };
    const inlineExerciseProgram = {
      ...confirmedProgram,
      workouts: [{
        name: "A",
        prescriptions: [{
          exercise: {
            name: "Тяга",
            category: "strength",
            movementPattern: "pull",
            equipment: null,
            instructions: null,
            note: null
          },
          loadBasis: "external_weight",
          targetWeightKg: 20,
          targetSets: 3,
          targetRepsMin: 8,
          targetRepsMax: 10,
          targetRir: 2,
          progressionIncrementKg: 2,
          note: null
        }]
      }]
    };
    const acceptedCadence = {
      expectedActiveProgramId: programId,
      expectedActiveVersionId: activeVersionId,
      expectedLockVersion: 1,
      cadence: {
        kind: "rolling_weekly",
        strengthSessionsPerWeek: 3,
        workoutSequence: [1, 2],
        lightCardio: {
          sessionsPerWeek: 2,
          durationSeconds: 2400,
          targetAverageHeartRateMin: 135,
          targetAverageHeartRateMax: 145,
          warmupSeconds: 300,
          workSeconds: 1800,
          cooldownSeconds: 300
        }
      }
    };
    const activityClassification = {
      expectedExternalActivityId: "00000000-0000-4000-8000-000000000450",
      expectedLocalDate: "2026-09-21",
      expectedActiveProgramId: programId,
      expectedActiveVersionId: activeVersionId,
      expectedLockVersion: 1,
      expectedCurrentClassificationId: null,
      classification: { kind: "program_workout", workoutPosition: 1 }
    };

    try {
      const absent = (
        await call(200, "get_training_context", { historyLimit: 10 })
      ).json().result;
      expect(absent).toMatchObject({
        structuredContent: {
          status: "absent",
          program: null,
          recentSessions: { items: [{ id: "historical-session", exercises: [] }] },
          recentExternalActivities: [{ name: "Morning run" }]
        }
      });
      expect(absent.content[0].text).toContain("Choose context relevant to the user's question");
      expect(absent.content[0].text).toContain("Keep detailed sets separate from connected summaries");
      expect(absent.content[0].text).toContain("not limits on your advice");
      expect(absent.content[0].text).not.toContain("Read get_daily_decision_context before recommending training");

      const invalid = (
        await call(201, "save_confirmed_training_program", {
          ...confirmedProgram,
          expectedActiveProgramId: programId
        })
      ).json().result;
      expect(invalid).toMatchObject({
        isError: true,
        structuredContent: {
          state: "not_saved",
          reason: "invalid_snapshot",
          recovery: "read_context_rebuild_exact_snapshot_retry_once",
          issues: [{ path: "/expectedLockVersion", code: "invalid_type" }]
        }
      });
      expect(invalid.content[0].text).toContain(
        "never ask the user to repeat the whole program"
      );
      expect(saveConfirmedProgram).not.toHaveBeenCalled();

      const invalidReadFields = (
        await call(210, "save_confirmed_training_program", {
          ...confirmedProgram,
          newProgramId: "00000000-0000-4000-8000-000000000493",
          workouts: [{
            name: "A",
            position: 1,
            prescriptions: [{
              ...confirmedProgram.workouts[0]!.prescriptions[0],
              exerciseVersionId: undefined,
              position: 1,
              exerciseLabel: "Synthetic label not for diagnostics",
              "Synthetic arbitrary key not for diagnostics": "Synthetic value not for diagnostics"
            }]
          }]
        })
      ).json().result;
      expect(invalidReadFields).toMatchObject({
        isError: true,
        structuredContent: {
          state: "not_saved",
          issues: expect.arrayContaining([
            { path: "/expectedActiveVersionId", code: "missing_required_field" },
            { path: "/workouts/0/position", code: "unexpected_field" },
            { path: "/workouts/0/prescriptions/0/position", code: "unexpected_field" },
            { path: "/workouts/0/prescriptions/0/exerciseLabel", code: "unexpected_field" },
            { path: "/workouts/0/prescriptions/0", code: "expected_one_exercise_reference" },
            { path: "/workouts/0/prescriptions/0", code: "unexpected_field" }
          ])
        }
      });
      expect(JSON.stringify(invalidReadFields)).not.toContain("not for diagnostics");
      expect(saveConfirmedProgram).not.toHaveBeenCalled();

      const invalidInlineDescriptor = (
        await call(209, "save_confirmed_training_program", {
          ...inlineExerciseProgram,
          workouts: [{
            ...inlineExerciseProgram.workouts[0],
            prescriptions: [{
              ...inlineExerciseProgram.workouts[0]?.prescriptions[0],
              exercise: {
                ...inlineExerciseProgram.workouts[0]?.prescriptions[0]?.exercise,
                visibility: "shared"
              }
            }]
          }]
        })
      ).json().result;
      expect(invalidInlineDescriptor).toMatchObject({
        isError: true,
        structuredContent: {
          state: "not_saved",
          reason: "invalid_snapshot",
          issues: [{ path: "/workouts/0/prescriptions/0/exercise/visibility", code: "unexpected_field" }]
        }
      });
      expect(saveConfirmedProgram).not.toHaveBeenCalled();

      const saved = (
        await call(202, "save_confirmed_training_program", confirmedProgram)
      ).json().result;
      expect(saved).toMatchObject({
        structuredContent: {
          outcome: "created",
          program: completeSyntheticProgram({ id: programId, lockVersion: 1 })
        }
      });
      expect(saved.content[0].text).toContain(
        "returned complete program is the canonical transaction result"
      );
      expect(saveConfirmedProgram).toHaveBeenCalledWith(confirmedProgram);

      const ambiguous = (
        await call(208, "save_confirmed_training_program", inlineExerciseProgram)
      ).json().result;
      expect(ambiguous).toMatchObject({
        structuredContent: {
          outcome: "needs_clarification",
          program: null,
          ambiguities: [{ requestedName: "Тяга" }]
        }
      });
      expect(ambiguous.isError).toBeUndefined();
      expect(ambiguous.content[0].text).toContain(
        "Ask only the material identity question"
      );
      expect(ambiguous.content[0].text).toContain(
        "without reconfirming unchanged fields"
      );
      expect(ambiguous.content[0].text).not.toContain(
        "00000000-0000-4000-8000-000000000412"
      );
      expect(saveConfirmedProgram).toHaveBeenNthCalledWith(
        2,
        inlineExerciseProgram
      );

      const active = (
        await call(203, "get_training_context", {})
      ).json().result;
      expect(active).toMatchObject({
        structuredContent: {
          status: "active",
          program: completeSyntheticProgram({ id: programId, lockVersion: 1 })
        }
      });
      expect(getTrainingContext).toHaveBeenNthCalledWith(1, {
        historyLimit: 10
      });
      expect(getTrainingContext).toHaveBeenNthCalledWith(2, {});

      const absentWithoutHistory = (
        await call(204, "get_training_context", {})
      ).json().result;
      expect(absentWithoutHistory).toMatchObject({
        structuredContent: {
          status: "absent",
          program: null,
          recentSessions: { items: [] },
          recentExternalActivities: []
        }
      });
      const unavailable = (
        await call(205, "get_training_context", {})
      ).json().result;
      expect(unavailable).toMatchObject({
        isError: true,
        content: [
          {
            text: expect.stringContaining(
              "Do not claim that an unverified read or failed change succeeded"
            )
          }
        ]
      });
      expect(unavailable.structuredContent).toBeUndefined();

      const stale = (
        await call(206, "save_confirmed_training_program", confirmedProgram)
      ).json().result;
      expect(stale).toMatchObject({
        isError: true,
        structuredContent: {
          state: "not_saved",
          reason: "stale_active_program",
          recovery: "read_context_compare_then_confirm_replacement"
        }
      });
      expect(stale.content[0].text).toContain(
        "If the complete active snapshot already equals the accepted version"
      );
      expect(stale.content[0].text).toContain(
        "Never overwrite unrelated concurrent changes"
      );
      expect(stale.content[0].text).toContain(
        "Retry within existing consent"
      );

      const retryable = (
        await call(207, "save_confirmed_training_program", confirmedProgram)
      ).json().result;
      expect(retryable).toMatchObject({
        isError: true,
        structuredContent: {
          state: "unknown",
          reason: "retryable_failure",
          recovery: "read_context_verify_or_retry_once"
        }
      });
      expect(retryable.content[0].text).toContain(
        "If the previous authority is unchanged, retry the exact accepted snapshot once"
      );
      expect(retryable.content[0].text).toContain(
        "do not claim this uncertain or rejected write succeeded"
      );

      const invalidCadence = (
        await call(210, "materialize_training_program_cadence", {
          ...acceptedCadence,
          expectedActiveVersionId: undefined
        })
      ).json().result;
      expect(invalidCadence).toMatchObject({
        isError: true,
        structuredContent: {
          state: "not_saved",
          reason: "invalid_cadence"
        }
      });
      expect(invalidCadence.content[0].text).toContain(
        "An uncertain cadence write must be verified against its active version"
      );
      expect(materializeProgramCadence).not.toHaveBeenCalled();

      const materialized = (
        await call(211, "materialize_training_program_cadence", acceptedCadence)
      ).json().result;
      expect(materialized).toMatchObject({
        structuredContent: {
          outcome: "updated",
          program: { id: programId, lockVersion: 2 }
        }
      });
      expect(materialized.content[0].text).toContain(
        "typed transaction result verifies this write"
      );
      expect(materializeProgramCadence).toHaveBeenCalledWith(acceptedCadence);

      const alreadyMaterialized = (
        await call(215, "materialize_training_program_cadence", acceptedCadence)
      ).json().result;
      expect(alreadyMaterialized).toMatchObject({
        structuredContent: {
          outcome: "unchanged",
          program: { id: programId, lockVersion: 2 }
        }
      });
      expect(alreadyMaterialized.content[0].text).toContain(
        "no new version was created"
      );
      expect(alreadyMaterialized.content[0].text).not.toContain(
        "persisted as an immutable successor"
      );

      const semanticInvalidCadence = (
        await call(214, "materialize_training_program_cadence", {
          ...acceptedCadence,
          cadence: { ...acceptedCadence.cadence, workoutSequence: [3] }
        })
      ).json().result;
      expect(semanticInvalidCadence).toMatchObject({
        isError: true,
        structuredContent: {
          state: "not_saved",
          reason: "invalid_cadence"
        }
      });
      expect(semanticInvalidCadence.content[0].text).toContain(
        "ask one short natural question for the single missing detail"
      );

      const staleCadence = (
        await call(212, "materialize_training_program_cadence", acceptedCadence)
      ).json().result;
      expect(staleCadence).toMatchObject({
        isError: true,
        structuredContent: {
          state: "not_saved",
          reason: "stale_active_program"
        }
      });
      expect(staleCadence.content[0].text).toContain(
        "preserve unrelated concurrent fields"
      );

      const retryableCadence = (
        await call(213, "materialize_training_program_cadence", acceptedCadence)
      ).json().result;
      expect(retryableCadence).toMatchObject({
        isError: true,
        structuredContent: {
          state: "unknown",
          reason: "retryable_failure"
        }
      });
      expect(retryableCadence.content[0].text).toContain(
        "An uncertain cadence write must be verified against its active version"
      );

      const classified = (
        await call(216, "classify_external_activity", activityClassification)
      ).json().result;
      expect(classified).toMatchObject({
        structuredContent: { outcome: "created" }
      });
      expect(classified.content[0].text).toContain(
        "Refresh relevant facts when needed"
      );
      expect(classifyExternalActivity).toHaveBeenCalledWith(
        activityClassification
      );
      const trustedTitle = {
        expectedProgramId: programId,
        expectedProgramVersionId: activeVersionId,
        expectedLockVersion: 1,
        workoutPosition: 1,
        expectedCurrentTitle: null,
        title: "Ahilej B"
      };
      const trusted = (
        await call(217, "set_trusted_external_activity_title", trustedTitle)
      ).json().result;
      expect(trusted).toMatchObject({
        structuredContent: { outcome: "created", currentTitle: "Ahilej B" }
      });
      expect(setTrustedExternalActivityTitle).toHaveBeenCalledWith(trustedTitle);
      const modeCommand = { expectedLockVersion: 0, title: "Силовая тренировка" };
      const mode = (await call(218, "set_activity_recording_mode", modeCommand)).json().result;
      expect(mode).toMatchObject({ structuredContent: { outcome: "created",
        current: { title: "Силовая тренировка", lockVersion: 1 } } });
      expect(setActivityRecordingMode).toHaveBeenCalledWith(modeCommand);
      const linkCommand = {
        sessionId: "00000000-0000-4000-8000-000000000471",
        externalActivityId: "00000000-0000-4000-8000-000000000472",
        expectedExternalActivityId: null
      };
      const linked = (await call(219, "confirm_workout_activity_link", linkCommand)).json().result;
      expect(linked).toMatchObject({ structuredContent: { outcome: "created",
        sessionId: linkCommand.sessionId, externalActivityId: linkCommand.externalActivityId } });
      expect(confirmWorkoutActivityLink).toHaveBeenCalledWith(linkCommand);
    } finally {
      await authorizedFastify.close();
    }
  }, 15_000);

  it("normalizes connector-compatible Workout sets before domain dispatch", async () => {
    const authorizedFastify = Fastify();
    const pair = await generateKeyPair("ES256");
    const jwk = await exportJWK(pair.publicKey);
    const token = await new SignJWT({
      client_id: "chatgpt-runtime",
      scope: `${MCP_WORKOUT_WRITE_SCOPE} ${MCP_READ_SCOPE}`
    })
      .setProtectedHeader({ alg: "ES256", kid: "workout-v1" })
      .setIssuer("https://identity.example.test")
      .setSubject("identity-account-1")
      .setAudience("https://api.example.test/api/mcp")
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(pair.privateKey);
    const createWorkoutSession = vi.fn().mockResolvedValue({
      created: true,
      session: completeSyntheticFact("workout", { id: "00000000-0000-4000-8000-000000000301" })
    });
    const correctWorkoutSession = vi.fn().mockResolvedValue({
      created: true,
      session: completeSyntheticFact("workout", { id: "00000000-0000-4000-8000-000000000303" })
    });
    let currentV2: Record<string, unknown>;
    registerMcpRoutes({
      fastify: authorizedFastify,
      issuer: "https://identity.example.test",
      resource: "https://api.example.test/api/mcp",
      authorizer: new McpAuthorizer(
        "https://identity.example.test",
        "https://unused.test/jwks",
        "https://api.example.test/api/mcp",
        {
          resolveAuthorizedPersons: async () => [{
            personId: "00000000-0000-4000-8000-000000000001",
            roles: ["owner"]
          }]
        },
        createLocalJWKSet({
          keys: [{ ...jwk, kid: "workout-v1", use: "sig" }]
        })
      ),
      personContext: new RequestPersonContext(),
      services: {
        ...unavailableServices,
        training: {
          ...unavailableServices.training,
          createWorkoutSession,
          correctWorkoutSession,
          listWorkoutSessions: async () => ({ items: [currentV2 as unknown as WorkoutSession] })
        }
      }
    });
    const workout = {
      occurredAt: "2000-01-01T07:00:00.000Z",
      timezone: "Europe/Moscow",
      programVersionId: null,
      workoutName: "Synthetic connector canary",
      feeling: null,
      note: null,
      exercises: [{
        exerciseVersionId: "00000000-0000-4000-8000-000000000302",
        loadBasis: "external_weight",
        feeling: null,
        note: null,
        sets: [{ reps: 1 }]
      }],
      sourceReference: {
        channel: "manual",
        externalSystem: "connector-canary",
        externalRecordId: "workout-record-1",
        occurredAt: "2000-01-01T07:00:00.000Z"
      },
      dedupeKey: "workout-record-1",
      confidence: 1
    };

    try {
      const response = await authorizedFastify.inject({
        method: "POST",
        url: "/mcp",
        headers: {
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${token}`
        },
        payload: {
          jsonrpc: "2.0",
          id: 5,
          method: "tools/call",
          params: { name: "record_workout_session", arguments: workout }
        }
      });

      expect(response.json().result).toMatchObject({
        content: expect.arrayContaining([{ type: "text", text: expect.stringContaining("sound like a real coach") }]),
        structuredContent: { id: "00000000-0000-4000-8000-000000000301" }
      });
      expect(createWorkoutSession).toHaveBeenCalledWith({
        ...workout,
        exercises: [{
          ...workout.exercises[0],
          sets: [{
            weightKg: null,
            reps: 1,
            durationSeconds: null,
            distanceMeters: null,
            rir: null
          }]
        }]
      });
      const invalidSchemaResponse = await authorizedFastify.inject({
        method: "POST",
        url: "/mcp",
        headers: {
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${token}`
        },
        payload: {
          jsonrpc: "2.0",
          id: 51,
          method: "tools/call",
          params: {
            name: "record_workout_session",
            arguments: { ...workout, workoutName: undefined }
          }
        }
      });
      expect(invalidSchemaResponse.json().result).toMatchObject({
        isError: true,
        content: expect.arrayContaining([{
          type: "text", text: expect.stringContaining("do not ask the user whether to save known work again")
        }])
      });
      expect(createWorkoutSession).toHaveBeenCalledOnce();
      const invalidResponse = await authorizedFastify.inject({
        method: "POST",
        url: "/mcp",
        headers: {
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${token}`
        },
        payload: {
          jsonrpc: "2.0",
          id: 6,
          method: "tools/call",
          params: {
            name: "record_workout_session",
            arguments: {
              ...workout,
              dedupeKey: "workout-record-invalid",
              exercises: [{ ...workout.exercises[0], sets: [{}] }]
            }
          }
        }
      });
      expect(invalidResponse.json().result).toMatchObject({
        isError: true,
        content: expect.arrayContaining([{ type: "text", text: expect.stringContaining("Retry this Workout once") }])
      });
      expect(createWorkoutSession).toHaveBeenCalledOnce();
      const correction = {
        id: "00000000-0000-4000-8000-000000000301",
        ...workout,
        dedupeKey: "workout-correction-1",
        correctionReason: "Synthetic correction",
        exercises: [{ ...workout.exercises[0], sets: [{ reps: 2 }] }]
      };
      const correctionResponse = await authorizedFastify.inject({
        method: "POST",
        url: "/mcp",
        headers: {
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${token}`
        },
        payload: {
          jsonrpc: "2.0",
          id: 7,
          method: "tools/call",
          params: {
            name: "correct_workout_session",
            arguments: correction
          }
        }
      });
      expect(correctionResponse.json().result).toMatchObject({
        content: expect.arrayContaining([{ type: "text", text: expect.stringContaining("sound like a real coach") }]),
        structuredContent: { id: "00000000-0000-4000-8000-000000000303" }
      });
      expect(correctWorkoutSession).toHaveBeenCalledWith(
        correction.id,
        {
          ...workout,
          dedupeKey: "workout-correction-1",
          correctionReason: "Synthetic correction",
          exercises: [{
            ...workout.exercises[0],
            sets: [{
              weightKg: null,
              reps: 2,
              durationSeconds: null,
              distanceMeters: null,
              rir: null
            }]
          }]
        }
      );
      const invalidCorrectionResponse = await authorizedFastify.inject({
        method: "POST",
        url: "/mcp",
        headers: {
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${token}`
        },
        payload: {
          jsonrpc: "2.0",
          id: 8,
          method: "tools/call",
          params: {
            name: "correct_workout_session",
            arguments: {
              ...correction,
              dedupeKey: "workout-correction-invalid",
              exercises: [{ ...workout.exercises[0], sets: [{}] }]
            }
          }
        }
      });
      expect(invalidCorrectionResponse.json().result).toMatchObject({
        isError: true,
        content: expect.arrayContaining([{ type: "text", text: expect.stringContaining("Retry this Workout once") }])
      });
      expect(correctWorkoutSession).toHaveBeenCalledOnce();
      const v2 = {
        temporalPrecision: "local_date", localDate: "2026-10-02", timezone: "Europe/Belgrade",
        completionState: "in_progress", workoutName: "A", sourceReference: workout.sourceReference,
        dedupeKey: "v2-a", exercises: [
          { exerciseLabel: "Smith", loadBasis: "external_weight", note: "60 кг блинов; RIR 1–2", sets: [{ weightKg: 60, reps: 10 }] },
          { exerciseLabel: "Разведения", sets: [] }
        ]
      };
      currentV2 = completeSyntheticFact("workout", { ...v2, occurredAt: null,
        id: "00000000-0000-4000-8000-000000000301",
        sourceReference: { ...completeSyntheticFact("workout").sourceReference, ...v2.sourceReference },
        exercises: v2.exercises.map((exercise, index) => ({ feeling: null, note: null, ...exercise,
          id: `00000000-0000-4000-8000-${String(500 + index).padStart(12, "0")}`, position: index + 1,
          exerciseId: null, exerciseVersionId: null, loadBasis: exercise.loadBasis ?? null,
          sets: exercise.sets.map((set, setIndex) => ({ durationSeconds: null, distanceMeters: null, rir: null,
            id: `00000000-0000-4000-8000-${String(600 + setIndex).padStart(12, "0")}`, position: setIndex + 1, ...set })) })) });
      createWorkoutSession.mockResolvedValueOnce({ created: true, session: currentV2 });
      const v2call = async (name: string, args: unknown) => (await authorizedFastify.inject({ method: "POST", url: "/mcp",
        headers: { accept: "application/json, text/event-stream", authorization: `Bearer ${token}` },
        payload: { jsonrpc: "2.0", id: 150, method: "tools/call", params: { name, arguments: args } }
      })).json().result;
      expect(await v2call("record_workout_session_v2", v2)).toMatchObject({ structuredContent: { completionState: "in_progress", localDate: "2026-10-02" } });
      expect(createWorkoutSession.mock.lastCall![0]).toMatchObject({ occurredAt: null,
        exercises: [{ exerciseVersionId: null, sets: [{ weightKg: 60, reps: 10, rir: null }] }, { exerciseVersionId: null, loadBasis: null, sets: [] }] });
      expect(await v2call("list_workout_sessions_v2", { localDate: "2026-10-02" })).toMatchObject({ structuredContent: { items: [currentV2] } });
      const legacyHistory = await v2call("list_workout_sessions", { localDate: "2026-10-02" });
      expect(legacyHistory.isError).not.toBe(true);
      expect(legacyHistory.structuredContent).toEqual({ items: [] });
      expect(legacyHistory.content[0].text).toContain(JSON.stringify({ items: [currentV2] }));
      currentV2 = { ...currentV2, completionState: "completed" };
      correctWorkoutSession.mockResolvedValueOnce({ created: true, session: currentV2 });
      const v2correction = { ...v2, id: currentV2.id, completionState: "completed", dedupeKey: "v2-finish", correctionReason: "Закончил A" };
      expect(await v2call("correct_workout_session_v2", v2correction)).toMatchObject({ structuredContent: { completionState: "completed" } });
      expect(correctWorkoutSession.mock.lastCall![0]).toBe(currentV2.id);
      expect(correctWorkoutSession.mock.lastCall![1]).toMatchObject({ completionState: "completed", exercises: [{ exerciseLabel: "Smith" }, { exerciseLabel: "Разведения", sets: [] }] });
      expect(await v2call("record_workout_session_v2", { ...v2, occurredAt: "2026-10-02T12:00:00Z" })).toMatchObject({ isError: true });

    } finally {
      await authorizedFastify.close();
    }
  }, 15_000);

  it("completes a weight read with the post-expiry refreshed-token contract", async () => {
    const authorizedFastify = Fastify();
    const pair = await generateKeyPair("ES256");
    const jwk = await exportJWK(pair.publicKey);
    const expiredToken = await new SignJWT({
      client_id: "chatgpt-runtime",
      scope: MCP_READ_SCOPE
    })
      .setProtectedHeader({ alg: "ES256", kid: "refreshed-v1" })
      .setIssuer("https://identity.example.test")
      .setSubject("identity-account-1")
      .setAudience("https://api.example.test/api/mcp")
      .setIssuedAt(Math.floor(Date.now() / 1_000) - 601)
      .setExpirationTime(Math.floor(Date.now() / 1_000) - 1)
      .sign(pair.privateKey);
    const refreshedToken = await new SignJWT({
      client_id: "chatgpt-runtime",
      scope: MCP_READ_SCOPE
    })
      .setProtectedHeader({ alg: "ES256", kid: "refreshed-v1" })
      .setIssuer("https://identity.example.test")
      .setSubject("identity-account-1")
      .setAudience("https://api.example.test/api/mcp")
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(pair.privateKey);
    const list = vi.fn().mockResolvedValue({ items: [], nextCursor: null });
    registerMcpRoutes({
      fastify: authorizedFastify,
      issuer: "https://identity.example.test",
      resource: "https://api.example.test/api/mcp",
      authorizer: new McpAuthorizer(
        "https://identity.example.test",
        "https://unused.test/jwks",
        "https://api.example.test/api/mcp",
        {
          resolveAuthorizedPersons: async () => [{
            personId: "00000000-0000-4000-8000-000000000001",
            roles: ["owner"]
          }]
        },
        createLocalJWKSet({
          keys: [{ ...jwk, kid: "refreshed-v1", use: "sig" }]
        })
      ),
      personContext: new RequestPersonContext(),
      services: {
        ...unavailableServices,
        weights: { ...unavailableServices.weights, list }
      }
    });

    try {
      const expiredResponse = await authorizedFastify.inject({
        method: "POST",
        url: "/mcp",
        headers: {
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${expiredToken}`
        },
        payload: {
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "list_weight_measurements", arguments: {} }
        }
      });
      expect(expiredResponse.statusCode).toBe(200);
      expect(expiredResponse.json().result).toMatchObject({
        isError: true,
        _meta: {
          "mcp/www_authenticate": [expect.stringContaining('error="invalid_token"')]
        }
      });
      expect(list).not.toHaveBeenCalled();

      const response = await authorizedFastify.inject({
        method: "POST",
        url: "/mcp",
        headers: {
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${refreshedToken}`
        },
        payload: {
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: { name: "list_weight_measurements", arguments: {} }
        }
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().result).toMatchObject({
        content: expect.arrayContaining([{ type: "text", text: expect.stringContaining("A brief acknowledgement can be a complete answer") }]),
        structuredContent: { items: [], nextCursor: null }
      });
      expect(list).toHaveBeenCalledOnce();

      const invalidInputResponse = await authorizedFastify.inject({
        method: "POST",
        url: "/mcp",
        headers: {
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${refreshedToken}`
        },
        payload: {
          jsonrpc: "2.0",
          id: 41,
          method: "tools/call",
          params: { name: "list_weight_measurements", arguments: { limit: 0 } }
        }
      });
      expect(invalidInputResponse.json().result).toMatchObject({
        isError: true,
        content: expect.arrayContaining([{
          type: "text", text: expect.stringContaining("Retry once silently using the unambiguous facts already present")
        }])
      });
    } finally {
      await authorizedFastify.close();
    }
  });

  it("delivers the current Coach policy with every successful tool result", async () => {
    const authorizedFastify = Fastify();
    const pair = await generateKeyPair("ES256");
    const jwk = await exportJWK(pair.publicKey);
    const token = await new SignJWT({
      client_id: "chatgpt-runtime",
      scope: [
        MCP_READ_SCOPE,
        MCP_WEIGHT_WRITE_SCOPE,
        MCP_BODY_MEASUREMENT_WRITE_SCOPE,
        MCP_MEAL_WRITE_SCOPE,
        MCP_WORKOUT_WRITE_SCOPE,
        MCP_RECOVERY_WRITE_SCOPE,
        MCP_DAILY_CONTEXT_NOTE_WRITE_SCOPE,
        MCP_DAILY_RECOMMENDATION_FEEDBACK_WRITE_SCOPE,
        MCP_PERSON_TIMEZONE_WRITE_SCOPE
      ].join(" ")
    })
      .setProtectedHeader({ alg: "ES256", kid: "coach-policy-v1" })
      .setIssuer("https://identity.example.test")
      .setSubject("identity-account-1")
      .setAudience("https://api.example.test/api/mcp")
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(pair.privateKey);
    const result = (marker: string) => {
      if (/^(record|correct)_/u.test(marker)) {
        if (marker.includes("meal")) return completeSyntheticMeal({ id: "00000000-0000-4000-8000-000000000204",
          items: [{ label: "Synthetic food", amountKind: "quantified", quantity: 1, unit: "piece",
            nutrients: { caloriesKcal: 100, proteinG: 5, fatG: 4, carbsG: 11 } }] });
        const kind = marker.includes("weight") ? "weight" : marker.includes("body") ? "body"
          : marker.includes("workout") ? "workout" : marker.includes("recovery") ? "recovery" : "note";
        return completeSyntheticFact(kind, { dedupeKey: marker });
      }
      return { marker };
    };
    const created = (key: string, marker: string) => ({
      created: true,
      [key]: result(marker)
    });
    const createWeight = vi.fn().mockResolvedValue(
      created("measurement", "record_weight_measurement")
    );
    const correctMeal = vi.fn().mockResolvedValue(
      { created: true, meal: completeSyntheticMeal({
        id: "00000000-0000-4000-8000-000000000204",
        items: [{ label: "Synthetic food", amountKind: "quantified", quantity: 1, unit: "piece",
          nutrients: { caloriesKcal: 100, proteinG: 5, fatG: 4, carbsG: 11 } }]
      }) }
    );
    const readDailyAssessment = vi.fn<() => Promise<DailyAssessmentResult>>().mockResolvedValue({
      state: "timezone_required" as const,
      timezone: null
    });
    const updatePreferences = vi.fn().mockResolvedValue({
      timezone: "Europe/Belgrade",
      updatedAt: "2026-09-18T00:00:00.000Z"
    });
    const recordFeedback = vi.fn().mockResolvedValue({
      created: true,
      feedback: {
        id: "00000000-0000-4000-8000-000000000601",
        snapshotId: "00000000-0000-4000-8000-000000000501",
        personId: "00000000-0000-4000-8000-000000000001",
        actorPersonId: "00000000-0000-4000-8000-000000000001",
        status: "completed",
        comment: "Сделано без проблем",
        idempotencyKey: "coach-feedback-completed",
        supersedesFeedbackId: null,
        reportedAt: "2026-09-02T10:00:00.000Z"
      }
    });
    const completion = (
      evidenceMode: DailyRecommendationCompletionAssessment["evidenceMode"],
      limitations: DailyRecommendationCompletionAssessment["limitations"] = []
    ): DailyRecommendationCompletionAssessment => ({
      id: "00000000-0000-4000-8000-000000000701",
      snapshotId: "00000000-0000-4000-8000-000000000502",
      completionPolicyVersion: "daily-completion-v1",
      completionState: evidenceMode === "unknown"
        ? "unknown"
        : evidenceMode === "partially_observed" ? "partially_completed" : "completed",
      evidenceMode,
      criteria: [{
        criterionId: "meal_recorded",
        status: evidenceMode === "unknown" ? "unknown" : evidenceMode === "partially_observed" ? "partial" : "satisfied",
        freshness: evidenceMode === "unknown" ? "unknown" : "fresh",
        completeness: evidenceMode === "unknown" ? "unknown" : evidenceMode === "partially_observed" ? "partial" : "complete",
        observedAt: evidenceMode === "unknown" ? null : "2026-09-01T10:00:00.000Z",
        evidence: evidenceMode === "unknown" ? null : {
          ownerDomain: "nutrition",
          factType: "meal",
          factId: "00000000-0000-4000-8000-000000000702"
        },
        limitations
      }],
      reasons: evidenceMode === "unknown"
        ? ["insufficient_evidence"]
        : evidenceMode === "partially_observed"
          ? ["some_required_criteria_observed"]
          : evidenceMode === "self_reported" ? ["manual_completed"] : ["all_required_criteria_observed"],
      limitations,
      evaluatedAt: "2026-09-02T09:00:00.000Z",
      evidenceChecksum: "c".repeat(64)
    });
    const readCompletion = vi.fn().mockResolvedValue(completion("observed"));
    const workingWeightProposal = {
      programId: "00000000-0000-4000-8000-000000000145",
      programLockVersion: 1,
      programVersionId: "00000000-0000-4000-8000-000000000146",
      workoutPosition: 1,
      prescriptionPosition: 1,
      exerciseId: "00000000-0000-4000-8000-000000000147",
      exerciseVersionId: "00000000-0000-4000-8000-000000000148",
      exerciseLabel: "Press",
      currentTargetWeightKg: 50,
      suggestedTargetWeightKg: 52.5,
      evidenceSessionId: "00000000-0000-4000-8000-000000000149",
      evidenceSessionIds: ["00000000-0000-4000-8000-000000000149", "00000000-0000-4000-8000-000000000150"],
      localDate: "2026-09-02",
      assessmentEvidenceChecksum: "a".repeat(64),
      evidenceRevision: "b".repeat(64)
    };
    const applyConfirmedWorkingWeight = vi.fn().mockResolvedValue({
      status: "applied", changeId: "00000000-0000-4000-8000-000000000151",
      programId: workingWeightProposal.programId,
      appliedVersionId: "00000000-0000-4000-8000-000000000152"
    });
    const availableDailyAssessment: DailyAssessmentResult = {
      state: "available",
      snapshotId: "00000000-0000-4000-8000-000000000501",
      localDate: "2026-09-02",
      timezone: "Europe/Moscow",
      status: "caution",
      usedFacts: {
        recoveryObservationIds: [],
        recoveryAssessmentIds: [],
        workoutSessionIds: [],
        externalActivityIds: [],
        mealIds: [],
        weightMeasurementIds: [],
        activeTrainingProgramVersionId: null,
        dailyContextNoteIds: [],
        coveragePolicyVersion: "profile-data-coverage-v1",
        coverageReadiness: {
          sleep: "partial",
          hrv: "partial",
          restingHeartRate: "partial",
          bodyBattery: "partial",
          training: "good",
          weight: "partial",
          nutrition: "partial"
        },
        summary: {
          recoveryRiskLevel: "moderate",
          recoveryHardStop: false,
          sleepMinutes: 453,
          hrvMs: 55,
          hrvBaselineMs: 52,
          restingHeartRateBpm: 48,
          restingHeartRateBaselineBpm: 52,
          bodyBattery: 91,
          bodyBatteryMin: null,
          bodyBatteryMax: 91,
          recentWorkoutCount: 1,
          recentExternalActivityCount: 0,
          recentTrainingLoad: null,
          nutritionCompleteness: "partial",
          mealCount: 1,
          caloriesKcal: 375,
          proteinG: 21,
          latestWeightKg: 77.1
        }
      },
      missingImportantData: ["training_program"],
      reasons: ["recent_training_load", "partial_nutrition"],
      recommendedAction: {
        type: "complete_nutrition_record",
        text: "Record the next meal after eating.",
        trainingProgramVersionId: null
      },
      alternatives: [],
      limitations: ["not_medical_advice", "nutrition_records_may_be_incomplete"],
      confidence: 0.72,
      policyVersion: "daily-assessment-v3",
      personalBaseline: {
        policyKey: "balanced",
        policyVersion: "personal-baseline-v2",
        status: "partial",
        summary: "HRV is below the recent personal range.",
        comparisons: [
          { metric: "sleep_minutes", availability: "insufficient_history", position: null, severity: null, eligibleDayCount: 0, method: null },
          { metric: "hrv_rmssd", availability: "available", position: "below_usual", severity: "notable", eligibleDayCount: 14, method: "median_mad" },
          { metric: "resting_heart_rate", availability: "available", position: "within_usual", severity: "usual", eligibleDayCount: 14, method: "median_mad" },
          { metric: "body_battery", availability: "insufficient_history", position: null, severity: null, eligibleDayCount: 0, method: null },
          { metric: "body_battery_min", availability: "insufficient_history", position: null, severity: null, eligibleDayCount: 0, method: null },
          { metric: "body_battery_max", availability: "insufficient_history", position: null, severity: null, eligibleDayCount: 0, method: null },
          { metric: "training_load", availability: "incompatible", position: null, severity: null, eligibleDayCount: 0, method: null },
          { metric: "steps", availability: "available", position: "above_usual", severity: "notable", eligibleDayCount: 18, method: "median_mad" }
        ]
      },
      movement: {
        status: "available",
        summary: "Ты уже прошёл больше своего обычного полного дня.",
        current: {
          role: "partial_day",
          steps: 12_345,
          asOf: "2026-09-02T09:15:00.000Z",
          position: "above_full_day_usual",
          severity: "notable"
        }
      },
      evidenceChecksum: "a".repeat(64),
      createdAt: "2026-09-02T09:00:00.000Z"
    };
    const previousRecommendation = {
      snapshotId: "00000000-0000-4000-8000-000000000502",
      localDate: "2026-09-01",
      recommendedAction: {
        type: "complete_nutrition_record" as const,
        text: "Record the next meal after eating.",
        trainingProgramVersionId: null,
        completion: {
          aggregation: "all_of" as const,
          criteria: [{
            id: "meal_recorded",
            type: "meal_recorded" as const,
            role: "required" as const,
            ownerDomain: "nutrition" as const,
            observationWindow: "after_recommendation_on_local_date" as const,
            targetValue: null,
            trainingProgramVersionId: null
          }]
        }
      }
    };
    const readCoachContext = vi.fn<() => Promise<DailyAssessmentCoachContext>>(async () => ({
      assessment: await readDailyAssessment(),
      previousRecommendation
    }));
    registerMcpRoutes({
      fastify: authorizedFastify,
      issuer: "https://identity.example.test",
      resource: "https://api.example.test/api/mcp",
      authorizer: new McpAuthorizer(
        "https://identity.example.test",
        "https://unused.test/jwks",
        "https://api.example.test/api/mcp",
        {
          resolveAuthorizedPersons: async () => [{
            personId: "00000000-0000-4000-8000-000000000001",
            roles: ["owner"]
          }]
        },
        createLocalJWKSet({
          keys: [{ ...jwk, kid: "coach-policy-v1", use: "sig" }]
        })
      ),
      personContext: new RequestPersonContext(),
      services: {
        weights: {
          list: async () => result("list_weight_measurements"),
          create: createWeight,
          correct: async () => created("measurement", "correct_weight_measurement")
        },
        bodyMeasurements: {
          list: async () => result("list_body_measurements"),
          create: async () => created("session", "record_body_measurements"),
          correct: async () => created("session", "correct_body_measurements")
        },
        nutrition: {
          listMeals: async () => result("list_meals"),
          createMeal: async () => created("meal", "record_meal"),
          correctMeal
        },
        training: {
          findActiveProgram: async () => result("get_active_training_program"),
          listWorkoutSessions: async () => ({ items: [] }),
          createWorkoutSession: async () => ({ session: result("record_workout_session") }),
          correctWorkoutSession: async () => ({ session: result("correct_workout_session") })
        },
        recovery: {
          listObservations: async () => result("list_recovery_observations"),
          createObservation: async () => created("observation", "record_recovery_observation"),
          correctObservation: async () => created("observation", "correct_recovery_observation")
        },
        currentRecoveryContext: {
          read: async () => ({
            state: "available",
            policyVersion: "connected-recovery-freshness-v2",
            calculatedAt: "2026-09-02T09:00:00.000Z",
            localDate: "2026-09-02",
            timezone: "Europe/Moscow",
            syncState: "fresh_success",
            targetDateDelivery: "supported_facts_present",
            checkedAt: "2026-09-02T08:59:00.000Z",
            metricDelivery: confirmedAbsentRecoveryMetrics.map((item) => item.metric === "hrv_rmssd"
              ? { ...item, state: "confirmed_present" }
              : item),
            observations: { items: [{
              ...safeCurrentRecoveryObservation,
              localDate: "2026-09-02",
              timezone: "Europe/Moscow",
              detail: { type: "metric", metric: "hrv_rmssd", value: 48, unit: "ms" }
            }] }
          })
        },
        dailyContextNotes: {
          list: async () => result("list_daily_context_notes"),
          create: async () => created("note", "record_daily_context_note"),
          correct: async () => created("note", "correct_daily_context_note")
        },
        dailyProjection: {
          projection: async () => result("get_daily_projection")
        },
        personFactTimeline: {
          read: async () => ({ from: "2026-09-02", to: "2026-09-02", timezone: "Europe/Moscow",
            scope: "current_recorded_facts_only", items: [] })
        },
        dailyAssessment: {
          read: readDailyAssessment,
          readCoachContext,
          readTrainingProgression: async () => ({
            state: "unavailable", reason: "recovery_not_ready",
            localDate: "2026-09-02", programVersionId: null,
            workoutPosition: null, workoutName: null, items: []
          }),
          readWorkingWeightProposals: async () => ({
            state: "available", reason: "ready", localDate: "2026-09-02",
            items: [workingWeightProposal]
          }),
          applyConfirmedWorkingWeight,
          readCompletion,
          updatePreferences,
          recordFeedback
        },
        dailyDecisionContext: {
          read: async () => ({ state: "timezone_required", timezone: null })
        }
      } as unknown as Parameters<typeof registerMcpRoutes>[0]["services"]
    });
    const sourceReference = {
      channel: "manual",
      externalSystem: null,
      externalRecordId: null,
      occurredAt: null
    };
    const weight = {
      measuredAt: "2026-09-02T06:00:00.000Z",
      timezone: "Europe/Moscow",
      weightKg: 77.1,
      sourceReference,
      dedupeKey: "coach-policy-weight"
    };
    const body = {
      measuredAt: "2026-09-02T06:01:00.000Z",
      timezone: "Europe/Moscow",
      values: [{ metric: "waist", value: 82, unit: "cm" }],
      sourceReference,
      dedupeKey: "coach-policy-body"
    };
    const meal = {
      occurredAt: "2026-09-02T07:00:00.000Z",
      timezone: "Europe/Moscow",
      kind: "breakfast",
      items: [{
        label: "Яйца",
        amountKind: "quantified",
        quantity: 2,
        unit: "piece",
        nutrients: { caloriesKcal: 156, proteinG: 12.6, fatG: 10.6, carbsG: 1.2 }
      }],
      sourceReference,
      dedupeKey: "coach-policy-meal"
    };
    const workout = {
      occurredAt: "2026-09-02T09:00:00.000Z",
      timezone: "Europe/Moscow",
      programVersionId: null,
      workoutName: "Workout A",
      feeling: null,
      note: null,
      exercises: [{
        exerciseVersionId: "00000000-0000-4000-8000-000000000301",
        loadBasis: "external_weight",
        feeling: null,
        note: null,
        sets: [{ reps: 10 }]
      }],
      sourceReference,
      dedupeKey: "coach-policy-workout",
      confidence: 1
    };
    const recovery = {
      kind: "metric",
      localDate: "2026-09-02",
      timezone: "Europe/Moscow",
      dedupeKey: "coach-policy-recovery",
      detail: { type: "metric", metric: "hrv_rmssd", value: 48, unit: "ms" }
    };
    const note = {
      localDate: "2026-09-02",
      timezone: "Europe/Moscow",
      text: "Busy work day",
      sourceReference,
      dedupeKey: "coach-policy-note"
    };
    const id = "00000000-0000-4000-8000-000000000401";
    const mealCorrection = {
      id,
      ...meal,
      dedupeKey: "coach-policy-meal-correction",
      reason: "Correction"
    };
    const cases = [
      ["list_weight_measurements", {}, "list_weight_measurements"],
      ["record_weight_measurement", weight, "record_weight_measurement"],
      ["correct_weight_measurement", { id, ...weight, dedupeKey: "coach-policy-weight-correction", reason: "Correction" }, "correct_weight_measurement"],
      ["list_body_measurements", {}, "list_body_measurements"],
      ["record_body_measurements", body, "record_body_measurements"],
      ["correct_body_measurements", { id, ...body, dedupeKey: "coach-policy-body-correction", reason: "Correction" }, "correct_body_measurements"],
      ["list_meals", { localDate: "2026-09-02" }, "list_meals"],
      ["record_meal", meal, "record_meal"],
      ["correct_meal", mealCorrection, "correct_meal"],
      ["get_active_training_program", {}, "get_active_training_program"],
      ["list_workout_sessions", { localDate: "2026-09-02" }, "list_workout_sessions"],
      ["record_workout_session", workout, "record_workout_session"],
      ["correct_workout_session", { id, ...workout, dedupeKey: "coach-policy-workout-correction", correctionReason: "Correction" }, "correct_workout_session"],
      ["list_recovery_observations", { localDate: "2026-09-02" }, "list_recovery_observations"],
      ["list_recovery_observations", { metric: "garmin_post_activity_recovery_time" }, "list_recovery_observations"],
      ["get_current_recovery_context", {}, "supported_facts_present"],
      ["record_recovery_observation", recovery, "record_recovery_observation"],
      ["correct_recovery_observation", { id, ...recovery, dedupeKey: "coach-policy-recovery-correction", reason: "Correction" }, "correct_recovery_observation"],
      ["list_daily_context_notes", { localDate: "2026-09-02" }, "list_daily_context_notes"],
      ["record_daily_context_note", note, "record_daily_context_note"],
      ["correct_daily_context_note", { id, ...note, dedupeKey: "coach-policy-note-correction", reason: "Correction" }, "correct_daily_context_note"],
      ["set_current_timezone", { timezone: "Europe/Belgrade" }, "Europe/Belgrade"],
      ["get_daily_assessment", {}, "timezone_required"],
      ["get_daily_decision_context", {}, "timezone_required"],
      ["get_training_progression", {}, "recovery_not_ready"],
      ["get_working_weight_proposals", {}, "available"],
      ["apply_confirmed_working_weight", {
        requestId: "00000000-0000-4000-8000-000000000153",
        confirmed: true, proposal: workingWeightProposal
      }, "applied"],
      ["apply_confirmed_working_weight", {
        requestId: "00000000-0000-4000-8000-000000000162",
        confirmed: true, proposal: { ...workingWeightProposal,
          evidenceSessionIds: [workingWeightProposal.evidenceSessionIds[0]] }
      }, "applied"],
      ["record_daily_recommendation_feedback", {
        snapshotId: "00000000-0000-4000-8000-000000000501",
        status: "completed",
        comment: "Сделано без проблем",
        idempotencyKey: "coach-feedback-completed"
      }, "completed"],
      ["get_daily_projection", { localDate: "2026-09-02", timezone: "Europe/Moscow" }, "get_daily_projection"],
      ["get_person_fact_timeline", { from: "2026-09-02", to: "2026-09-02", timezone: "Europe/Moscow" }, "current_recorded_facts_only"]
    ] as const;

    const successfulContent = new Map<string, string>();

    try {
      for (const [index, [name, args, marker]] of cases.entries()) {
        const response = await authorizedFastify.inject({
          method: "POST",
          url: "/mcp",
          headers: {
            accept: "application/json, text/event-stream",
            authorization: `Bearer ${token}`
          },
          payload: {
            jsonrpc: "2.0",
            id: 200 + index,
            method: "tools/call",
            params: { name, arguments: args }
          }
        });
        const toolResult = response.json().result;
        successfulContent.set(name, toolResult.content[0].text);
        expect(toolResult.isError, name).not.toBe(true);
        if (name !== "get_daily_projection" && name !== "get_person_fact_timeline") {
          expect(toolResult.content[0].text, name).toContain(MCP_COACH_REPLY_POLICY);
        }
        if (name === "get_current_recovery_context" || name === "get_daily_assessment" || name === "get_daily_decision_context") {
          expect(toolResult.content[0].text, name).toContain(
            "Never require Garmin Training Readiness or Recovery Time screenshots"
          );
        }
        if (name !== "get_daily_projection" && name !== "get_person_fact_timeline") {
          expect(toolResult.content[0].text, name).toContain(MCP_COACH_FINAL_RESPONSE_REQUIREMENT);
          expect(toolResult.content[0].text, name).toMatch(
            /CONTEXTUAL FINAL REPLY:[\s\S]*invent a cause of failure\.$/u
          );
        }
        if (name === "set_current_timezone") {
          expect(toolResult.structuredContent, name).toMatchObject({ timezone: marker });
          expect(toolResult.content[0].text, name).toContain(
            "Retry a date-dependent read when useful"
          );
        } else if (name === "get_current_recovery_context") {
          expect(toolResult.content[0].text).toContain("Interpret availability silently");
          expect(toolResult.content[0].text).toContain("With partial observations");
          expect(toolResult.content[0].text).toContain("Сегодняшний сон пока не вижу");
          expect(toolResult.content[0].text).not.toContain("say the latest synchronization failed");
          expect(toolResult.content[0].text).not.toContain("say only that delivery for today");
          expect(toolResult.structuredContent, name).toMatchObject({
            syncState: "fresh_success",
            targetDateDelivery: marker
          });
          expect(toolResult.content[0].text, name).toContain(
            "Never promise to check again later unless an automation was actually created"
          );
          expect(toolResult.content[0].text, name).toContain(
            "previously saved local value whose freshness has not yet been confirmed"
          );
          expect(toolResult.content[0].text, name).toContain(
            "do not infer whether reconnect, migration, or another delivery transition caused"
          );
          expect(toolResult.content[0].text, name).toContain(
            "Never call it a final, complete, or end-of-day total"
          );
          expect(toolResult.structuredContent.observations.items).toMatchObject([{
            detail: { metric: "hrv_rmssd", value: 48, unit: "ms" }
          }]);
          expect(JSON.stringify(toolResult.structuredContent)).not.toMatch(/Training Readiness|Recovery Time/u);
          expectNoCurrentRecoveryIdentity(toolResult.structuredContent);
        } else if (name === "get_daily_assessment") {
          expect(toolResult.structuredContent, name).toEqual({
            state: "timezone_required",
            timezone: null
          });
          expect(toolResult.content[0].text, name).toContain(
            "legacy API-owned recommendation snapshot"
          );
        } else if (name === "get_daily_decision_context") {
          expect(toolResult.structuredContent, name).toEqual({ state: "timezone_required", timezone: null });
          expect(toolResult.content[0].text, name).toContain("You decide whether and how to recommend training");
          expect(toolResult.content[0].text, name).toContain("not an exclusive menu");
          expect(toolResult.content[0].text, name).toContain("not a recommendation or permission");
        } else if (name === "record_daily_recommendation_feedback") {
          expect(toolResult.structuredContent, name).toMatchObject({ status: marker });
          expect(toolResult.content[0].text, name).toContain(
            "feedback evidence only"
          );
        } else if (name === "get_daily_projection") {
          expect(toolResult.structuredContent, name).toMatchObject({ marker });
          expect(toolResult.content[0].text, name).toContain(
            "FACTUAL-ONLY DAILY PROJECTION"
          );
        } else if (name === "get_person_fact_timeline") {
          expect(toolResult.structuredContent, name).toMatchObject({ scope: marker, items: [] });
          expect(toolResult.content[0].text, name).toContain("FACTUAL-ONLY PERSON HISTORY");
          expect(toolResult.content[0].text, name).not.toContain(MCP_COACH_FINAL_RESPONSE_REQUIREMENT);
        } else if (name === "get_active_training_program") {
          expect(toolResult.structuredContent, name).toMatchObject({
            status: "active",
            program: { marker }
          });
        } else if (name === "get_training_progression") {
          expect(toolResult.structuredContent, name).toMatchObject({
            state: "unavailable", reason: marker, items: []
          });
        } else if (name === "get_working_weight_proposals") {
          expect(toolResult.structuredContent, name).toMatchObject({
            state: marker, items: [{ suggestedTargetWeightKg: 52.5 }]
          });
        } else if (name === "apply_confirmed_working_weight") {
          expect(toolResult.structuredContent, name).toMatchObject({ status: marker,
            appliedVersionId: "00000000-0000-4000-8000-000000000152" });
          expect(toolResult.content[0].text, name).toContain("typed result verifies");
          expect(applyConfirmedWorkingWeight).toHaveBeenLastCalledWith(args);
        } else if (name === "list_workout_sessions") {
          expect(toolResult.structuredContent).toEqual({ items: [] });
        } else if (name === "correct_meal") {
          expect(toolResult.structuredContent).toMatchObject({
            id: "00000000-0000-4000-8000-000000000204"
          });
          expect(JSON.parse(toolResult.content[1].text)).toEqual(toolResult.structuredContent);
        } else if (/^(record|correct)_/u.test(name)) {
          expect(toolResult.structuredContent, name).toMatchObject(name === "record_meal"
            ? { id: "00000000-0000-4000-8000-000000000204" } : { dedupeKey: marker });
        } else {
          expect(toolResult.structuredContent, name).toMatchObject({ marker });
        }
        expect(JSON.parse(toolResult.content[1].text), name).toEqual(toolResult.structuredContent);
      }

      const unconfirmedWrite = await authorizedFastify.inject({
        method: "POST", url: "/mcp",
        headers: { accept: "application/json, text/event-stream", authorization: `Bearer ${token}` },
        payload: { jsonrpc: "2.0", id: 299, method: "tools/call", params: {
          name: "apply_confirmed_working_weight",
          arguments: { requestId: "00000000-0000-4000-8000-000000000154",
            confirmed: false, proposal: workingWeightProposal }
        } }
      });
      expect(unconfirmedWrite.json().result.isError).toBe(true);
      expect(applyConfirmedWorkingWeight).toHaveBeenCalledTimes(2);

      for (const name of [
        "record_weight_measurement",
        "record_meal",
        "record_recovery_observation",
        "list_recovery_observations"
      ]) {
        expect(successfulContent.get(name), `morning flow: ${name}`).toMatch(
          /CONTEXTUAL FINAL REPLY:[\s\S]*A brief acknowledgement can be a complete answer[\s\S]*invent a cause of failure\.$/u
        );
      }
      expect(createWeight).toHaveBeenCalledWith(weight);
      expect(updatePreferences).toHaveBeenCalledWith({ timezone: "Europe/Belgrade" });
      expect(recordFeedback).toHaveBeenCalledWith({
        snapshotId: "00000000-0000-4000-8000-000000000501",
        status: "completed",
        comment: "Сделано без проблем",
        idempotencyKey: "coach-feedback-completed"
      });
      const readOnlyToken = await new SignJWT({
        client_id: "chatgpt-runtime",
        scope: MCP_READ_SCOPE
      })
        .setProtectedHeader({ alg: "ES256", kid: "coach-policy-v1" })
        .setIssuer("https://identity.example.test")
        .setSubject("identity-account-1")
        .setAudience("https://api.example.test/api/mcp")
        .setIssuedAt()
        .setExpirationTime("10m")
        .sign(pair.privateKey);
      const deniedTimezoneWrite = await authorizedFastify.inject({
        method: "POST",
        url: "/mcp",
        headers: {
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${readOnlyToken}`
        },
        payload: {
          jsonrpc: "2.0",
          id: "timezone-read-only-denied",
          method: "tools/call",
          params: {
            name: "set_current_timezone",
            arguments: { timezone: "Europe/Belgrade" }
          }
        }
      });
      expect(deniedTimezoneWrite.json().result).toMatchObject({
        isError: true,
        _meta: {
          "mcp/www_authenticate": [expect.stringContaining(
            'scope="person-timezone:write", error="insufficient_scope"'
          )]
        }
      });
      expect(updatePreferences).toHaveBeenCalledTimes(1);
      const deniedFeedbackWrite = await authorizedFastify.inject({
        method: "POST",
        url: "/mcp",
        headers: {
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${readOnlyToken}`
        },
        payload: {
          jsonrpc: "2.0",
          id: "feedback-read-only-denied",
          method: "tools/call",
          params: {
            name: "record_daily_recommendation_feedback",
            arguments: {
              snapshotId: "00000000-0000-4000-8000-000000000501",
              status: "completed",
              idempotencyKey: "feedback-read-only-denied"
            }
          }
        }
      });
      expect(deniedFeedbackWrite.json().result).toMatchObject({
        isError: true,
        _meta: {
          "mcp/www_authenticate": [expect.stringContaining(
            'scope="daily-recommendation-feedback:write", error="insufficient_scope"'
          )]
        }
      });
      expect(recordFeedback).toHaveBeenCalledTimes(1);
      expect(readDailyAssessment).toHaveBeenCalledTimes(1);
      expect(successfulContent.get("record_weight_measurement")).toContain(
        "typed result verifies the write"
      );
      expect(successfulContent.get("list_meals")).toContain(
        "select the current matching Meal from this result"
      );
      expect(successfulContent.get("list_meals")).toContain(
        "the current facts do not already contain it"
      );
      expect(successfulContent.get("list_meals")).toContain(
        "must not reapply that correction"
      );
      expect(successfulContent.get("correct_meal")).toContain(
        "returned structured Meal is the canonical transaction result and sufficient typed verification"
      );
      expect(successfulContent.get("correct_meal")).toContain(
        "Do not call list_meals solely to prove that this correction succeeded"
      );
      for (const name of ["list_meals", "record_meal", "correct_meal"]) {
        expectCurrentMealRegistrationPolicy(successfulContent.get(name)!);
      }
      for (const name of ["record_meal", "correct_meal"]) {
        expect(successfulContent.get(name)).toContain(
          "Call get_daily_projection for the saved Meal's localDate and applicable timezone before the final reply"
        );
        expect(successfulContent.get(name)).toContain(
          "Meal capture and correction, which require updated daily nutrition totals"
        );
      }

      const callMealCorrection = async (
        rpcId: string,
        arguments_: Record<string, unknown>
      ) => (await authorizedFastify.inject({
        method: "POST",
        url: "/mcp",
        headers: {
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${token}`
        },
        payload: {
          jsonrpc: "2.0",
          id: rpcId,
          method: "tools/call",
          params: { name: "correct_meal", arguments: arguments_ }
        }
      })).json().result;

      const invalidCorrection = await callMealCorrection(
        "invalid-meal-correction",
        {
          ...mealCorrection,
          dedupeKey: "coach-policy-meal-correction-invalid",
          items: [{
            label: "Meal",
            nutrients: {
              caloriesKcal: -100,
              proteinG: null,
              fatG: null,
              carbsG: null
            }
          }]
        }
      );
      expect(invalidCorrection).toMatchObject({
        isError: true,
        structuredContent: {
          state: "not_saved",
          reason: "invalid_replacement",
          recovery: "read_current_meal_rebuild_and_retry"
        }
      });
      expect(invalidCorrection.content[0].text).toContain(
        "select the current matching Meal"
      );
      expect(invalidCorrection.content[0].text).toContain(
        "never claim it was saved or promise to use the unpersisted value"
      );

      for (const [reason, error] of [
        ["conflict", new ConflictError("Meal was already superseded")],
        ["not-found", new NotFoundError("Meal was not found")]
      ] as const) {
        correctMeal.mockRejectedValueOnce(error);
        const staleCorrection = await callMealCorrection(
          `stale-meal-correction-${reason}`,
          {
            ...mealCorrection,
            dedupeKey: `coach-policy-meal-correction-${reason}`
          }
        );
        expect(staleCorrection).toMatchObject({
          isError: true,
          structuredContent: {
            state: "not_saved",
            reason: "stale_or_missing_target",
            recovery: "read_current_meal_rebuild_and_retry"
          }
        });
        expect(staleCorrection.content[0].text).toContain(
          "retry correct_meal once with the current id"
        );
      }

      correctMeal.mockRejectedValueOnce(new Error("temporary database failure"));
      const retryableCorrection = await callMealCorrection(
        "retryable-meal-correction",
        {
          ...mealCorrection,
          dedupeKey: "coach-policy-meal-correction-retryable"
        }
      );
      expect(retryableCorrection).toMatchObject({
        isError: true,
        structuredContent: {
          state: "unknown",
          reason: "retryable_failure",
          recovery: "read_current_meal_verify_before_retry"
        }
      });
      expect(retryableCorrection.content[0].text).toContain("before retrying");
      expect(retryableCorrection.content[0].text).toContain("matching current read-back");
      expect(retryableCorrection.content[0].text).toContain("If the read also fails");
      expect(retryableCorrection.content[0].text).not.toContain("MEAL CORRECTION NOT SAVED");

      readDailyAssessment.mockResolvedValueOnce(availableDailyAssessment);
      const directDailyAssessment = await authorizedFastify.inject({
        method: "POST",
        url: "/mcp",
        headers: {
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${token}`
        },
        payload: {
          jsonrpc: "2.0",
          id: "direct-daily-assessment-v3",
          method: "tools/call",
          params: { name: "get_daily_assessment", arguments: {} }
        }
      });
      expect(directDailyAssessment.json().result.structuredContent).toEqual(
        availableDailyAssessment
      );
      expect(directDailyAssessment.json().result.structuredContent.movement.current)
        .toMatchObject({ role: "partial_day", steps: 12_345 });
      expect(directDailyAssessment.json().result.content[0].text).toContain(
        "It is not permission or a prohibition for current advice"
      );
      expect(directDailyAssessment.json().result.content[0].text).toContain(
        "PREVIOUS RECOMMENDATION CANDIDATE"
      );
      expect(directDailyAssessment.json().result.content[0].text).toContain(
        "legacy API-owned recommendation snapshot"
      );
      expect(directDailyAssessment.json().result.content[0].text).toContain(
        previousRecommendation.snapshotId
      );

      readCoachContext.mockRejectedValueOnce(new Error("assessment read unavailable"));
      const unavailableDailyAssessment = await authorizedFastify.inject({
        method: "POST",
        url: "/mcp",
        headers: {
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${token}`
        },
        payload: {
          jsonrpc: "2.0",
          id: "unavailable-daily-assessment-garmin-policy",
          method: "tools/call",
          params: { name: "get_daily_assessment", arguments: {} }
        }
      });
      expect(unavailableDailyAssessment.json().result).toMatchObject({ isError: true });
      expect(unavailableDailyAssessment.json().result.content[0].text).toContain(
        "do not require Garmin Training Readiness or Recovery Time screenshots"
      );
      expect(unavailableDailyAssessment.json().result.content[0].text).toContain(
        "do not base guidance on unavailable or unverified facts"
      );
      expect(unavailableDailyAssessment.json().result.content[0].text).toContain(
        "one short sentence naming the unavailable information and its practical limit"
      );
      expect(unavailableDailyAssessment.json().result.content[0].text).toContain(
        "A failed read does not prove that the source lacks data"
      );
      expect(unavailableDailyAssessment.json().result.content[0].text).toContain(
        "Do not ask for a screenshot as the default response"
      );
      expect(unavailableDailyAssessment.json().result.content[0].text).toContain(
        "or checking"
      );

      readCoachContext.mockResolvedValueOnce({
        assessment: availableDailyAssessment,
        previousRecommendation: null
      });
      const dailyAssessmentWithoutPrevious = await authorizedFastify.inject({
        method: "POST",
        url: "/mcp",
        headers: {
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${token}`
        },
        payload: {
          jsonrpc: "2.0",
          id: "direct-daily-assessment-without-previous",
          method: "tools/call",
          params: { name: "get_daily_assessment", arguments: {} }
        }
      });
      expect(dailyAssessmentWithoutPrevious.json().result.structuredContent).toEqual(
        availableDailyAssessment
      );
      expect(dailyAssessmentWithoutPrevious.json().result.content[0].text).toContain(
        "NO PREVIOUS RECOMMENDATION CANDIDATE"
      );
      expect(dailyAssessmentWithoutPrevious.json().result.content[0].text).not.toContain(
        previousRecommendation.snapshotId
      );

      const callCompletion = async (rpcId: string) => (await authorizedFastify.inject({
        method: "POST",
        url: "/mcp",
        headers: {
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${token}`
        },
        payload: {
          jsonrpc: "2.0",
          id: rpcId,
          method: "tools/call",
          params: {
            name: "get_daily_recommendation_completion",
            arguments: { snapshotId: previousRecommendation.snapshotId }
          }
        }
      })).json().result;

      const observedCompletion = await callCompletion("observed-completion");
      expect(observedCompletion.content[0].text).toContain(
        "do not ask whether the user completed it"
      );
      expect(readCompletion).toHaveBeenLastCalledWith(previousRecommendation.snapshotId);

      readCompletion.mockResolvedValueOnce(completion("self_reported"));
      const selfReportedCompletion = await callCompletion("self-reported-completion");
      expect(selfReportedCompletion.content[0].text).toContain(
        "active explicit user report after append-only corrections"
      );
      expect(selfReportedCompletion.content[0].text).toContain(
        "Attribute it to the user"
      );

      readCompletion.mockResolvedValueOnce(completion("partially_observed", ["source_partial"]));
      const partialCompletion = await callCompletion("partial-completion");
      expect(partialCompletion.content[0].text).toContain(
        "Explain which criterion is confirmed and which part remains partial"
      );

      readCompletion.mockResolvedValueOnce(completion("unknown", ["source_unknown"]));
      const unknownCompletion = await callCompletion("unknown-completion");
      expect(unknownCompletion.content[0].text).toContain(
        "Unknown is neither completed nor not completed"
      );

      readCompletion.mockResolvedValueOnce(completion(
        "self_reported",
        ["self_report_conflicts_with_observation"]
      ));
      const conflictingCompletion = await callCompletion("conflicting-completion");
      expect(conflictingCompletion.content[0].text).toContain(
        "active user report and automatic observation conflict"
      );

      const compatibleDailyProjection = await authorizedFastify.inject({
        method: "POST",
        url: "/mcp",
        headers: {
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${token}`
        },
        payload: {
          jsonrpc: "2.0",
          id: "compatible-daily-projection",
          method: "tools/call",
          params: {
            name: "get_daily_projection",
            arguments: { localDate: "2026-09-02", timezone: "Europe/Moscow" }
          }
        }
      });
      expect(compatibleDailyProjection.json().result).toMatchObject({
        structuredContent: { marker: "get_daily_projection" },
        content: expect.arrayContaining([{ type: "text", text: expect.stringContaining("FACTUAL-ONLY DAILY PROJECTION") }])
      });
      expect(compatibleDailyProjection.json().result.content[0].text).not.toContain(availableDailyAssessment.snapshotId);

      const historicalDailyProjection = await authorizedFastify.inject({
        method: "POST",
        url: "/mcp",
        headers: {
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${token}`
        },
        payload: {
          jsonrpc: "2.0",
          id: "historical-daily-projection",
          method: "tools/call",
          params: {
            name: "get_daily_projection",
            arguments: { localDate: "2026-09-01", timezone: "Europe/Moscow" }
          }
        }
      });
      expect(historicalDailyProjection.json().result.structuredContent).toEqual({
        marker: "get_daily_projection"
      });
      expect(historicalDailyProjection.json().result.content[0].text).not.toContain(
        availableDailyAssessment.snapshotId
      );
      expect(historicalDailyProjection.json().result.content[0].text).toContain(
        "FACTUAL-ONLY DAILY PROJECTION"
      );
      expect(historicalDailyProjection.json().result.content[0].text).not.toContain(
        MCP_COACH_FINAL_RESPONSE_REQUIREMENT
      );
      expect(historicalDailyProjection.json().result.content[0].text).not.toContain(
        "safest useful next action"
      );

      const projectionWithoutAssessment = await authorizedFastify.inject({
        method: "POST",
        url: "/mcp",
        headers: {
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${token}`
        },
        payload: {
          jsonrpc: "2.0",
          id: "projection-without-assessment",
          method: "tools/call",
          params: {
            name: "get_daily_projection",
            arguments: { localDate: "2026-09-02", timezone: "Europe/Moscow" }
          }
        }
      });
      expect(projectionWithoutAssessment.json().result).toMatchObject({
        structuredContent: { marker: "get_daily_projection" },
        content: expect.arrayContaining([{ type: "text", text: expect.stringContaining("FACTUAL-ONLY DAILY PROJECTION") }])
      });
      expect(projectionWithoutAssessment.json().result.isError).not.toBe(true);
      expect(projectionWithoutAssessment.json().result.content[0].text).toContain(
        "choose relevant facts and observations"
      );
      expect(projectionWithoutAssessment.json().result.content[0].text).not.toContain(
        MCP_COACH_FINAL_RESPONSE_REQUIREMENT
      );
      expect(projectionWithoutAssessment.json().result.content[0].text).not.toContain(
        "safest useful next action"
      );

      readDailyAssessment.mockRejectedValueOnce(new Error("assessment unavailable"));
      const failedDailyAssessment = await authorizedFastify.inject({
        method: "POST",
        url: "/mcp",
        headers: {
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${token}`
        },
        payload: {
          jsonrpc: "2.0",
          id: "daily-assessment-failure",
          method: "tools/call",
          params: { name: "get_daily_assessment", arguments: {} }
        }
      });
      expect(failedDailyAssessment.json().result).toMatchObject({
        isError: true,
        content: expect.arrayContaining([{ type: "text", text: expect.stringContaining("could not be retrieved") }])
      });
      expect(failedDailyAssessment.json().result.structuredContent).toBeUndefined();
      for (const weightKg of ["77.1", 77.1234, 0.499, 700.001]) {
        const invalidResponse = await authorizedFastify.inject({
          method: "POST",
          url: "/mcp",
          headers: {
            accept: "application/json, text/event-stream",
            authorization: `Bearer ${token}`
          },
          payload: {
            jsonrpc: "2.0",
            id: `invalid-weight-${weightKg}`,
            method: "tools/call",
            params: {
              name: "record_weight_measurement",
              arguments: { ...weight, weightKg }
            }
          }
        });
        expect(invalidResponse.json().result.isError, String(weightKg)).toBe(true);
      }
      expect(createWeight).toHaveBeenCalledOnce();
    } finally {
      await authorizedFastify.close();
    }
  }, 30_000);

  it("dispatches the new typed writer lifecycle through the authorized MCP adapter", async () => {
    const authorizedFastify = Fastify();
    const pair = await generateKeyPair("ES256");
    const jwk = await exportJWK(pair.publicKey);
    const token = await new SignJWT({
      client_id: "chatgpt-runtime",
      scope: [
        MCP_READ_SCOPE,
        MCP_DAILY_CONTEXT_NOTE_WRITE_SCOPE,
        MCP_MEAL_WRITE_SCOPE,
        MCP_RECOVERY_WRITE_SCOPE
      ].join(" ")
    })
      .setProtectedHeader({ alg: "ES256", kid: "writer-v1" })
      .setIssuer("https://identity.example.test")
      .setSubject("identity-account-1")
      .setAudience("https://api.example.test/api/mcp")
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(pair.privateKey);
    const findActiveProgram = vi.fn()
      .mockResolvedValueOnce({ id: "active-program" })
      .mockRejectedValueOnce(new NotFoundError("Active TrainingProgram was not found"))
      .mockRejectedValueOnce(new Error("Training repository unavailable"));
    const create = vi.fn().mockResolvedValue({
      created: true,
      note: completeSyntheticFact("note", { id: "00000000-0000-4000-8000-000000000201" })
    });
    const correct = vi.fn().mockResolvedValue({
      created: true,
      note: completeSyntheticFact("note", { id: "00000000-0000-4000-8000-000000000202" })
    });
    const listNotes = vi.fn().mockResolvedValue({ items: [] });
    const projection = vi.fn().mockResolvedValue({
      localDate: "2026-09-02",
      timezone: "Europe/Moscow",
      asOf: "2026-09-02T12:00:00.000Z",
      snapshot: {}
    });
    const originalMeal = {
      id: "00000000-0000-4000-8000-000000000203",
      description: "Ужин",
      items: [
        {
          label: "Стейк лосося",
          amountKind: "estimated",
          quantity: 220,
          unit: "g",
          amountDescription: "оценка по фото",
          estimateMethod: "photo",
          amountConfidence: 0.75,
          nutrients: { caloriesKcal: 455, proteinG: 48, fatG: 28, carbsG: 0 }
        },
        {
          label: "Красное вино",
          amountKind: "quantified",
          quantity: 150,
          unit: "ml",
          amountDescription: null,
          estimateMethod: null,
          amountConfidence: null,
          nutrients: { caloriesKcal: 125, proteinG: 0, fatG: 0, carbsG: 4 }
        }
      ]
    };
    const correctedMeal = completeSyntheticMeal({
      ...originalMeal,
      id: "00000000-0000-4000-8000-000000000204",
      supersedesId: originalMeal.id,
      items: [{
        ...originalMeal.items[0],
        amountKind: "quantified",
        quantity: 200,
        unit: "g",
        amountDescription: null,
        estimateMethod: null,
        amountConfidence: null,
        nutrients: { caloriesKcal: 414, proteinG: 44, fatG: 25.5, carbsG: 0 }
      }]
    });
    const photoMeal = {
      id: "00000000-0000-4000-8000-000000000205",
      description: "Ужин по фото",
      items: [
        { label: "Картофельное пюре", quantity: 220, unit: "g", caloriesKcal: 240, proteinG: 4, fatG: 8, carbsG: 38, confidence: 0.7 },
        { label: "Мясо", quantity: 170, unit: "g", caloriesKcal: 330, proteinG: 34, fatG: 20, carbsG: 3, confidence: 0.55 },
        { label: "Зелёный горошек", quantity: 90, unit: "g", caloriesKcal: 72, proteinG: 4.5, fatG: 0.4, carbsG: 12.5, confidence: 0.75 },
        { label: "Огурцы", quantity: 80, unit: "g", caloriesKcal: 12, proteinG: 0.5, fatG: 0.1, carbsG: 2.4, confidence: 0.75 },
        { label: "Помидоры", quantity: 80, unit: "g", caloriesKcal: 14, proteinG: 0.7, fatG: 0.2, carbsG: 3, confidence: 0.75 }
      ].map((item) => ({
        label: item.label,
        amountKind: "estimated",
        quantity: item.quantity,
        unit: item.unit,
        amountDescription: "оценка по фото",
        estimateMethod: "photo",
        amountConfidence: item.confidence,
        nutrients: {
          caloriesKcal: item.caloriesKcal,
          proteinG: item.proteinG,
          fatG: item.fatG,
          carbsG: item.carbsG
        }
      }))
    };
    const createMeal = vi.fn()
      .mockResolvedValueOnce({ created: true, meal: completeSyntheticMeal(originalMeal) })
      .mockResolvedValueOnce({ created: true, meal: completeSyntheticMeal(originalMeal) })
      .mockResolvedValueOnce({ created: true, meal: completeSyntheticMeal(photoMeal) })
      .mockResolvedValueOnce({ created: true, meal: completeSyntheticMeal(originalMeal) });
    const correctMeal = vi.fn().mockResolvedValue({ created: true, meal: correctedMeal });
    const listMeals = vi.fn()
      .mockResolvedValueOnce({ items: [originalMeal], nextCursor: null })
      .mockResolvedValueOnce({ items: [correctedMeal], nextCursor: null })
      .mockResolvedValueOnce({ items: [photoMeal], nextCursor: null });
    const recoveryObservations: RecoveryObservation[] = [];
    const createObservation = vi.fn(async (input: CreateRecoveryObservation) => {
      const observation = {
        id: `00000000-0000-4000-8000-${String(300 + recoveryObservations.length).padStart(12, "0")}`,
        personId: "00000000-0000-4000-8000-000000000001",
        localDate: input.localDate ?? "2026-08-31",
        temporalPrecision: input.temporalPrecision ?? "local_date",
        supersedesId: null,
        correctionReason: null,
        createdAt: "2026-08-31T09:00:00.000Z",
        ...input,
        sourceReference: { ...completeSyntheticFact("recovery").sourceReference, ...input.sourceReference }
      } as RecoveryObservation;
      recoveryObservations.push(observation);
      return { created: true, observation };
    });
    const listObservations = vi.fn(async (query: ListRecoveryObservationsQuery) => ({
      items: recoveryObservations.filter((observation) =>
        query.localDate === undefined || observation.localDate === query.localDate
      ),
      nextCursor: null
    }));
    registerMcpRoutes({
      fastify: authorizedFastify,
      issuer: "https://identity.example.test",
      resource: "https://api.example.test/api/mcp",
      authorizer: new McpAuthorizer(
        "https://identity.example.test",
        "https://unused.test/jwks",
        "https://api.example.test/api/mcp",
        {
          resolveAuthorizedPersons: async () => [{
            personId: "00000000-0000-4000-8000-000000000001",
            roles: ["owner"]
          }]
        },
        createLocalJWKSet({
          keys: [{ ...jwk, kid: "writer-v1", use: "sig" }]
        })
      ),
      personContext: new RequestPersonContext(),
      services: {
        ...unavailableServices,
        training: { ...unavailableServices.training, findActiveProgram },
        dailyContextNotes: {
          ...unavailableServices.dailyContextNotes,
          list: listNotes,
          create,
          correct
        },
        dailyProjection: { projection },
        nutrition: { listMeals, createMeal, correctMeal },
        recovery: {
          ...unavailableServices.recovery,
          listObservations,
          createObservation
        }
      }
    });

    const call = async (id: number, name: string, args: Record<string, unknown>) =>
      authorizedFastify.inject({
        method: "POST",
        url: "/mcp",
        headers: {
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${token}`
        },
        payload: {
          jsonrpc: "2.0",
          id,
          method: "tools/call",
          params: { name, arguments: args }
        }
      });
    const note = {
      localDate: "2026-08-26",
      timezone: "Europe/Moscow",
      text: "Early bedtime.",
      sourceReference: {
        channel: "manual",
        externalSystem: null,
        externalRecordId: null,
        occurredAt: null
      },
      dedupeKey: "chatgpt:daily-note:2026-08-26"
    };
    const dinner = {
      occurredAt: "2026-08-30T16:05:00.000Z",
      timezone: "Europe/Moscow",
      kind: "dinner",
      description: "Стейк лосося и 150 мл красного вина",
      items: originalMeal.items,
      dedupeKey: "chatgpt:meal:dinner:2026-08-30:1905"
    };
    const normalizedDinner = {
      ...dinner,
      sourceReference: {
        channel: "manual",
        externalSystem: null,
        externalRecordId: null,
        occurredAt: "2026-08-30T16:05:00.000Z"
      },
      items: originalMeal.items.map((item) => ({
        foodVersionId: null,
        ...item
      }))
    };
    const photoDinner = {
      occurredAt: "2026-08-31T16:47:00.000Z",
      timezone: "Europe/Moscow",
      kind: "dinner",
      description: "Картофельное пюре, мясо, зелёный горошек, огурцы и помидоры",
      items: photoMeal.items.map((item) => ({
        label: item.label,
        amountKind: item.amountKind,
        quantity: item.quantity,
        unit: item.unit,
        amountDescription: item.amountDescription,
        estimateMethod: item.estimateMethod,
        amountConfidence: item.amountConfidence,
        nutrients: item.nutrients
      })),
      dedupeKey: "chatgpt:meal:dinner:2026-08-31:1947:photo"
    };
    const normalizedPhotoDinner = {
      ...photoDinner,
      sourceReference: {
        channel: "manual",
        externalSystem: null,
        externalRecordId: null,
        occurredAt: "2026-08-31T16:47:00.000Z"
      },
      items: photoMeal.items.map((item) => ({
        foodVersionId: null,
        ...item
      }))
    };
    const legacyDinner = {
      ...dinner,
      items: originalMeal.items.map((item) => ({
        label: item.label,
        quantity: item.quantity,
        unit: item.unit,
        nutrients: item.nutrients
      })),
      dedupeKey: "chatgpt:meal:dinner:2026-08-30:1905:legacy-client"
    };
    const normalizedLegacyDinner = {
      ...legacyDinner,
      sourceReference: {
        channel: "manual",
        externalSystem: null,
        externalRecordId: null,
        occurredAt: "2026-08-30T16:05:00.000Z"
      },
      items: legacyDinner.items.map((item) => ({
        foodVersionId: null,
        ...item,
        amountKind: "quantified",
        amountDescription: null,
        estimateMethod: null,
        amountConfidence: null
      }))
    };

    try {
      const activeProgramResult = (await call(
        5,
        "get_active_training_program",
        {}
      )).json().result;
      expect(activeProgramResult).toMatchObject({
          structuredContent: {
            status: "active",
            program: { id: "active-program" }
          }
        });
      expect(activeProgramResult.content[0].text).toContain(MCP_COACH_REPLY_POLICY);
      expect((await call(6, "get_active_training_program", {})).json().result)
        .toMatchObject({
          structuredContent: { status: "absent", program: null }
        });
      expect((await call(7, "get_active_training_program", {})).json().result)
        .toMatchObject({
          isError: true,
          content: expect.arrayContaining([{ type: "text", text: expect.stringContaining("The requested current facts could not be retrieved") }])
        });
      const noteWriteResult = (await call(
        8,
        "record_daily_context_note",
        note
      )).json().result;
      expect(noteWriteResult).toMatchObject({
          structuredContent: { id: "00000000-0000-4000-8000-000000000201" }
        });
      expect(noteWriteResult.content[0].text).toContain(MCP_COACH_REPLY_POLICY);
      expect((await call(9, "correct_daily_context_note", {
        id: "00000000-0000-4000-8000-000000000201",
        ...note,
        text: "Went to bed early.",
        dedupeKey: "chatgpt:daily-note:2026-08-26:correction:1",
        reason: "Clarified wording"
      })).json().result).toMatchObject({
        structuredContent: { id: "00000000-0000-4000-8000-000000000202" }
      });
      const noteReadResult = (await call(90, "list_daily_context_notes", {
        localDate: "2026-08-26"
      })).json().result;
      expect(noteReadResult.content[0].text).toContain(MCP_COACH_REPLY_POLICY);
      const dailyProjectionResult = (await call(91, "get_daily_projection", {
        localDate: "2026-09-02",
        timezone: "Europe/Moscow"
      })).json().result;
      expect(dailyProjectionResult).toMatchObject({
        structuredContent: {
          localDate: "2026-09-02",
          timezone: "Europe/Moscow"
        }
      });
      expect(dailyProjectionResult.content[0].text).toContain(
        "FACTUAL-ONLY DAILY PROJECTION"
      );
      expect(dailyProjectionResult.content[0].text).toContain(
        "show the current daily calories, protein, fat, carbohydrates and fiber from snapshot.nutrition.totals"
      );
      expect(dailyProjectionResult.content[0].text).toContain("Never repeat a verified write to recover totals");
      expect(dailyProjectionResult.content[0].text).toContain(
        "choose relevant facts and observations"
      );
      expect(dailyProjectionResult.content[0].text).not.toContain(
        "give one clear Next step plus bounded nutrition, training, and recovery guidance"
      );
      expect(dailyProjectionResult.content[0].text).not.toContain(MCP_COACH_REPLY_POLICY);
      expect(dailyProjectionResult.content[0].text).not.toContain(
        MCP_COACH_FINAL_RESPONSE_REQUIREMENT
      );
      expect((await call(10, "record_meal", {
        ...dinner,
        items: [{
          label: "Овощи",
          amountKind: "unknown",
          quantity: 1,
          unit: "serving"
        }],
        dedupeKey: "chatgpt:meal:dinner:2026-08-30:invalid"
      })).json().result).toMatchObject({
        isError: true,
        content: expect.arrayContaining([{ type: "text", text: expect.stringContaining("Preserve genuinely unknown amounts or nutrients only when there is no reasonable estimation basis") }])
      });
      expect(createMeal).not.toHaveBeenCalled();
      const honestFallbackMealResult = (await call(101, "record_meal", {
        occurredAt: "2026-09-02T09:35:00.000Z", timezone: "Europe/Moscow", kind: "lunch",
        description: "Сообщён обед без описания состава или количества",
        items: [{ label: "Обед", amountKind: "unknown" }],
        dedupeKey: "chatgpt:meal:lunch:2026-09-02:no-estimation-basis"
      })).json().result;
      expect(honestFallbackMealResult.isError).not.toBe(true);
      expect(createMeal).toHaveBeenCalledOnce();
      expect(createMeal.mock.calls[0]![0].items[0].nutrients).toEqual({ caloriesKcal: null, proteinG: null, fatG: null, carbsG: null });
      createMeal.mockClear();
      const recordMealResult = (await call(11, "record_meal", dinner)).json().result;
      expect(recordMealResult).toMatchObject({ structuredContent: originalMeal });
      expect(recordMealResult.content).toEqual(expect.arrayContaining([{
        type: "text",
        text: expect.stringContaining("sound like a real coach")
      }]));
      expect(recordMealResult.content[0].text.trim().startsWith("{")).toBe(false);
      const firstMealReadResult = (await call(12, "list_meals", {
        localDate: "2026-08-30"
      })).json().result;
      expect(firstMealReadResult)
        .toMatchObject({ structuredContent: { items: [originalMeal] } });
      expect(firstMealReadResult.content).toEqual(expect.arrayContaining([{
        type: "text",
        text: expect.stringContaining("A brief acknowledgement can be a complete answer")
      }]));
      const forbiddenMealPresentationTerms = [
        "partial",
        "null",
        "staging",
        "api",
        "contract",
        "tool",
        "schema"
      ];
      for (const presentation of [
        recordMealResult.content[0].text,
        firstMealReadResult.content[0].text
      ]) {
        expect(presentation.trim().startsWith("{")).toBe(false);
        expect(presentation).toContain("keep implementation mechanics invisible");
        expectCurrentMealRegistrationPolicy(presentation);
        for (const forbidden of forbiddenMealPresentationTerms) {
          expect(presentation.toLowerCase()).not.toContain(forbidden);
        }
      }
      const correction = {
        ...dinner,
        id: originalMeal.id,
        items: [{
          label: "Стейк лосося",
          amountKind: "quantified",
          quantity: 200,
          unit: "g",
          nutrients: { caloriesKcal: 414, proteinG: 44, fatG: 25.5, carbsG: 0 }
        }],
        dedupeKey: "chatgpt:meal:dinner:2026-08-30:1905:correction:1",
        reason: "Пользователь уточнил объём и калорийность"
      };
      const incompleteCorrectionResult = (await call(102, "correct_meal", {
        ...correction,
        items: [{
          label: "Стейк лосося",
          amountKind: "quantified",
          quantity: 200,
          unit: "g",
          nutrients: { caloriesKcal: -414, proteinG: null, fatG: null, carbsG: null }
        }],
        dedupeKey: "chatgpt:meal:dinner:2026-08-30:1905:correction:invalid"
      })).json().result;
      expect(incompleteCorrectionResult).toMatchObject({ isError: true });
      expect(incompleteCorrectionResult.content[0].text.toLowerCase())
        .not.toContain("partial");
      expect(correctMeal).not.toHaveBeenCalled();
      const correctMealResult = (await call(13, "correct_meal", correction)).json().result;
      expect(correctMealResult).toMatchObject({ structuredContent: correctedMeal });
      expect(correctMealResult.content[0].text).toContain("sound like a real coach");
      const correctedMealReadResult = (await call(14, "list_meals", {
        localDate: "2026-08-30"
      })).json().result;
      expect(correctedMealReadResult)
        .toMatchObject({ structuredContent: { items: [correctedMeal] } });
      expect(correctedMealReadResult.content[0].text)
        .toContain("A brief acknowledgement can be a complete answer");
      const photoMealResult = (await call(140, "record_meal", photoDinner)).json().result;
      expect(photoMealResult).toMatchObject({ structuredContent: photoMeal });
      expect(photoMealResult.content[0].text).toContain(
        "Do not say calories are unavailable merely because exact grams were not measured"
      );
      expect(createMeal).toHaveBeenNthCalledWith(2, normalizedPhotoDinner);
      for (const item of normalizedPhotoDinner.items) {
        expect(item).toMatchObject({
          amountKind: "estimated",
          estimateMethod: "photo",
          amountConfidence: expect.any(Number),
          nutrients: {
            caloriesKcal: expect.any(Number),
            proteinG: expect.any(Number),
            fatG: expect.any(Number),
            carbsG: expect.any(Number)
          }
        });
      }
      const photoMealReadResult = (await call(141, "list_meals", {
        localDate: "2026-08-31"
      })).json().result;
      expect(photoMealReadResult).toMatchObject({
        structuredContent: { items: [photoMeal] }
      });
      expect(photoMealReadResult.content[0].text).toContain(
        "Use stored estimates as approximate values"
      );
      const legacyMealResult = (await call(142, "record_meal", legacyDinner)).json().result;
      expect(legacyMealResult).toMatchObject({ structuredContent: originalMeal });
      expect(createMeal).toHaveBeenNthCalledWith(3, normalizedLegacyDinner);
      const legacyCorrection = {
        ...legacyDinner,
        id: originalMeal.id,
        dedupeKey: "chatgpt:meal:dinner:2026-08-30:1905:legacy-client:correction:1",
        reason: "Legacy client correction"
      };
      const legacyCorrectionResult = (await call(
        143,
        "correct_meal",
        legacyCorrection
      )).json().result;
      expect(legacyCorrectionResult).toMatchObject({ structuredContent: correctedMeal });
      expect(correctMeal).toHaveBeenNthCalledWith(2, originalMeal.id, {
        ...normalizedLegacyDinner,
        dedupeKey: legacyCorrection.dedupeKey,
        reason: legacyCorrection.reason
      });
      const invalidSleepScoreResult = (await call(15, "record_recovery_observation", {
        kind: "metric",
        localDate: "2026-08-31",
        timezone: "Europe/Moscow",
        dedupeKey: "chatgpt:recovery:sleep-score:2026-08-31:invalid",
        detail: { type: "metric", metric: "sleep_score", value: 101, unit: "score" }
      })).json().result;
      expect(invalidSleepScoreResult).toMatchObject({
        isError: true,
        content: expect.arrayContaining([{ type: "text", text: expect.stringContaining("Continue saving the other independent facts") }])
      });
      expect(createObservation).not.toHaveBeenCalled();
      const unsupportedGarminResult = (await call(150, "record_recovery_observation", {
        kind: "metric",
        localDate: "2026-08-31",
        timezone: "Europe/Moscow",
        dedupeKey: "chatgpt:recovery:garmin-recovery-time:2026-08-31",
        detail: { type: "metric", metric: "recovery_time_remaining", value: 120, unit: "minutes" }
      })).json().result;
      expect(unsupportedGarminResult.isError).toBe(true);
      expect(createObservation).not.toHaveBeenCalled();
      const recoveryFacts = [
        {
          kind: "sleep",
          dedupeKey: "chatgpt:recovery:sleep:2026-08-31",
          detail: { type: "sleep", totalSleepMinutes: 474, sleepQuality: 4 },
          connectionId: "00000000-0000-4000-8000-000000000301",
          consentId: "00000000-0000-4000-8000-000000000302",
          sourceReference: {
            channel: "device",
            externalSystem: "garmin-screenshot",
            externalRecordId: "2026-08-31-sleep",
            occurredAt: null
          }
        },
        {
          kind: "metric",
          dedupeKey: "chatgpt:recovery:sleep-score:2026-08-31",
          detail: { type: "metric", metric: "sleep_score", value: 86, unit: "score" }
        },
        {
          kind: "metric",
          dedupeKey: "chatgpt:recovery:hrv:2026-08-31",
          detail: { type: "metric", metric: "hrv_rmssd", value: 48, unit: "ms" },
          sourceReference: {
            channel: "device",
            externalSystem: "garmin-screenshot",
            externalRecordId: "2026-08-31-hrv",
            occurredAt: null
          }
        },
        {
          kind: "metric",
          dedupeKey: "chatgpt:recovery:night-heart-rate:2026-08-31",
          detail: { type: "metric", metric: "night_heart_rate", value: 59, unit: "bpm" }
        },
        {
          kind: "metric",
          dedupeKey: "chatgpt:recovery:respiration-rate:2026-08-31",
          detail: { type: "metric", metric: "respiration_rate", value: 13.8, unit: "breaths_per_minute" }
        },
        {
          kind: "metric",
          dedupeKey: "chatgpt:recovery:oxygen-saturation:2026-08-31",
          detail: { type: "metric", metric: "oxygen_saturation", value: 95, unit: "percent" }
        },
        {
          kind: "metric",
          dedupeKey: "chatgpt:recovery:temperature-deviation:2026-08-31",
          detail: { type: "metric", metric: "temperature_deviation", value: 0, unit: "celsius" }
        }
      ];
      for (const [index, fact] of recoveryFacts.entries()) {
        const result = (await call(16 + index, "record_recovery_observation", {
          ...fact,
          localDate: "2026-08-31",
          timezone: "Europe/Moscow"
        })).json().result;
        expect(result.isError, JSON.stringify({ index, fact, result })).not.toBe(true);
        expect(result.content[0].text).toContain("sound like a real coach");
        expect(result.content[0].text.toLowerCase()).not.toContain("api");
      }
      const recoveryReadResult = (await call(23, "list_recovery_observations", {
        localDate: "2026-08-31"
      })).json().result;
      expect(recoveryReadResult.structuredContent.items).toHaveLength(7);
      expect(recoveryReadResult.content[0].text)
        .toContain("A brief acknowledgement can be a complete answer");
      expect(recoveryReadResult.content[0].text.toLowerCase()).not.toContain("schema");
      expect(createObservation).toHaveBeenNthCalledWith(1, expect.objectContaining({
        observedFrom: null,
        observedUntil: null,
        temporalPrecision: "local_date",
        localDate: "2026-08-31",
        quality: "reliable",
        connectionId: null,
        consentId: null,
        sourceReference: {
          channel: "manual",
          externalSystem: null,
          externalRecordId: null,
          occurredAt: null
        },
        detail: {
          type: "sleep",
          totalSleepMinutes: 474,
          deepSleepMinutes: null,
          remSleepMinutes: null,
          lightSleepMinutes: null,
          sleepQuality: null
        }
      }));
      expect(createObservation).toHaveBeenNthCalledWith(3, expect.objectContaining({
        connectionId: null,
        consentId: null,
        sourceReference: {
          channel: "manual",
          externalSystem: null,
          externalRecordId: null,
          occurredAt: null
        },
        detail: {
          type: "metric",
          metric: "hrv_rmssd",
          value: 48,
          unit: "ms"
        }
      }));
      expect(createObservation).toHaveBeenNthCalledWith(2, expect.objectContaining({
        detail: { type: "metric", metric: "sleep_score", value: 86, unit: "score" }
      }));
      expect(listObservations).toHaveBeenCalledWith({ localDate: "2026-08-31" });
      expect(findActiveProgram).toHaveBeenCalledTimes(3);
      expect(create).toHaveBeenCalledWith(note);
      expect(correct).toHaveBeenCalledWith(
        "00000000-0000-4000-8000-000000000201",
        expect.objectContaining({ reason: "Clarified wording" })
      );
      expect(listNotes).toHaveBeenCalledWith({ localDate: "2026-08-26" });
      expect(projection).toHaveBeenCalledWith({
        localDate: "2026-09-02",
        timezone: "Europe/Moscow"
      });
      expect(createMeal).toHaveBeenCalledTimes(3);
      expect(createMeal).toHaveBeenNthCalledWith(1, normalizedDinner);
      expect(listMeals).toHaveBeenCalledTimes(3);
      expect(correctMeal).toHaveBeenCalledWith(
        originalMeal.id,
        expect.objectContaining({
          reason: "Пользователь уточнил объём и калорийность",
          items: [{
            foodVersionId: null,
            label: "Стейк лосося",
            amountKind: "quantified",
            quantity: 200,
            unit: "g",
            amountDescription: null,
            estimateMethod: null,
            amountConfidence: null,
            nutrients: { caloriesKcal: 414, proteinG: 44, fatG: 25.5, carbsG: 0 }
          }]
        })
      );
    } finally {
      await authorizedFastify.close();
    }
  }, 15_000);
});
