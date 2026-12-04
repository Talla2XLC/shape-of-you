/** Person-owned guidance applied by the LLM Coach when choosing today's activity. */
export interface AdaptiveCoachingRules {
  readonly mode: "adaptive";
  readonly strengthSessionsMin: number;
  readonly strengthSessionsMax: number;
  readonly moderateAerobicMinutesTarget: number;
  readonly gradualAerobicBuild: boolean;
  readonly preserveProgram: boolean;
}

/** Current rules and revision for compare-and-set writes. */
export interface AdaptiveCoachingRulesSnapshot {
  readonly revision: number;
  readonly rules: AdaptiveCoachingRules;
}

/** Full confirmed rules and the revision read before editing. Null means initial creation. */
export interface SetAdaptiveCoachingRules {
  readonly expectedRevision: number | null;
  readonly rules: AdaptiveCoachingRules;
}

const nonNegativeInteger = { type: "integer", minimum: 0, maximum: 2_147_483_647 } as const;
const revision = { ...nonNegativeInteger, minimum: 1 } as const;
const rules = {
  type: "object",
  additionalProperties: false,
  required: ["mode", "strengthSessionsMin", "strengthSessionsMax", "moderateAerobicMinutesTarget", "gradualAerobicBuild", "preserveProgram"],
  properties: {
    mode: { const: "adaptive" },
    strengthSessionsMin: nonNegativeInteger,
    strengthSessionsMax: nonNegativeInteger,
    moderateAerobicMinutesTarget: nonNegativeInteger,
    gradualAerobicBuild: { type: "boolean" },
    preserveProgram: { type: "boolean" }
  }
} as const;

/** Runtime output schema shared by MCP and the daily context. */
export const AdaptiveCoachingRulesSnapshotSchema = {
  type: "object",
  additionalProperties: false,
  required: ["revision", "rules"],
  properties: { revision, rules }
} as const;

/** Runtime input schema for saving confirmed rules. */
export const SetAdaptiveCoachingRulesSchema = {
  type: "object",
  additionalProperties: false,
  required: ["expectedRevision", "rules"],
  properties: { expectedRevision: { anyOf: [revision, { type: "null" }] }, rules }
} as const;
