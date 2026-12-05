import { NutrientCoverageSchema, PartialNutrientValuesSchema } from "./nutrition.js";
import { BodyCompositionObservationSchema, ConnectedDailyFitnessSummarySchema, ConnectedNutritionDaySchema, GarminLocalEnergyCutoffSchema } from "./connected-provider-data.js";
import type { FromSchema } from "json-schema-to-ts";

const uuid = { type: "string", format: "uuid" } as const;
const localDate = { type: "string", format: "date" } as const;
const timezone = { type: "string", minLength: 1, maxLength: 64 } as const;
const dateTime = { type: "string", format: "date-time" } as const;

const nutritionTotalsSummarySchema = {
  type: "object",
  additionalProperties: false,
  required: ["mealCount", "caloriesKcal", "proteinG", "fatG", "carbsG", "nutritionCompleteness", "incompleteMealCount"],
  properties: {
    mealCount: { type: "integer", minimum: 0 },
    caloriesKcal: { anyOf: [{ type: "number" }, { type: "null" }] },
    proteinG: { anyOf: [{ type: "number" }, { type: "null" }] },
    fatG: { anyOf: [{ type: "number" }, { type: "null" }] },
    carbsG: { anyOf: [{ type: "number" }, { type: "null" }] },
    carbsBasis: PartialNutrientValuesSchema.properties.carbsBasis,
    fiberG: { type: ["number", "null"] },
    alcoholG: { type: ["number", "null"] },
    alcoholCaloriesKcal: { type: ["number", "null"] },
    nutrientCoverage: NutrientCoverageSchema,
    nutritionCompleteness: { enum: ["complete", "partial"] },
    incompleteMealCount: { type: "integer", minimum: 0 }
  }
} as const;

/** Typed current-fact composition for one Person-local date. */
export const DaySnapshotSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "physical",
    "nutrition",
    "training",
    "recovery",
    "coaching"
  ],
  properties: {
    physical: {
      type: "object",
      additionalProperties: false,
      required: ["weightMeasurements", "bodyMeasurementSessions"],
      properties: {
        bodyCompositionObservations: { type: "array", items: BodyCompositionObservationSchema, maxItems: 100 },
        weightMeasurements: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["id", "measuredAt", "temporalPrecision", "weightKg"],
            properties: {
              id: uuid,
              measuredAt: { anyOf: [dateTime, { type: "null" }] },
              temporalPrecision: { enum: ["instant", "local_date"] },
              weightKg: { type: "number" }
            }
          }
        },
        bodyMeasurementSessions: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["id", "measuredAt", "temporalPrecision", "values"],
            properties: {
              id: uuid,
              measuredAt: { anyOf: [dateTime, { type: "null" }] },
              temporalPrecision: { enum: ["instant", "local_date"] },
              values: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["metric", "value", "unit"],
                  properties: {
                    metric: { type: "string" },
                    value: { type: "number" },
                    unit: { type: "string" }
                  }
                }
              }
            }
          }
        }
      }
    },
    nutrition: {
      type: "object",
      additionalProperties: false,
      required: ["totals", "meals"],
      properties: {
        connectedDay: ConnectedNutritionDaySchema,
        totals: nutritionTotalsSummarySchema,
        fiberTargetG: { type: ["number", "null"] },
        meals: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["id", "occurredAt", "temporalPrecision", "kind"],
            properties: {
              id: uuid,
              occurredAt: { anyOf: [dateTime, { type: "null" }] },
              temporalPrecision: { enum: ["instant", "local_date"] },
              kind: { type: "string" }
            }
          }
        }
      }
    },
    training: {
      type: "object",
      additionalProperties: false,
      required: ["workoutSessions"],
      properties: {
        connectedDailyFitness: { type: "array", items: ConnectedDailyFitnessSummarySchema, maxItems: 366 },
        workoutSessions: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["id", "occurredAt", "temporalPrecision", "workoutName"],
            properties: {
              id: uuid,
              occurredAt: { anyOf: [dateTime, { type: "null" }] },
              temporalPrecision: { enum: ["instant", "local_date"] },
              workoutName: { type: "string" }
            }
          }
        }
      }
    },
    contextNotes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "text"],
        properties: {
          id: uuid,
          text: { type: "string", minLength: 1, maxLength: 4_000 }
        }
      }
    },
    recovery: {
      type: "object",
      additionalProperties: false,
      required: ["observations", "assessments"],
      properties: {
        observations: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["id", "kind", "observedUntil", "temporalPrecision"],
            properties: {
              id: uuid,
              kind: { type: "string" },
              observedUntil: { anyOf: [dateTime, { type: "null" }] },
              temporalPrecision: { enum: ["instant", "local_date"] }
            }
          }
        },
        assessments: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["id", "readinessScore", "riskLevel"],
            properties: { id: uuid, readinessScore: { type: "number" }, riskLevel: { type: "string" } }
          }
        }
      }
    },
    coaching: {
      type: "object",
      additionalProperties: false,
      required: ["recommendations"],
      properties: {
        recommendations: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["id", "asOf", "state"],
            properties: { id: uuid, asOf: dateTime, state: { type: "string" } }
          }
        }
      }
    }
  }
} as const;

