import { ConnectedDailyFitnessSummarySchema, ConnectedNutritionDaySchema, type ConnectedDailyFitnessSummary, type ConnectedNutritionDay } from "./connected-provider-data.js";
import {
  DailyAssessmentFactSummarySchema,
  DailyAssessmentV5UsedFactsSchema,
  DailyAssessmentV6UsedFactsSchema,
  DailyAssessmentV3PersonalBaselineSchema,
  DailyAssessmentMovementSchema,
  type DailyAssessmentAvailableV6,
  type DailyAssessmentV6UsedFacts
} from "./daily-assessment.js";
import {
  CurrentRecoveryContextResultSchema,
  type CurrentRecoveryContext
} from "./recovery.js";
import { NextTrainingStepSchema, type NextTrainingStep } from "./training.js";
import { AdaptiveCoachingRulesSnapshotSchema, type AdaptiveCoachingRulesSnapshot } from "./adaptive-coaching-rules.js";

const factSummaryProperties = Object.fromEntries(
  Object.entries(DailyAssessmentFactSummarySchema.properties).filter(
    ([key]) => key !== "recoveryRiskLevel" && key !== "recoveryHardStop"
  )
) as Omit<typeof DailyAssessmentFactSummarySchema.properties, "recoveryRiskLevel" | "recoveryHardStop">;

/** Non-prescriptive daily facts; Recovery observations carry exact time and quality separately. */
export interface DailyDecisionFacts {
  readonly summary: Omit<DailyAssessmentV6UsedFacts["summary"], "recoveryRiskLevel" | "recoveryHardStop">;
  readonly coverageReadiness: DailyAssessmentV6UsedFacts["coverageReadiness"];
  readonly trainingDensity: DailyAssessmentV6UsedFacts["trainingDensity"];
  readonly wellbeingSignals: DailyAssessmentV6UsedFacts["wellbeingSignals"];
  readonly personalBaseline: DailyAssessmentAvailableV6["personalBaseline"];
  readonly movement: DailyAssessmentAvailableV6["movement"];
}

export const DailyDecisionFactsSchema = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "coverageReadiness", "trainingDensity", "wellbeingSignals", "personalBaseline", "movement"],
  properties: {
    summary: {
      type: "object",
      additionalProperties: false,
      required: Object.keys(factSummaryProperties),
      properties: factSummaryProperties
    },
    coverageReadiness: DailyAssessmentV6UsedFactsSchema.properties.coverageReadiness,
    trainingDensity: DailyAssessmentV5UsedFactsSchema.properties.trainingDensity,
    wellbeingSignals: DailyAssessmentV6UsedFactsSchema.properties.wellbeingSignals,
    personalBaseline: DailyAssessmentV3PersonalBaselineSchema,
    movement: DailyAssessmentMovementSchema
  }
} as const;

/** Observed activity evidence for one local date. Null values indicate missing or ambiguous evidence. */
export interface DailyActivityEvidence {
  readonly localDate: string;
  readonly moderateMinutes: number | null;
  readonly trainingLoad: {
    readonly value: number;
    readonly basisVersion: string;
  } | null;
}

const dailyActivityEvidenceSchema = {
  type: "object",
  additionalProperties: false,
  required: ["localDate", "moderateMinutes", "trainingLoad"],
  properties: {
    localDate: { type: "string", format: "date" },
    moderateMinutes: { anyOf: [{ type: "number", minimum: 0, maximum: 1440 }, { type: "null" }] },
    trainingLoad: { anyOf: [{
      type: "object",
      additionalProperties: false,
      required: ["value", "basisVersion"],
      properties: { value: { type: "number", minimum: 0 }, basisVersion: { type: "string", minLength: 1 } }
    }, { type: "null" }] }
  }
} as const;

/** Current Person-local evidence and exact Training options without a daily action or permission status. */
export type DailyDecisionContextResult = (
  | { readonly state: "timezone_required"; readonly timezone: null }
  | {
      readonly state: "available";
      readonly policyVersion: "daily-decision-context-v1";
      readonly localDate: string;
      readonly timezone: string;
      readonly evidenceChecksum: string;
      readonly facts: DailyDecisionFacts;
      readonly connectedNutritionDay?: ConnectedNutritionDay;
      readonly connectedDailyFitness?: readonly ConnectedDailyFitnessSummary[];
      readonly recovery: CurrentRecoveryContext;
      /** Seven local dates, ending on localDate, in ascending order. */
      readonly recentActivityEvidence?: readonly DailyActivityEvidence[];
      readonly training: {
        readonly activeProgramVersionId: string | null;
        readonly nextStep: NextTrainingStep;
      };
    }) & {
      /** Null means the Person has not saved rules. */
      readonly adaptiveCoachingRules?: AdaptiveCoachingRulesSnapshot | null;
    };

const adaptiveCoachingRulesSchema = { anyOf: [AdaptiveCoachingRulesSnapshotSchema, { type: "null" }] } as const;

export const DailyDecisionContextResultSchema = {
  $id: "DailyDecisionContextResult",
  oneOf: [
    {
      type: "object", additionalProperties: false,
      required: ["state", "timezone"],
      properties: {
        state: { const: "timezone_required" }, timezone: { type: "null" },
        adaptiveCoachingRules: adaptiveCoachingRulesSchema
      }
    },
    {
      type: "object", additionalProperties: false,
      required: ["state", "policyVersion", "localDate", "timezone", "evidenceChecksum", "facts", "recovery", "training"],
      properties: {
        state: { const: "available" },
        policyVersion: { const: "daily-decision-context-v1" },
        localDate: { type: "string", format: "date" },
        timezone: { type: "string", minLength: 1, maxLength: 64 },
        evidenceChecksum: { type: "string", minLength: 64, maxLength: 64 },
        facts: DailyDecisionFactsSchema,
        connectedNutritionDay: ConnectedNutritionDaySchema,
        connectedDailyFitness: { type: "array", items: ConnectedDailyFitnessSummarySchema, maxItems: 366 },
        recovery: CurrentRecoveryContextResultSchema.oneOf[0],
        adaptiveCoachingRules: adaptiveCoachingRulesSchema,
        recentActivityEvidence: { type: "array", minItems: 7, maxItems: 7, items: dailyActivityEvidenceSchema },
        training: {
          type: "object",
          additionalProperties: false,
          required: ["activeProgramVersionId", "nextStep"],
          properties: {
            activeProgramVersionId: {
              anyOf: [{ type: "string", format: "uuid" }, { type: "null" }]
            },
            nextStep: NextTrainingStepSchema
          }
        }
      }
    }
  ]
} as const;
