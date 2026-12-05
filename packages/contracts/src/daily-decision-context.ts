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
  QualitativeSubjectiveObservationDetailSchema,
  RecoveryObservationSchema,
  SubjectiveObservationDetailSchema,
  type CurrentRecoveryContext,
  type RecoveryObservation
} from "./recovery.js";
import { ExternalActivitySummarySchema, NextTrainingStepSchema, type ExternalActivitySummary, type NextTrainingStep } from "./training.js";
import { AdaptiveCoachingRulesSnapshotSchema, type AdaptiveCoachingRulesSnapshot } from "./adaptive-coaching-rules.js";
import { CoachingSettingsSnapshotSchema, type CoachingSettingsSnapshot } from "./coaching-settings.js";
import { PhysicalGoalVersionSchema, type PhysicalGoalVersion } from "./physical-goal.js";
import { DailyContextNoteSchema, type DailyContextNote } from "./daily-context-note.js";

/** Active owner-domain goals for Coaching. Unavailable is distinct from an empty goal list. */
export type DailyDecisionPhysicalGoals =
  | { readonly state: "available"; readonly items: readonly Pick<
      PhysicalGoalVersion, "goalId" | "id" | "intent" | "criteria" | "effectiveFrom" | "targetDate"
    >[] }
  | { readonly state: "unavailable" };

const goalVersionProperties = PhysicalGoalVersionSchema.properties;
const dailyDecisionPhysicalGoalsSchema = {
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["state", "items"],
      properties: {
        state: { const: "available" },
        items: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["goalId", "id", "intent", "criteria", "effectiveFrom", "targetDate"],
            properties: {
              goalId: goalVersionProperties.goalId, id: goalVersionProperties.id, intent: goalVersionProperties.intent,
              criteria: goalVersionProperties.criteria, effectiveFrom: goalVersionProperties.effectiveFrom,
              targetDate: goalVersionProperties.targetDate
            }
          }
        }
      }
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["state"],
      properties: { state: { const: "unavailable" } }
    }
  ]
} as const;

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

/** Counts supported strength occurrences across programs for seven Person-local dates. */
export interface DailyRecentTrainingActivity {
  readonly from: string;
  readonly to: string;
  readonly confirmedStrengthSessions: number;
  readonly unclassifiedExternalActivities: number;
  readonly unresolvedStrengthActivities: number;
}

/** A current version of a subjective context note, with its original local date. */
export type DailyDecisionContextNote = Pick<DailyContextNote, "id" | "localDate" | "contextKind" | "text">;

/** Dated subjective facts from before the report date, never current wellbeing signals. */
export interface DailyHistoricalRecovery {
  readonly contextNotes: readonly DailyDecisionContextNote[];
  readonly observations: readonly (Pick<RecoveryObservation, "id" | "localDate" | "observedFrom" | "observedUntil" | "quality"> & {
    readonly detail: Extract<RecoveryObservation["detail"], { readonly type: "subjective" }>;
  })[];
}

/** One current Garmin activity. FIT sport does not establish whether it was a warmup. */
export interface DailyGarminActivity extends Pick<ExternalActivitySummary,
  "id" | "name" | "localDate" | "occurredAt" | "durationSeconds"
> {
  readonly fitSports: readonly string[];
  readonly sessionEvidence: "linked_session" | "possible_overlap" | "unlinked";
}

const recentTrainingActivitySchema = {
  type: "object",
  additionalProperties: false,
  required: ["from", "to", "confirmedStrengthSessions", "unclassifiedExternalActivities", "unresolvedStrengthActivities"],
  properties: {
    from: { type: "string", format: "date" },
    to: { type: "string", format: "date" },
    confirmedStrengthSessions: { type: "integer", minimum: 0 },
    unclassifiedExternalActivities: { type: "integer", minimum: 0 },
    unresolvedStrengthActivities: { type: "integer", minimum: 0 }
  }
} as const;