export type DaySnapshot = FromSchema<typeof DaySnapshotSchema>;

export const DailyProjectionSchema = {
  $id: "DailyProjection",
  type: "object",
  additionalProperties: false,
  required: ["localDate", "timezone", "asOf", "snapshot"],
  properties: {
    localDate,
    timezone,
    asOf: dateTime,
    snapshot: DaySnapshotSchema
  }
} as const;

export type DailyProjection = FromSchema<typeof DailyProjectionSchema>;

export const DailyProjectionQuerySchema = {
  $id: "DailyProjectionQuery",
  type: "object",
  additionalProperties: false,
  required: ["localDate", "timezone"],
  properties: { localDate, timezone }
} as const;

export type DailyProjectionQuery = FromSchema<typeof DailyProjectionQuerySchema>;

/** Uses an exclusive Person-local end date and optional dates with known unlogged intake. */
export const RecentEnergyBalanceQuerySchema = {
  ...DailyProjectionQuerySchema,
  $id: "RecentEnergyBalanceQuery",
  properties: {
    ...DailyProjectionQuerySchema.properties,
    incompleteIntakeDates: { type: "array", items: localDate, maxItems: 7, uniqueItems: true }
  }
} as const;

/** Local date and incomplete intake dates supplied by the report caller. */
export type RecentEnergyBalanceQuery = FromSchema<typeof RecentEnergyBalanceQuerySchema>;

const nullableKcal = { type: ["number", "null"] } as const;
const sevenDayCount = { type: "integer", minimum: 0, maximum: 7 } as const;
const energyEvidenceStatus = { enum: ["unavailable", "provisional", "complete_by_available_evidence"] } as const;
const nullableEnergyInstant = { anyOf: [{ type: "string", format: "date-time" }, { type: "null" }] } as const;
const garminExpenditure = {
  type: "object",
  additionalProperties: false,
  required: ["status", "restingKcal", "activeKcal", "observedThrough", "observedThroughLocal", "updatedAt", "dayBoundaryReached"],
  properties: {
    status: energyEvidenceStatus,
    restingKcal: nullableKcal,
    activeKcal: nullableKcal,
    observedThrough: nullableEnergyInstant,
    updatedAt: nullableEnergyInstant,
    observedThroughLocal: GarminLocalEnergyCutoffSchema,
    dayBoundaryReached: { type: "boolean" }
  }
} as const;
const energyBalanceDay = {
  type: "object",
  additionalProperties: false,
  required: ["localDate", "intakeKcal", "intakeCoverage", "garminTotalExpenditureKcal", "balanceKcal"],
  properties: {
    localDate,
    intakeKcal: nullableKcal,
    intakeCoverage: { enum: ["no_meals", "partial", "recorded_meals_only"] },
    garminTotalExpenditureKcal: nullableKcal,
    garminExpenditure,
    balanceKcal: nullableKcal,
    balanceStatus: energyEvidenceStatus
  }
} as const;

/** Read-only, signed estimate over the seven previous dates, with explicit coverage counts. */
export const RecentEnergyBalanceSchema = {
  $id: "RecentEnergyBalance",
  type: "object",
  additionalProperties: false,
  required: ["timezone", "days", "accumulatedBalanceKcal", "balanceDayCount",
    "averageWeightKg", "weightDayCount", "previousAverageWeightKg", "previousWeightDayCount"],
  properties: {
    timezone,
    days: { type: "array", items: energyBalanceDay, minItems: 7, maxItems: 7 },
    accumulatedBalanceKcal: nullableKcal,
    balanceDayCount: sevenDayCount,
    balanceCoverage: {
      type: "object",
      additionalProperties: false,
      required: ["provisionalDayCount", "confirmedDayCount", "unavailableDayCount", "confirmedAccumulatedBalanceKcal"],
      properties: {
        provisionalDayCount: sevenDayCount,
        confirmedDayCount: sevenDayCount,
        unavailableDayCount: sevenDayCount,
        confirmedAccumulatedBalanceKcal: nullableKcal
      }
    },
    averageWeightKg: { type: ["number", "null"] },
    weightDayCount: sevenDayCount,
    previousAverageWeightKg: { type: ["number", "null"] },
    previousWeightDayCount: sevenDayCount
  }
} as const;

/** Seven-day estimated balances and the coverage of both weight windows. */
export type RecentEnergyBalance = FromSchema<typeof RecentEnergyBalanceSchema>;
