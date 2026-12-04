import { AdaptiveCoachingRulesSnapshotSchema, type AdaptiveCoachingRules } from "./adaptive-coaching-rules.js";

const modality = { enum: ["preferred", "neutral", "avoid_by_default"] } as const;
const preferenceValues = {
  endurance: { enum: ["prioritize"] },
  generalFitness: { enum: ["prioritize"] },
  cardioRole: { enum: ["standalone", "supporting_only"] },
  outdoorRunning: modality,
  treadmillRunning: modality,
  stationaryBike: modality,
  localRecovery: { enum: ["require_local_evidence"] },
  cardioEnergyDeficit: { enum: ["avoid_unneeded_increase"] }
} as const;

/** Stable identity of a supported long-term Coaching preference. */
export type CoachingPreferenceKey = keyof typeof preferenceValues;

/** One validated value per key. A missing key means the Person has no saved preference. */
export type CoachingPreferences = {
  readonly [Key in CoachingPreferenceKey]?: typeof preferenceValues[Key]["enum"][number];
};

/** Current Coaching state. Null revision means no settings have ever been saved. */
export interface CoachingSettingsSnapshot {
  readonly revision: number | null;
  readonly adaptiveRules: AdaptiveCoachingRules | null;
  readonly preferences: CoachingPreferences;
}

/** Creates, replaces, or removes the preference identified by its key. */
export type CoachingPreferenceEdit =
  | { readonly action: "remove"; readonly key: CoachingPreferenceKey }
  | { [Key in CoachingPreferenceKey]: {
      readonly action: "add" | "update";
      readonly key: Key;
      readonly value: NonNullable<CoachingPreferences[Key]>;
    } }[CoachingPreferenceKey];

/** One atomic command based on the last read revision. Reuse its key only for an exact retry. */
export interface ChangeCoachingSettings {
  readonly expectedRevision: number | null;
  readonly idempotencyKey: string;
  readonly edits: readonly CoachingPreferenceEdit[];
}

/** The original committed outcome. On replay, the current profile may be newer. */
export interface CoachingSettingsReceipt {
  readonly outcome: "applied" | "unchanged";
  readonly idempotencyKey: string;
  readonly expectedRevision: number | null;
  readonly edits: readonly CoachingPreferenceEdit[];
  readonly settings: CoachingSettingsSnapshot;
}

/** Reads changed revisions in descending order or looks up one exact command receipt. */
export type ReadCoachingSettingsHistory =
  | { readonly beforeRevision?: number; readonly limit?: number; readonly idempotencyKey?: never }
  | { readonly idempotencyKey: string; readonly beforeRevision?: never; readonly limit?: never };

/** One effective change or the migration baseline. A null before value denotes the baseline. */
export interface CoachingSettingsHistoryEntry {
  readonly source: "migration" | "legacy_mcp" | "mcp";
  readonly recordedAt: string;
  readonly before: CoachingSettingsSnapshot | null;
  readonly after: CoachingSettingsSnapshot;
}

/** A page of effective changes, or a Person-scoped lookup of the original receipt. */
export type CoachingSettingsHistory =
  | { readonly state: "history"; readonly items: readonly CoachingSettingsHistoryEntry[]; readonly nextBeforeRevision: number | null }
  | { readonly state: "receipt"; readonly receipt: CoachingSettingsReceipt | null };

const revision = AdaptiveCoachingRulesSnapshotSchema.properties.revision;
const nullableRevision = { anyOf: [revision, { type: "null" }] } as const;
const keySchema = { enum: Object.keys(preferenceValues) } as const;
const idempotencyKey = { type: "string", minLength: 1, maxLength: 128, pattern: "^[A-Za-z0-9._:-]+$" } as const;

/** Wire schema for the Person's current Coaching profile. */
export const CoachingSettingsSnapshotSchema = {
  type: "object",
  additionalProperties: false,
  required: ["revision", "adaptiveRules", "preferences"],
  properties: {
    revision: nullableRevision,
    adaptiveRules: { anyOf: [AdaptiveCoachingRulesSnapshotSchema.properties.rules, { type: "null" }] },
    preferences: { type: "object", additionalProperties: false, properties: preferenceValues }
  }
} as const;

const preferenceEdit = {
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["action", "key"],
      properties: { action: { const: "remove" }, key: keySchema }
    },
    ...Object.entries(preferenceValues).map(([key, value]) => ({
      type: "object",
      additionalProperties: false,
      required: ["action", "key", "value"],
      properties: { action: { enum: ["add", "update"] }, key: { const: key }, value }
    }))
  ]
} as const;
const edits = { type: "array", minItems: 1, maxItems: Object.keys(preferenceValues).length, items: preferenceEdit } as const;

/** Wire schema for an atomic set of explicitly requested preference edits. */
export const ChangeCoachingSettingsSchema = {
  type: "object",
  additionalProperties: false,
  required: ["expectedRevision", "idempotencyKey", "edits"],
  properties: {
    expectedRevision: nullableRevision,
    idempotencyKey,
    edits
  }
} as const;

/** Wire schema for a committed settings command receipt. */
export const CoachingSettingsReceiptSchema = {
  type: "object",
  additionalProperties: false,
  required: ["outcome", "idempotencyKey", "expectedRevision", "edits", "settings"],
  properties: {
    outcome: { enum: ["applied", "unchanged"] },
    idempotencyKey,
    expectedRevision: nullableRevision,
    edits,
    settings: CoachingSettingsSnapshotSchema
  }
} as const;

/** Wire schema for descending history pagination and exact receipt lookup. */
export const ReadCoachingSettingsHistorySchema = {
  type: "object",
  additionalProperties: false,
  properties: { idempotencyKey, beforeRevision: revision, limit: { type: "integer", minimum: 1, maximum: 100 } },
  not: { required: ["idempotencyKey"], anyOf: [{ required: ["beforeRevision"] }, { required: ["limit"] }] }
} as const;

const historyEntry = {
  type: "object",
  additionalProperties: false,
  required: ["source", "recordedAt", "before", "after"],
  properties: {
    source: { enum: ["migration", "legacy_mcp", "mcp"] },
    recordedAt: { type: "string", format: "date-time" },
    before: { anyOf: [CoachingSettingsSnapshotSchema, { type: "null" }] },
    after: CoachingSettingsSnapshotSchema
  }
} as const;

/** Wire schema for a settings history page or receipt lookup. */
export const CoachingSettingsHistorySchema = {
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["state", "items", "nextBeforeRevision"],
      properties: { state: { const: "history" }, items: { type: "array", items: historyEntry }, nextBeforeRevision: nullableRevision }
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["state", "receipt"],
      properties: { state: { const: "receipt" }, receipt: { anyOf: [CoachingSettingsReceiptSchema, { type: "null" }] } }
    }
  ]
} as const;