const dailyDecisionContextNoteSchema = {
  type: "object",
  additionalProperties: false,
  required: ["id", "localDate", "contextKind", "text"],
  properties: {
    id: DailyContextNoteSchema.properties.id,
    localDate: DailyContextNoteSchema.properties.localDate,
    contextKind: DailyContextNoteSchema.properties.contextKind,
    text: DailyContextNoteSchema.properties.text
  }
} as const;

const recoveryProperties = RecoveryObservationSchema.properties;
const dailyHistoricalRecoverySchema = {
  type: "object",
  additionalProperties: false,
  required: ["contextNotes", "observations"],
  properties: {
    contextNotes: { type: "array", items: dailyDecisionContextNoteSchema },
    observations: { type: "array", items: {
      type: "object",
      additionalProperties: false,
      required: ["id", "localDate", "observedFrom", "observedUntil", "quality", "detail"],
      properties: {
        id: recoveryProperties.id,
        localDate: recoveryProperties.localDate,
        observedFrom: recoveryProperties.observedFrom,
        observedUntil: recoveryProperties.observedUntil,
        quality: recoveryProperties.quality,
        detail: { oneOf: [SubjectiveObservationDetailSchema, QualitativeSubjectiveObservationDetailSchema] }
      }
    } }
  }
} as const;

const activityProperties = ExternalActivitySummarySchema.properties;
const dailyGarminActivitySchema = {
  type: "object",
  additionalProperties: false,
  required: ["id", "name", "localDate", "occurredAt", "durationSeconds", "fitSports", "sessionEvidence"],
  properties: {
    id: activityProperties.id,
    name: activityProperties.name,
    localDate: activityProperties.localDate,
    occurredAt: activityProperties.occurredAt,
    durationSeconds: activityProperties.durationSeconds,
    fitSports: { type: "array", uniqueItems: true, items: { type: "string", minLength: 1, maxLength: 64 } },
    sessionEvidence: { enum: ["linked_session", "possible_overlap", "unlinked"] }
  }
} as const;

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
      /** Current notes for the report date. Their text is subjective evidence. */
      readonly contextNotes?: readonly DailyDecisionContextNote[];
      /** Subjective evidence from the two preceding Person-local dates. */
      readonly historicalRecovery?: DailyHistoricalRecovery;
      /** Individual Garmin episodes over seven local dates, independent of daily moderate minutes. */
      readonly recentGarminActivities?: readonly DailyGarminActivity[];
      /** Confirmed training occurrences independent of the active program. */
      readonly recentTrainingActivity?: DailyRecentTrainingActivity;
      readonly training: {
        readonly activeProgramVersionId: string | null;
        readonly nextStep: NextTrainingStep;
      };
    }) & {
      /** Null means the Person has not saved rules. */
      readonly adaptiveCoachingRules?: AdaptiveCoachingRulesSnapshot | null;
      readonly coachingSettings?: CoachingSettingsSnapshot;
      readonly physicalGoals?: DailyDecisionPhysicalGoals;
    };

const adaptiveCoachingRulesSchema = { anyOf: [AdaptiveCoachingRulesSnapshotSchema, { type: "null" }] } as const;
const settingsAndGoalsProperties = {
  adaptiveCoachingRules: adaptiveCoachingRulesSchema,
  coachingSettings: CoachingSettingsSnapshotSchema,
  physicalGoals: dailyDecisionPhysicalGoalsSchema
} as const;

export const DailyDecisionContextResultSchema = {
  $id: "DailyDecisionContextResult",
  oneOf: [
    {
      type: "object", additionalProperties: false,
      required: ["state", "timezone"],
      properties: {
        state: { const: "timezone_required" }, timezone: { type: "null" },
        ...settingsAndGoalsProperties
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
        ...settingsAndGoalsProperties,
        recentActivityEvidence: { type: "array", minItems: 7, maxItems: 7, items: dailyActivityEvidenceSchema },
        contextNotes: { type: "array", items: dailyDecisionContextNoteSchema },
        historicalRecovery: dailyHistoricalRecoverySchema,
        recentGarminActivities: { type: "array", items: dailyGarminActivitySchema },
        recentTrainingActivity: recentTrainingActivitySchema,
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
