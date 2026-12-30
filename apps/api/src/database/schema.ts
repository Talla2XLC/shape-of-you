import { sql } from "drizzle-orm";
import { garminHistorySources } from "../integrations/garmin-personal/history.js";
import type {
  ActivityDetailsPayload,
  ActivityDetailsIssue,
  CoachingPreferenceEdit,
  CoachingPreferences,
  CoachingSettingsHistoryEntry,
  CoachingSettingsSnapshot
} from "@shape-of-you/contracts";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
  type AnyPgColumn
} from "drizzle-orm/pg-core";
import type {
  DailyAssessmentMovement,
  DailyAssessmentPersonalBaseline,
  DailyAssessmentUsedFacts,
  DailyCompletionCriterionType,
  DailyCompletionOwnerDomain,
  DailyRecommendationCompletionState,
  DailyRecommendationEvidenceMode,
  DailyNextAction,
  DailyRecommendationFeedbackStatus
} from "@shape-of-you/contracts";
import type { DailyAssessmentPersonalCalculation } from "../domain/personalized-daily-assessment.js";

export const personKind = pgEnum("person_kind", ["real", "synthetic"]);
export const personStatus = pgEnum("person_status", ["active", "archived"]);
export const userStatus = pgEnum("user_status", ["active", "disabled"]);
export const personAccessRole = pgEnum("person_access_role", [
  "owner",
  "editor",
  "viewer",
  "coach"
]);
export const personAccessGrantStatus = pgEnum(
  "person_access_grant_status",
  ["active", "revoked"]
);
export const chatAssistantSurface = pgEnum("chat_assistant_surface", [
  "chatgpt_chat"
]);
export const chatAssistantBindingStatus = pgEnum(
  "chat_assistant_binding_status",
  ["active", "disabled"]
);
export const sourceChannel = pgEnum("source_channel", [
  "manual",
  "google_sheets",
  "import",
  "device",
  "account"
]);
export const dailyContextKind = pgEnum("daily_context_kind", [
  "general",
  "travel"
]);
export const baselineEligibility = pgEnum("baseline_eligibility", [
  "include",
  "exclude"
]);
export const evidencePurpose = pgEnum("evidence_purpose", [
  "person_context",
  "operational_verification"
]);
export const importDomain = pgEnum("import_domain", [
  "weight",
  "body",
  "nutrition",
  "training",
  "recovery"
]);
export const importMode = pgEnum("import_mode", ["apply", "reconcile"]);
export const importBatchStatus = pgEnum("import_batch_status", [
  "completed",
  "blocked"
]);
export const importRecordOutcome = pgEnum("import_record_outcome", [
  "created",
  "unchanged",
  "conflict",
  "invalid"
]);
export const weightImportRecordRole = pgEnum("weight_import_record_role", [
  "authority",
  "mirror",
  "target"
]);
export const weightTemporalPrecision = pgEnum("weight_temporal_precision", [
  "instant",
  "local_date"
]);
export const bodyMeasurementTemporalPrecision = pgEnum(
  "body_measurement_temporal_precision",
  ["instant", "local_date"]
);
export const workoutTemporalPrecision = pgEnum(
  "workout_temporal_precision",
  ["instant", "local_date"]
);
export const bodyMeasurementMetric = pgEnum("body_measurement_metric", [
  "waist",
  "chest",
  "hips",
  "thigh",
  "biceps"
]);
export const bodyMeasurementUnit = pgEnum("body_measurement_unit", ["cm"]);
export const physicalGoalStatus = pgEnum("physical_goal_status", [
  "draft",
  "active",
  "completed",
  "cancelled"
]);
export const physicalGoalMetric = pgEnum("physical_goal_metric", [
  "weight",
  "body_fat_percentage",
  "lean_mass",
  "waist",
  "chest",
  "hips",
  "thigh",
  "biceps"
]);
export const physicalGoalMode = pgEnum("physical_goal_mode", [
  "directional",
  "exact",
  "range",
  "dynamic"
]);
export const physicalGoalDirection = pgEnum("physical_goal_direction", [
  "decrease",
  "maintain",
  "increase"
]);
export const physicalGoalUnit = pgEnum("physical_goal_unit", [
  "kg",
  "percent",
  "cm"
]);
export const catalogVisibility = pgEnum("catalog_visibility", [
  "shared",
  "private"
]);
export const nutritionUnit = pgEnum("nutrition_unit", [
  "g",
  "ml",
  "serving",
  "piece"
]);
export const catalogSourceRecordStatus = pgEnum(
  "catalog_source_record_status",
  ["staged", "matched", "rejected"]
);
export const mealKind = pgEnum("meal_kind", [
  "breakfast",
  "lunch",
  "dinner",
  "snack",
  "other"
]);
export const mealTemporalPrecision = pgEnum("meal_temporal_precision", [
  "instant",
  "local_date"
]);
export const mealItemAmountKind = pgEnum("meal_item_amount_kind", [
  "unknown",
  "described",
  "quantified",
  "estimated"
]);
export const mealItemEstimateMethod = pgEnum("meal_item_estimate_method", [
  "text",
  "photo"
]);
export const trainingLoadBasis = pgEnum("training_load_basis", [
  "external_weight",
  "body_weight",
  "assisted"
]);
export const recoveryObservationKind = pgEnum("recovery_observation_kind", [
  "sleep",
  "metric",
  "subjective"
]);
export const recoveryObservationQuality = pgEnum("recovery_observation_quality", [
  "reliable",
  "estimated",
  "poor"
]);
export const recoveryObservationTemporalPrecision = pgEnum(
  "recovery_observation_temporal_precision",
  ["instant", "local_date"]
);
export const recoveryMetric = pgEnum("recovery_metric", [
  "hrv_rmssd",
  "resting_heart_rate",
  "night_heart_rate",
  "oxygen_saturation",
  "minimum_oxygen_saturation",
  "temperature_deviation",
  "respiration_rate",
  "body_battery",
  "body_battery_min",
  "body_battery_max",
  "sleep_score",
  "garmin_post_activity_recovery_time",
  "steps"
,
"stress_average","stress_maximum","stress_rest_minutes","stress_low_minutes","stress_medium_minutes","stress_high_minutes","stress_activity_minutes","stress_uncategorized_minutes","body_battery_charged","body_battery_drained","daily_respiration_rate","daily_respiration_rate_minimum","daily_respiration_rate_maximum","daily_oxygen_saturation","daily_minimum_oxygen_saturation"]);
export const recoveryMetricUnit = pgEnum("recovery_metric_unit", [
  "ms",
  "bpm",
  "percent",
  "celsius",
  "breaths_per_minute",
  "score",
  "count",
  "minute"
]);
export const recoveryConnectionStatus = pgEnum("recovery_connection_status", [
  "active",
  "disconnected"
]);
export const recoveryConsentStatus = pgEnum("recovery_consent_status", [
  "active",
  "revoked"
]);
export const recoveryRetentionMode = pgEnum("recovery_retention_mode", [
  "indefinite",
  "until"
]);
export const recoveryErasureReason = pgEnum("recovery_erasure_reason", [
  "user_request",
  "retention_expired"
]);
export const recoveryErasureStatus = pgEnum("recovery_erasure_status", [
  "pending",
  "processing",
  "completed"
]);
export const recoveryRiskLevel = pgEnum("recovery_risk_level", [
  "low",
  "moderate",
  "high",
  "blocked"
]);
export const recoveryAssessmentDataQuality = pgEnum(
  "recovery_assessment_data_quality",
  ["insufficient", "limited", "sufficient"]
);
export const integrationConnectionLifecycle = pgEnum(
  "integration_connection_lifecycle",
  ["active", "degraded", "disconnected"]
);
export const integrationSyncFailure = pgEnum("integration_sync_failure", [
  "authorization_required",
  "provider_rate_limited",
  "provider_timeout",
  "provider_unavailable",
  "provider_response_invalid",
  "cutover_source_stopped"
]);
export const integrationHistoricalImportStatus = pgEnum(
  "integration_historical_import_status",
  ["not_requested", "running", "completed", "failed"]
);
export const integrationInboxKind = pgEnum("integration_inbox_kind", [
  "wellness",
  "activity"
]);
export const integrationInboxStatus = pgEnum("integration_inbox_status", [
  "pending",
  "normalized",
  "failed"
]);
export const coachingRecommendationKind = pgEnum(
  "coaching_recommendation_kind",
  ["training_adjustment", "daily_next_action"]
);
export const dailyAssessmentStatus = pgEnum("daily_assessment_status", [
  "ready", "caution", "recovery_priority", "insufficient_data"
]);
export const dailyRecommendationFeedbackStatus = pgEnum(
  "daily_recommendation_feedback_status",
  ["accepted", "completed", "skipped", "too_heavy", "unsuitable"]
);
export const dailyCompletionCriterionType = pgEnum("daily_completion_criterion_type", [
  "weight_recorded", "meal_recorded", "program_workout_completed",
  "recovery_check_in_recorded", "steps_threshold_reached",
  "sleep_duration_reached", "training_program_confirmed", "manual_confirmation"
]);
export const dailyCompletionCriterionRole = pgEnum("daily_completion_criterion_role", [
  "required", "supporting"
]);
export const dailyCompletionOwnerDomain = pgEnum("daily_completion_owner_domain", [
  "weight", "nutrition", "training", "recovery", "coaching"
]);
export const dailyCompletionState = pgEnum("daily_completion_state", [
  "completed", "partially_completed", "not_completed", "unknown"
]);
export const dailyCompletionEvidenceMode = pgEnum("daily_completion_evidence_mode", [
  "observed", "self_reported", "partially_observed", "unknown"
]);
export const dailyCompletionResultStatus = pgEnum("daily_completion_result_status", [
  "satisfied", "partial", "unknown"
]);
export const dailyCompletionFreshness = pgEnum("daily_completion_freshness", [
  "fresh", "stale", "unknown"
]);
export const dailyCompletionCompleteness = pgEnum("daily_completion_completeness", [
  "complete", "partial", "unknown"
]);
export const coachingTrainingAdjustmentAction = pgEnum(
  "coaching_training_adjustment_action",
  ["hold", "target_weight", "repetition_range"]
);
export const coachingTrainingAdjustmentReason = pgEnum(
  "coaching_training_adjustment_reason",
  ["hard_stop", "low_confidence", "high_risk", "moderate_risk", "maintain"]
);
export const coachingDecisionOutcome = pgEnum("coaching_decision_outcome", [
  "accepted",
  "rejected"
]);
export const intakeParsingStatus = pgEnum("intake_parsing_status", [
  "queued",
  "processing",
  "parsed",
  "failed"
]);
export const intakeItemKind = pgEnum("intake_item_kind", [
  "weight_measurement"
]);
export const intakeItemStatus = pgEnum("intake_item_status", [
  "needs_clarification",
  "awaiting_confirmation",
  "queued",
  "processing",
  "completed",
  "rejected",
  "failed"
]);
export const intakeJobKind = pgEnum("intake_job_kind", [
  "parse_request",
  "parse_clarification",
  "route_item"
]);
export const intakeJobStatus = pgEnum("intake_job_status", [
  "available",
  "leased",
  "completed",
  "dead"
]);
export const intakeTimelineEvent = pgEnum("intake_timeline_event", [
  "received",
  "parsing_started",
  "items_parsed",
  "clarification_requested",
  "clarification_submitted",
  "confirmed",
  "rejected",
  "routing_started",
  "completed",
  "retry_scheduled",
  "failed"
]);

function physicalGoalVersionOwnershipColumns(): [
  AnyPgColumn,
  AnyPgColumn,
  AnyPgColumn
] {
  return [
    physicalGoalVersions.id,
    physicalGoalVersions.goalId,
    physicalGoalVersions.personId
  ];
}

function nutritionBrandVersionOwnershipColumns(): [
  AnyPgColumn,
  AnyPgColumn
] {
  return [nutritionBrandVersions.id, nutritionBrandVersions.brandId];
}

function nutritionIngredientVersionOwnershipColumns(): [
  AnyPgColumn,
  AnyPgColumn
] {
  return [
    nutritionIngredientVersions.id,
    nutritionIngredientVersions.ingredientId
  ];
}

function nutritionFoodVersionOwnershipColumns(): [
  AnyPgColumn,
  AnyPgColumn
] {
  return [nutritionFoodVersions.id, nutritionFoodVersions.foodId];
}

function trainingExerciseVersionOwnershipColumns(): [
  AnyPgColumn,
  AnyPgColumn
] {
  return [trainingExerciseVersions.id, trainingExerciseVersions.exerciseId];
}

function trainingProgramVersionOwnershipColumns(): [
  AnyPgColumn,
  AnyPgColumn,
  AnyPgColumn
] {
  return [
    trainingProgramVersions.id,
    trainingProgramVersions.programId,
    trainingProgramVersions.personId
  ];
}

/** Carb evidence basis retained on immutable nutrition snapshots. */
export const nutritionCarbsBasis = pgEnum("nutrition_carbs_basis", ["available", "total_including_fiber", "available_with_polyols"]);
/** Source of saved or derived energy values. */
export const nutritionCaloriesSource = pgEnum("nutrition_calories_source", ["declared", "estimated", "calculated"]);

function extendedNutrientColumns() {
  return {
    fiberG: numeric("fiber_g", { precision: 12, scale: 3 }),
    alcoholG: numeric("alcohol_g", { precision: 12, scale: 3 }),
    carbsBasis: nutritionCarbsBasis("carbs_basis"),
    caloriesSource: nutritionCaloriesSource("calories_source")
  };
}

export const persons = pgTable("persons", {
  id: uuid("id").defaultRandom().primaryKey(),
  kind: personKind("kind").default("real").notNull(),
  status: personStatus("status").default("active").notNull(),
  timezone: varchar("timezone", { length: 64 }),
  fiberTargetG: numeric("fiber_target_g", { precision: 8, scale: 3 }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
    .defaultNow()
    .notNull()
}, (table) => [check("persons_fiber_target_range", sql`${table.fiberTargetG} > 0 AND ${table.fiberTargetG} <= 1000`)]);

/** Durable rules for the Person's LLM Coach across authorized clients. */
export const adaptiveCoachingRules = pgTable("adaptive_coaching_rules", {
  personId: uuid("person_id").primaryKey().references(() => persons.id),
  revision: integer("revision").notNull(),
  mode: text("mode").$type<"adaptive">(),
  strengthSessionsMin: integer("strength_sessions_min"),
  strengthSessionsMax: integer("strength_sessions_max"),
  moderateAerobicMinutesTarget: integer("moderate_aerobic_minutes_target"),
  gradualAerobicBuild: boolean("gradual_aerobic_build"),
  preserveProgram: boolean("preserve_program"),
  preferences: jsonb("preferences").$type<CoachingPreferences>().notNull().default({})
}, (table) => [
  check("adaptive_coaching_rules_revision_check", sql`${table.revision} > 0`),
  check("adaptive_coaching_rules_mode_check", sql`${table.mode} = 'adaptive'`),
  check("adaptive_coaching_rules_strength_check", sql`${table.strengthSessionsMin} >= 0 AND ${table.strengthSessionsMax} >= ${table.strengthSessionsMin}`),
  check("adaptive_coaching_rules_aerobic_check", sql`${table.moderateAerobicMinutesTarget} >= 0`),
  check("adaptive_coaching_rules_complete_block", sql`num_nonnulls(${table.mode}, ${table.strengthSessionsMin},
    ${table.strengthSessionsMax}, ${table.moderateAerobicMinutesTarget}, ${table.gradualAerobicBuild},
    ${table.preserveProgram}) IN (0, 6)`),
  check("adaptive_coaching_preferences_object", sql`jsonb_typeof(${table.preferences}) = 'object'`)
]);

/** Effective changes and idempotent command receipts for the same Person-owned profile. */
export const coachingSettingsJournal = pgTable("coaching_settings_journal", {
  id: uuid("id").defaultRandom().primaryKey(),
  personId: uuid("person_id").notNull(),
  revision: integer("revision").notNull(),
  changed: boolean("changed").notNull(),
  source: text("source").$type<CoachingSettingsHistoryEntry["source"]>().notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true, mode: "date" }).notNull(),
  before: jsonb("before").$type<CoachingSettingsSnapshot>(),
  after: jsonb("after").$type<CoachingSettingsSnapshot>().notNull(),
  idempotencyKey: varchar("idempotency_key", { length: 128 }),
  edits: jsonb("edits").$type<readonly CoachingPreferenceEdit[]>()
}, (table) => [
  foreignKey({
    name: "coach_settings_journal_profile_fk",
    columns: [table.personId],
    foreignColumns: [adaptiveCoachingRules.personId]
  }),
  unique("coach_settings_journal_person_key").on(table.personId, table.idempotencyKey),
  uniqueIndex("coach_settings_journal_effective_rev").on(table.personId, table.revision).where(sql`${table.changed}`),
  check("coach_settings_journal_source", sql`(
    ${table.source} = 'mcp' AND ${table.idempotencyKey} IS NOT NULL AND ${table.edits} IS NOT NULL AND ${table.before} IS NOT NULL
  ) OR (
    ${table.source} IN ('migration', 'legacy_mcp') AND ${table.changed} AND ${table.idempotencyKey} IS NULL AND ${table.edits} IS NULL
    AND (${table.before} IS NULL) = (${table.source} = 'migration')
  )`)
]);

/** Person-owned pointer to one externally hosted assistant conversation. */
export const chatAssistantConversationBindings = pgTable(
  "chat_assistant_conversation_bindings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id")
      .notNull()
      .references(() => persons.id),
    surface: chatAssistantSurface("surface").notNull(),
    externalConversationId: varchar("external_conversation_id", {
      length: 128
    }).notNull(),
    status: chatAssistantBindingStatus("status").default("active").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull()
  },
  (table) => [
    uniqueIndex("chat_assistant_binding_active_uq")
      .on(table.personId, table.surface)
      .where(sql`${table.status} = 'active'`),
    check(
      "chat_assistant_binding_external_id_shape",
      sql`${table.externalConversationId} ~ '^[A-Za-z0-9_-]{16,128}$'`
    )
  ]
);

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  status: userStatus("status").default("active").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
    .defaultNow()
    .notNull()
});

/** API-owned binding from one trusted external Identity subject to one User. */
export const identitySubjectMappings = pgTable(
  "identity_subject_mappings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    issuer: varchar("issuer", { length: 512 }).notNull(),
    subject: varchar("subject", { length: 512 }).notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull()
  },
  (table) => [
    unique("id_subj_map_iss_sub_uq").on(table.issuer, table.subject),
    unique("id_subj_map_user_iss_uq").on(table.userId, table.issuer),
    check("id_subj_map_issuer_nonempty", sql`length(btrim(${table.issuer})) > 0`),
    check("id_subj_map_subject_nonempty", sql`length(btrim(${table.subject})) > 0`)
  ]
);

export const personAccessGrants = pgTable(
  "person_access_grants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id")
      .notNull()
      .references(() => persons.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    role: personAccessRole("role").notNull(),
    status: personAccessGrantStatus("status").default("active").notNull(),
    grantedAt: timestamp("granted_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull(),
    revokedAt: timestamp("revoked_at", {
      withTimezone: true,
      mode: "date"
    })
  },
  (table) => [
    uniqueIndex("person_access_grants_active_role_uq")
      .on(table.personId, table.userId, table.role)
      .where(sql`${table.status} = 'active'`),
    check(
      "person_access_grants_revocation_state",
      sql`(${table.status} = 'active' AND ${table.revokedAt} IS NULL) OR (${table.status} = 'revoked' AND ${table.revokedAt} IS NOT NULL)`
    )
  ]
);

export const importBatches = pgTable(
  "import_batches",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id")
      .notNull()
      .references(() => persons.id),
    domain: importDomain("domain").notNull(),
    mode: importMode("mode").notNull(),
    sourceSystem: varchar("source_system", { length: 64 }).notNull(),
    sourceContainerId: varchar("source_container_id", { length: 128 }).notNull(),
    sourceManifestChecksum: varchar("source_manifest_checksum", {
      length: 64
    }).notNull(),
    targetStateChecksum: varchar("target_state_checksum", {
      length: 64
    }).notNull(),
    status: importBatchStatus("status").notNull(),
    createdCount: integer("created_count").notNull(),
    unchangedCount: integer("unchanged_count").notNull(),
    conflictCount: integer("conflict_count").notNull(),
    invalidCount: integer("invalid_count").notNull(),
    startedAt: timestamp("started_at", {
      withTimezone: true,
      mode: "date"
    }).notNull(),
    completedAt: timestamp("completed_at", {
      withTimezone: true,
      mode: "date"
    }).notNull(),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    unique("import_batches_id_person_uq").on(table.id, table.personId),
    uniqueIndex("import_batches_comparison_uq").on(
      table.personId,
      table.domain,
      table.mode,
      table.sourceSystem,
      table.sourceContainerId,
      table.sourceManifestChecksum,
      table.targetStateChecksum
    ),
    check(
      "import_batches_nonnegative_counts",
      sql`${table.createdCount} >= 0 AND ${table.unchangedCount} >= 0 AND ${table.conflictCount} >= 0 AND ${table.invalidCount} >= 0`
    ),
    check(
      "import_batches_status_outcomes",
      sql`${table.status} = 'completed' OR (${table.status} = 'blocked' AND (${table.conflictCount} > 0 OR ${table.invalidCount} > 0))`
    ),
    check(
      "import_batches_completion_order",
      sql`${table.completedAt} >= ${table.startedAt}`
    )
  ]
);

export const sourceReferences = pgTable(
  "source_references",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id")
      .notNull()
      .references(() => persons.id),
    channel: sourceChannel("channel").notNull(),
    evidencePurpose: evidencePurpose("evidence_purpose")
      .default("person_context")
      .notNull(),
    externalSystem: varchar("external_system", { length: 128 }),
    externalRecordId: varchar("external_record_id", { length: 512 }),
    occurredAt: timestamp("occurred_at", {
      withTimezone: true,
      mode: "date"
    }),
    importBatchId: uuid("import_batch_id"),
    checksum: varchar("checksum", { length: 128 }),
    rawSnapshot: jsonb("raw_snapshot").$type<unknown>(),
    containsSensitiveData: boolean("contains_sensitive_data")
      .default(false)
      .notNull(),
    ingestedAt: timestamp("ingested_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    unique("source_references_id_person_uq").on(table.id, table.personId),
    foreignKey({
      name: "source_references_import_batch_same_person_fk",
      columns: [table.importBatchId, table.personId],
      foreignColumns: [importBatches.id, importBatches.personId]
    }),
    check(
      "source_references_external_pair",
      sql`(${table.externalSystem} IS NULL) = (${table.externalRecordId} IS NULL)`
    )
  ]
);

/** Narrow append-only Person-local context fact; it owns no other daily facts. */
export const dailyContextNotes = pgTable(
  "daily_context_notes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id")
      .notNull()
      .references(() => persons.id),
    localDate: date("local_date", { mode: "string" }).notNull(),
    timezone: varchar("timezone", { length: 64 }).notNull(),
    text: text("text").notNull(),
    contextKind: dailyContextKind("context_kind").default("general").notNull(),
    baselineEligibility: baselineEligibility("baseline_eligibility")
      .default("include")
      .notNull(),
    source: sourceChannel("source").notNull(),
    sourceReferenceId: uuid("source_reference_id").notNull(),
    dedupeKey: varchar("dedupe_key", { length: 256 }).notNull(),
    confidence: numeric("confidence", { precision: 4, scale: 3 }),
    supersedesId: uuid("supersedes_id"),
    correctionReason: varchar("correction_reason", { length: 512 }),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    unique("daily_context_notes_id_person_uq").on(table.id, table.personId),
    foreignKey({
      name: "daily_context_notes_source_person_fk",
      columns: [table.sourceReferenceId, table.personId],
      foreignColumns: [sourceReferences.id, sourceReferences.personId]
    }),
    foreignKey({
      name: "daily_context_notes_supersedes_person_fk",
      columns: [table.supersedesId, table.personId],
      foreignColumns: [table.id, table.personId]
    }),
    uniqueIndex("daily_context_notes_person_source_dedupe_uq").on(
      table.personId,
      table.source,
      table.dedupeKey
    ),
    uniqueIndex("daily_context_notes_supersedes_uq")
      .on(table.supersedesId)
      .where(sql`${table.supersedesId} IS NOT NULL`),
    index("daily_context_notes_person_date_idx").on(
      table.personId,
      table.localDate,
      table.createdAt
    ),
    check("daily_context_notes_text_nonempty", sql`length(${table.text}) > 0`),
    check(
      "daily_context_notes_baseline_eligibility",
      sql`(${table.contextKind} = 'travel' AND ${table.baselineEligibility} = 'exclude') OR (${table.contextKind} = 'general' AND ${table.baselineEligibility} = 'include')`
    ),
    check(
      "daily_context_notes_confidence_range",
      sql`${table.confidence} IS NULL OR (${table.confidence} >= 0 AND ${table.confidence} <= 1)`
    ),
    check(
      "daily_context_notes_correction_shape",
      sql`(${table.supersedesId} IS NULL AND ${table.correctionReason} IS NULL) OR (${table.supersedesId} IS NOT NULL AND ${table.correctionReason} IS NOT NULL)`
    ),
    check(
      "daily_context_notes_no_self_supersession",
      sql`${table.supersedesId} IS NULL OR ${table.supersedesId} <> ${table.id}`
    )
  ]
);

export const weightMeasurements = pgTable(
  "weight_measurements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id")
      .notNull()
      .references(() => persons.id),
    measuredAt: timestamp("measured_at", {
      withTimezone: true,
      mode: "date"
    }),
    temporalPrecision: weightTemporalPrecision("temporal_precision")
      .default("instant")
      .notNull(),
    localDate: date("local_date", { mode: "string" }).notNull(),
    timezone: varchar("timezone", { length: 64 }).notNull(),
    weightKg: numeric("weight_kg", { precision: 6, scale: 3 }).notNull(),
    integrationConnectionId: uuid("integration_connection_id"),
    integrationConsentId: uuid("integration_consent_id"),
    integrationSourceIdentity: varchar("integration_source_identity", { length: 256 }),
    source: sourceChannel("source").notNull(),
    sourceReferenceId: uuid("source_reference_id").notNull(),
    dedupeKey: varchar("dedupe_key", { length: 256 }).notNull(),
    confidence: numeric("confidence", { precision: 4, scale: 3 }),
    supersedesId: uuid("supersedes_id"),
    correctionReason: varchar("correction_reason", { length: 512 }),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({name:"weight_integration_connection_fk",columns:[table.integrationConnectionId,table.personId],foreignColumns:[integrationConnections.id,integrationConnections.personId]}),
    foreignKey({name:"weight_integration_consent_fk",columns:[table.integrationConsentId,table.personId],foreignColumns:[recoveryConsents.id,recoveryConsents.personId]}),
    unique("weight_measurements_id_person_uq").on(table.id, table.personId),
    foreignKey({
      name: "weight_measurements_supersedes_same_person_fk",
      columns: [table.supersedesId, table.personId],
      foreignColumns: [table.id, table.personId]
    }),
    foreignKey({
      name: "weight_measurements_source_reference_same_person_fk",
      columns: [table.sourceReferenceId, table.personId],
      foreignColumns: [sourceReferences.id, sourceReferences.personId]
    }),
    uniqueIndex("weight_measurements_person_source_dedupe_uq").on(
      table.personId,
      table.source,
      table.dedupeKey
    ),
    uniqueIndex("weight_measurements_supersedes_uq")
      .on(table.supersedesId)
      .where(sql`${table.supersedesId} IS NOT NULL`),
    index("weight_measurements_person_date_idx").on(table.personId, table.localDate),
    check(
      "weight_measurements_weight_kg_range",
      sql`${table.weightKg} >= 0.500 AND ${table.weightKg} <= 700.000`
    ),
    check(
      "weight_measurements_temporal_shape",
      sql`(${table.temporalPrecision} = 'instant' AND ${table.measuredAt} IS NOT NULL) OR (${table.temporalPrecision} = 'local_date' AND ${table.measuredAt} IS NULL)`
    ),
    check(
      "weight_measurements_confidence_range",
      sql`${table.confidence} IS NULL OR (${table.confidence} >= 0 AND ${table.confidence} <= 1)`
    ),
    check(
      "weight_measurements_correction_shape",
      sql`(${table.supersedesId} IS NULL AND ${table.correctionReason} IS NULL) OR (${table.supersedesId} IS NOT NULL AND ${table.correctionReason} IS NOT NULL)`
    ),
    check(
      "weight_measurements_no_self_supersession",
      sql`${table.supersedesId} IS NULL OR ${table.supersedesId} <> ${table.id}`
    )
  ]
);

export const weightImportRecords = pgTable(
  "weight_import_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    batchId: uuid("batch_id").notNull(),
    personId: uuid("person_id").notNull(),
    role: weightImportRecordRole("role").notNull(),
    sourceSheetId: integer("source_sheet_id"),
    sourceLocator: varchar("source_locator", { length: 128 }).notNull(),
    sourceLocalDate: date("source_local_date", { mode: "string" }),
    sourceChecksum: varchar("source_checksum", { length: 64 }),
    normalizedLocalDate: date("normalized_local_date", { mode: "string" }),
    normalizedWeightKg: numeric("normalized_weight_kg", {
      precision: 6,
      scale: 3
    }),
    outcome: importRecordOutcome("outcome").notNull(),
    findingCode: varchar("finding_code", { length: 64 }).notNull(),
    targetMeasurementId: uuid("target_measurement_id"),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "weight_import_records_batch_same_person_fk",
      columns: [table.batchId, table.personId],
      foreignColumns: [importBatches.id, importBatches.personId]
    }),
    foreignKey({
      name: "weight_import_records_target_same_person_fk",
      columns: [table.targetMeasurementId, table.personId],
      foreignColumns: [weightMeasurements.id, weightMeasurements.personId]
    }),
    uniqueIndex("weight_import_records_batch_locator_code_uq").on(
      table.batchId,
      table.role,
      table.sourceLocator,
      table.findingCode
    ),
    check(
      "weight_import_records_weight_range",
      sql`${table.normalizedWeightKg} IS NULL OR (${table.normalizedWeightKg} >= 0.500 AND ${table.normalizedWeightKg} <= 700.000)`
    ),
    check(
      "weight_import_records_valid_shape",
      sql`${table.outcome} IN ('conflict', 'invalid') OR (${table.normalizedLocalDate} IS NOT NULL AND ${table.normalizedWeightKg} IS NOT NULL AND ${table.sourceChecksum} IS NOT NULL)`
    )
  ]
);

export const bodyMeasurementSessions = pgTable(
  "body_measurement_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id")
      .notNull()
      .references(() => persons.id),
    measuredAt: timestamp("measured_at", {
      withTimezone: true,
      mode: "date"
    }),
    temporalPrecision: bodyMeasurementTemporalPrecision("temporal_precision")
      .default("instant")
      .notNull(),
    localDate: date("local_date", { mode: "string" }).notNull(),
    timezone: varchar("timezone", { length: 64 }).notNull(),
    source: sourceChannel("source").notNull(),
    sourceReferenceId: uuid("source_reference_id").notNull(),
    dedupeKey: varchar("dedupe_key", { length: 256 }).notNull(),
    confidence: numeric("confidence", { precision: 4, scale: 3 }),
    photoMediaId: uuid("photo_media_id"),
    note: text("note"),
    supersedesId: uuid("supersedes_id"),
    correctionReason: varchar("correction_reason", { length: 512 }),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    unique("body_measurement_sessions_id_person_uq").on(
      table.id,
      table.personId
    ),
    foreignKey({
      name: "body_measurement_sessions_supersedes_same_person_fk",
      columns: [table.supersedesId, table.personId],
      foreignColumns: [table.id, table.personId]
    }),
    foreignKey({
      name: "body_measurement_sessions_source_reference_same_person_fk",
      columns: [table.sourceReferenceId, table.personId],
      foreignColumns: [sourceReferences.id, sourceReferences.personId]
    }),
    uniqueIndex("body_measurement_sessions_person_source_dedupe_uq").on(
      table.personId,
      table.source,
      table.dedupeKey
    ),
    uniqueIndex("body_measurement_sessions_supersedes_uq")
      .on(table.supersedesId)
      .where(sql`${table.supersedesId} IS NOT NULL`),
    check(
      "body_measurement_sessions_temporal_shape",
      sql`(${table.temporalPrecision} = 'instant' AND ${table.measuredAt} IS NOT NULL) OR (${table.temporalPrecision} = 'local_date' AND ${table.measuredAt} IS NULL)`
    ),
    check(
      "body_measurement_sessions_confidence_range",
      sql`${table.confidence} IS NULL OR (${table.confidence} >= 0 AND ${table.confidence} <= 1)`
    ),
    check(
      "body_measurement_sessions_correction_shape",
      sql`(${table.supersedesId} IS NULL AND ${table.correctionReason} IS NULL) OR (${table.supersedesId} IS NOT NULL AND ${table.correctionReason} IS NOT NULL)`
    ),
    check(
      "body_measurement_sessions_no_self_supersession",
      sql`${table.supersedesId} IS NULL OR ${table.supersedesId} <> ${table.id}`
    )
  ]
);

export const bodyMeasurementValues = pgTable(
  "body_measurement_values",
  {
    sessionId: uuid("session_id").notNull(),
    metric: bodyMeasurementMetric("metric").notNull(),
    value: numeric("value", { precision: 6, scale: 2 }).notNull(),
    unit: bodyMeasurementUnit("unit").default("cm").notNull()
  },
  (table) => [
    foreignKey({
      name: "body_values_session_fk",
      columns: [table.sessionId],
      foreignColumns: [bodyMeasurementSessions.id]
    }).onDelete("cascade"),
    unique("body_measurement_values_session_metric_uq").on(
      table.sessionId,
      table.metric
    ),
    check(
      "body_measurement_values_range",
      sql`${table.value} >= 1.00 AND ${table.value} <= 500.00`
    )
  ]
);

export const bodyImportRecords = pgTable(
  "body_import_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    batchId: uuid("batch_id").notNull(),
    personId: uuid("person_id").notNull(),
    sourceSheetId: integer("source_sheet_id"),
    sourceLocator: varchar("source_locator", { length: 128 }).notNull(),
    sourceMeasurementId: varchar("source_measurement_id", { length: 512 }),
    sourceLocalDate: date("source_local_date", { mode: "string" }),
    sourceChecksum: varchar("source_checksum", { length: 64 }),
    normalizedLocalDate: date("normalized_local_date", { mode: "string" }),
    normalizedNote: text("normalized_note"),
    normalizedSource: varchar("normalized_source", { length: 256 }),
    outcome: importRecordOutcome("outcome").notNull(),
    findingCode: varchar("finding_code", { length: 64 }).notNull(),
    targetSessionId: uuid("target_session_id"),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "body_import_records_batch_same_person_fk",
      columns: [table.batchId, table.personId],
      foreignColumns: [importBatches.id, importBatches.personId]
    }),
    foreignKey({
      name: "body_import_records_target_same_person_fk",
      columns: [table.targetSessionId, table.personId],
      foreignColumns: [bodyMeasurementSessions.id, bodyMeasurementSessions.personId]
    }),
    uniqueIndex("body_import_records_batch_locator_code_uq").on(
      table.batchId,
      table.sourceLocator,
      table.findingCode
    ),
    check(
      "body_import_records_valid_shape",
      sql`${table.outcome} IN ('conflict', 'invalid') OR (${table.sourceMeasurementId} IS NOT NULL AND ${table.normalizedLocalDate} IS NOT NULL AND ${table.sourceChecksum} IS NOT NULL)`
    )
  ]
);

export const bodyImportRecordValues = pgTable(
  "body_import_record_values",
  {
    recordId: uuid("record_id").notNull(),
    metric: bodyMeasurementMetric("metric").notNull(),
    value: numeric("value", { precision: 6, scale: 2 }).notNull(),
    unit: bodyMeasurementUnit("unit").default("cm").notNull()
  },
  (table) => [
    foreignKey({
      name: "body_import_record_values_record_fk",
      columns: [table.recordId],
      foreignColumns: [bodyImportRecords.id]
    }).onDelete("cascade"),
    unique("body_import_record_values_record_metric_uq").on(
      table.recordId,
      table.metric
    ),
    check(
      "body_import_record_values_range",
      sql`${table.value} >= 1.00 AND ${table.value} <= 500.00`
    )
  ]
);

export const physicalGoals = pgTable(
  "physical_goals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id")
      .notNull()
      .references(() => persons.id),
    status: physicalGoalStatus("status").default("draft").notNull(),
    currentVersionId: uuid("current_version_id"),
    source: sourceChannel("source").notNull(),
    dedupeKey: varchar("dedupe_key", { length: 256 }).notNull(),
    lockVersion: integer("lock_version").default(0).notNull(),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull(),
    activatedAt: timestamp("activated_at", {
      withTimezone: true,
      mode: "date"
    }),
    completedAt: timestamp("completed_at", {
      withTimezone: true,
      mode: "date"
    }),
    cancelledAt: timestamp("cancelled_at", {
      withTimezone: true,
      mode: "date"
    })
  },
  (table) => [
    unique("physical_goals_id_person_uq").on(table.id, table.personId),
    foreignKey({
      name: "physical_goals_current_version_same_goal_person_fk",
      columns: [table.currentVersionId, table.id, table.personId],
      foreignColumns: physicalGoalVersionOwnershipColumns()
    }),
    uniqueIndex("physical_goals_person_source_dedupe_uq").on(
      table.personId,
      table.source,
      table.dedupeKey
    ),
    check(
      "physical_goals_lifecycle_timestamps",
      sql`(${table.status} = 'draft' AND ${table.activatedAt} IS NULL AND ${table.completedAt} IS NULL AND ${table.cancelledAt} IS NULL)
          OR (${table.status} = 'active' AND ${table.activatedAt} IS NOT NULL AND ${table.completedAt} IS NULL AND ${table.cancelledAt} IS NULL)
          OR (${table.status} = 'completed' AND ${table.completedAt} IS NOT NULL AND ${table.cancelledAt} IS NULL)
          OR (${table.status} = 'cancelled' AND ${table.cancelledAt} IS NOT NULL AND ${table.completedAt} IS NULL)`
    )
  ]
);

export const physicalGoalVersions = pgTable(
  "physical_goal_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    goalId: uuid("goal_id").notNull(),
    personId: uuid("person_id")
      .notNull()
      .references(() => persons.id),
    version: integer("version").notNull(),
    intent: text("intent").notNull(),
    effectiveFrom: date("effective_from", { mode: "string" }),
    targetDate: date("target_date", { mode: "string" }),
    source: sourceChannel("source").notNull(),
    sourceReferenceId: uuid("source_reference_id").notNull(),
    dedupeKey: varchar("dedupe_key", { length: 256 }).notNull(),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    unique("physical_goal_versions_id_goal_person_uq").on(
      table.id,
      table.goalId,
      table.personId
    ),
    unique("physical_goal_versions_goal_version_uq").on(
      table.goalId,
      table.version
    ),
    uniqueIndex("physical_goal_versions_goal_source_dedupe_uq").on(
      table.goalId,
      table.source,
      table.dedupeKey
    ),
    foreignKey({
      name: "physical_goal_versions_same_goal_person_fk",
      columns: [table.goalId, table.personId],
      foreignColumns: [physicalGoals.id, physicalGoals.personId]
    }).onDelete("cascade"),
    foreignKey({
      name: "physical_goal_versions_source_reference_same_person_fk",
      columns: [table.sourceReferenceId, table.personId],
      foreignColumns: [sourceReferences.id, sourceReferences.personId]
    }),
    check(
      "physical_goal_versions_dates",
      sql`${table.targetDate} IS NULL OR ${table.effectiveFrom} IS NULL OR ${table.targetDate} >= ${table.effectiveFrom}`
    ),
    check(
      "physical_goal_versions_version_positive",
      sql`${table.version} > 0`
    )
  ]
);

export const physicalGoalCriteria = pgTable(
  "physical_goal_criteria",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    goalVersionId: uuid("goal_version_id").notNull(),
    position: smallint("position").notNull(),
    metric: physicalGoalMetric("metric").notNull(),
    mode: physicalGoalMode("mode").notNull(),
    direction: physicalGoalDirection("direction"),
    targetValue: numeric("target_value", { precision: 9, scale: 3 }),
    minimumValue: numeric("minimum_value", { precision: 9, scale: 3 }),
    maximumValue: numeric("maximum_value", { precision: 9, scale: 3 }),
    unit: physicalGoalUnit("unit").notNull()
  },
  (table) => [
    foreignKey({
      name: "goal_criteria_version_fk",
      columns: [table.goalVersionId],
      foreignColumns: [physicalGoalVersions.id]
    }).onDelete("cascade"),
    unique("physical_goal_criteria_version_position_uq").on(
      table.goalVersionId,
      table.position
    ),
    check(
      "physical_goal_criteria_position_positive",
      sql`${table.position} > 0`
    ),
    check(
      "physical_goal_criteria_metric_unit",
      sql`(${table.metric} IN ('weight', 'lean_mass') AND ${table.unit} = 'kg')
          OR (${table.metric} = 'body_fat_percentage' AND ${table.unit} = 'percent')
          OR (${table.metric} IN ('waist', 'chest', 'hips', 'thigh', 'biceps') AND ${table.unit} = 'cm')`
    ),
    check(
      "physical_goal_criteria_mode_shape",
      sql`(${table.mode} = 'directional' AND ${table.direction} IS NOT NULL AND ${table.targetValue} IS NULL AND ${table.minimumValue} IS NULL AND ${table.maximumValue} IS NULL)
          OR (${table.mode} = 'exact' AND ${table.direction} IS NULL AND ${table.targetValue} IS NOT NULL AND ${table.minimumValue} IS NULL AND ${table.maximumValue} IS NULL)
          OR (${table.mode} = 'range' AND ${table.direction} IS NULL AND ${table.targetValue} IS NULL AND ${table.minimumValue} IS NOT NULL AND ${table.maximumValue} IS NOT NULL AND ${table.minimumValue} <= ${table.maximumValue})
          OR (${table.mode} = 'dynamic' AND ${table.targetValue} IS NULL AND ${table.minimumValue} IS NULL AND ${table.maximumValue} IS NULL)`
    )
  ]
);

export const nutritionCatalogSources = pgTable(
  "nutrition_catalog_sources",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    key: varchar("key", { length: 128 }).notNull(),
    name: varchar("name", { length: 256 }).notNull(),
    licenseName: varchar("license_name", { length: 256 }),
    termsUrl: text("terms_url"),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    unique("nutrition_catalog_sources_key_uq").on(table.key)
  ]
);

export const nutritionCatalogSourceRecords = pgTable(
  "nutrition_catalog_source_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sourceId: uuid("source_id").notNull(),
    externalRecordId: varchar("external_record_id", {
      length: 512
    }).notNull(),
    fetchedAt: timestamp("fetched_at", {
      withTimezone: true,
      mode: "date"
    }).notNull(),
    checksum: varchar("checksum", { length: 128 }).notNull(),
    parserVersion: varchar("parser_version", { length: 128 }).notNull(),
    status: catalogSourceRecordStatus("status").default("staged").notNull(),
    rawSnapshot: jsonb("raw_snapshot").$type<unknown>(),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "nutrition_source_record_source_fk",
      columns: [table.sourceId],
      foreignColumns: [nutritionCatalogSources.id]
    }),
    unique("nutrition_source_records_source_external_uq").on(
      table.sourceId,
      table.externalRecordId
    )
  ]
);

export const nutritionBrands = pgTable(
  "nutrition_brands",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    visibility: catalogVisibility("visibility").notNull(),
    ownerPersonId: uuid("owner_person_id"),
    currentVersionId: uuid("current_version_id"),
    lockVersion: integer("lock_version").default(0).notNull(),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "nutrition_brand_owner_fk",
      columns: [table.ownerPersonId],
      foreignColumns: [persons.id]
    }),
    foreignKey({
      name: "nutrition_brand_current_version_fk",
      columns: [table.currentVersionId, table.id],
      foreignColumns: nutritionBrandVersionOwnershipColumns()
    }),
    check(
      "nutrition_brands_visibility_owner",
      sql`(${table.visibility} = 'shared' AND ${table.ownerPersonId} IS NULL)
          OR (${table.visibility} = 'private' AND ${table.ownerPersonId} IS NOT NULL)`
    )
  ]
);

export const nutritionBrandVersions = pgTable(
  "nutrition_brand_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    brandId: uuid("brand_id").notNull(),
    version: integer("version").notNull(),
    name: varchar("name", { length: 256 }).notNull(),
    type: varchar("type", { length: 256 }),
    note: text("note"),
    sourceRecordId: uuid("source_record_id"),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "nutrition_brand_version_brand_fk",
      columns: [table.brandId],
      foreignColumns: [nutritionBrands.id]
    }).onDelete("cascade"),
    foreignKey({
      name: "nutrition_brand_version_source_fk",
      columns: [table.sourceRecordId],
      foreignColumns: [nutritionCatalogSourceRecords.id]
    }),
    unique("nutrition_brand_versions_brand_version_uq").on(
      table.brandId,
      table.version
    ),
    unique("nutrition_brand_versions_id_brand_uq").on(
      table.id,
      table.brandId
    ),
    check(
      "nutrition_brand_versions_version_positive",
      sql`${table.version} > 0`
    )
  ]
);

export const nutritionIngredients = pgTable(
  "nutrition_ingredients",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    visibility: catalogVisibility("visibility").notNull(),
    ownerPersonId: uuid("owner_person_id"),
    currentVersionId: uuid("current_version_id"),
    lockVersion: integer("lock_version").default(0).notNull(),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "nutrition_ingredient_owner_fk",
      columns: [table.ownerPersonId],
      foreignColumns: [persons.id]
    }),
    foreignKey({
      name: "nutrition_ingredient_current_version_fk",
      columns: [table.currentVersionId, table.id],
      foreignColumns: nutritionIngredientVersionOwnershipColumns()
    }),
    check(
      "nutrition_ingredients_visibility_owner",
      sql`(${table.visibility} = 'shared' AND ${table.ownerPersonId} IS NULL)
          OR (${table.visibility} = 'private' AND ${table.ownerPersonId} IS NOT NULL)`
    )
  ]
);

export const nutritionIngredientVersions = pgTable(
  "nutrition_ingredient_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ingredientId: uuid("ingredient_id").notNull(),
    version: integer("version").notNull(),
    name: varchar("name", { length: 256 }).notNull(),
    category: varchar("category", { length: 256 }),
    referenceQuantity: numeric("reference_quantity", {
      precision: 12,
      scale: 3
    }).notNull(),
    referenceUnit: nutritionUnit("reference_unit").notNull(),
    caloriesKcal: numeric("calories_kcal", {
      precision: 12,
      scale: 3
    }).notNull(),
    proteinG: numeric("protein_g", { precision: 12, scale: 3 }).notNull(),
    fatG: numeric("fat_g", { precision: 12, scale: 3 }).notNull(),
    carbsG: numeric("carbs_g", { precision: 12, scale: 3 }).notNull(),
    ...extendedNutrientColumns(),
    sourceRecordId: uuid("source_record_id"),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    check("ingredient_version_extra_nutrient_range", sql`${table.fiberG} BETWEEN 0 AND 10000 AND ${table.alcoholG} BETWEEN 0 AND 10000`),
    foreignKey({
      name: "nutrition_ingredient_version_item_fk",
      columns: [table.ingredientId],
      foreignColumns: [nutritionIngredients.id]
    }).onDelete("cascade"),
    foreignKey({
      name: "nutrition_ingredient_version_source_fk",
      columns: [table.sourceRecordId],
      foreignColumns: [nutritionCatalogSourceRecords.id]
    }),
    unique("nutrition_ingredient_versions_item_version_uq").on(
      table.ingredientId,
      table.version
    ),
    unique("nutrition_ingredient_versions_id_item_uq").on(
      table.id,
      table.ingredientId
    ),
    check(
      "nutrition_ingredient_versions_positive_values",
      sql`${table.version} > 0
          AND ${table.referenceQuantity} > 0
          AND ${table.caloriesKcal} >= 0
          AND ${table.proteinG} >= 0
          AND ${table.fatG} >= 0
          AND ${table.carbsG} >= 0`
    )
  ]
);

export const nutritionFoods = pgTable(
  "nutrition_foods",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    visibility: catalogVisibility("visibility").notNull(),
    ownerPersonId: uuid("owner_person_id"),
    currentVersionId: uuid("current_version_id"),
    lockVersion: integer("lock_version").default(0).notNull(),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "nutrition_food_owner_fk",
      columns: [table.ownerPersonId],
      foreignColumns: [persons.id]
    }),
    foreignKey({
      name: "nutrition_food_current_version_fk",
      columns: [table.currentVersionId, table.id],
      foreignColumns: nutritionFoodVersionOwnershipColumns()
    }),
    check(
      "nutrition_foods_visibility_owner",
      sql`(${table.visibility} = 'shared' AND ${table.ownerPersonId} IS NULL)
          OR (${table.visibility} = 'private' AND ${table.ownerPersonId} IS NOT NULL)`
    )
  ]
);

export const nutritionFoodVersions = pgTable(
  "nutrition_food_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    foodId: uuid("food_id").notNull(),
    version: integer("version").notNull(),
    name: varchar("name", { length: 256 }).notNull(),
    type: varchar("type", { length: 256 }),
    category: varchar("category", { length: 256 }),
    referenceQuantity: numeric("reference_quantity", {
      precision: 12,
      scale: 3
    }).notNull(),
    referenceUnit: nutritionUnit("reference_unit").notNull(),
    caloriesKcal: numeric("calories_kcal", {
      precision: 12,
      scale: 3
    }).notNull(),
    proteinG: numeric("protein_g", { precision: 12, scale: 3 }).notNull(),
    fatG: numeric("fat_g", { precision: 12, scale: 3 }).notNull(),
    carbsG: numeric("carbs_g", { precision: 12, scale: 3 }).notNull(),
    ...extendedNutrientColumns(),
    brandVersionId: uuid("brand_version_id"),
    sourceRecordId: uuid("source_record_id"),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    check("food_version_extra_nutrient_range", sql`${table.fiberG} BETWEEN 0 AND 10000 AND ${table.alcoholG} BETWEEN 0 AND 10000`),
    foreignKey({
      name: "nutrition_food_version_food_fk",
      columns: [table.foodId],
      foreignColumns: [nutritionFoods.id]
    }).onDelete("cascade"),
    foreignKey({
      name: "nutrition_food_version_brand_fk",
      columns: [table.brandVersionId],
      foreignColumns: [nutritionBrandVersions.id]
    }),
    foreignKey({
      name: "nutrition_food_version_source_fk",
      columns: [table.sourceRecordId],
      foreignColumns: [nutritionCatalogSourceRecords.id]
    }),
    unique("nutrition_food_versions_food_version_uq").on(
      table.foodId,
      table.version
    ),
    unique("nutrition_food_versions_id_food_uq").on(
      table.id,
      table.foodId
    ),
    check(
      "nutrition_food_versions_positive_values",
      sql`${table.version} > 0
          AND ${table.referenceQuantity} > 0
          AND ${table.caloriesKcal} >= 0
          AND ${table.proteinG} >= 0
          AND ${table.fatG} >= 0
          AND ${table.carbsG} >= 0`
    )
  ]
);

export const nutritionFoodVersionIngredients = pgTable(
  "nutrition_food_version_ingredients",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    foodVersionId: uuid("food_version_id").notNull(),
    position: smallint("position").notNull(),
    ingredientVersionId: uuid("ingredient_version_id").notNull(),
    quantity: numeric("quantity", { precision: 12, scale: 3 }).notNull(),
    unit: nutritionUnit("unit").notNull(),
    preparation: varchar("preparation", { length: 256 }),
    required: boolean("required").default(true).notNull(),
    note: text("note"),
    confidence: numeric("confidence", { precision: 4, scale: 3 }),
    sourceRecordId: uuid("source_record_id")
  },
  (table) => [
    foreignKey({
      name: "nutrition_food_composition_food_fk",
      columns: [table.foodVersionId],
      foreignColumns: [nutritionFoodVersions.id]
    }).onDelete("cascade"),
    foreignKey({
      name: "nutrition_food_composition_ingredient_fk",
      columns: [table.ingredientVersionId],
      foreignColumns: [nutritionIngredientVersions.id]
    }),
    foreignKey({
      name: "nutrition_food_composition_source_fk",
      columns: [table.sourceRecordId],
      foreignColumns: [nutritionCatalogSourceRecords.id]
    }),
    unique("nutrition_food_composition_position_uq").on(
      table.foodVersionId,
      table.position
    ),
    unique("nutrition_food_composition_ingredient_uq").on(
      table.foodVersionId,
      table.ingredientVersionId
    ),
    check(
      "nutrition_food_composition_values",
      sql`${table.position} > 0
          AND ${table.quantity} > 0
          AND (${table.confidence} IS NULL
               OR (${table.confidence} >= 0 AND ${table.confidence} <= 1))`
    )
  ]
);

export const nutritionFoodOverlays = pgTable(
  "nutrition_food_overlays",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id").notNull(),
    foodId: uuid("food_id").notNull(),
    alias: varchar("alias", { length: 256 }),
    favorite: boolean("favorite").default(false).notNull(),
    hidden: boolean("hidden").default(false).notNull(),
    preferredQuantity: numeric("preferred_quantity", {
      precision: 12,
      scale: 3
    }),
    preferredUnit: nutritionUnit("preferred_unit"),
    updatedAt: timestamp("updated_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "nutrition_food_overlay_person_fk",
      columns: [table.personId],
      foreignColumns: [persons.id]
    }),
    foreignKey({
      name: "nutrition_food_overlay_food_fk",
      columns: [table.foodId],
      foreignColumns: [nutritionFoods.id]
    }),
    unique("nutrition_food_overlays_person_food_uq").on(
      table.personId,
      table.foodId
    ),
    check(
      "nutrition_food_overlays_preferred_shape",
      sql`(${table.preferredQuantity} IS NULL AND ${table.preferredUnit} IS NULL)
          OR (${table.preferredQuantity} > 0 AND ${table.preferredUnit} IS NOT NULL)`
    )
  ]
);

export const meals = pgTable(
  "meals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id")
      .notNull()
      .references(() => persons.id),
    occurredAt: timestamp("occurred_at", {
      withTimezone: true,
      mode: "date"
    }),
    temporalPrecision: mealTemporalPrecision("temporal_precision")
      .default("instant")
      .notNull(),
    localDate: date("local_date", { mode: "string" }).notNull(),
    timezone: varchar("timezone", { length: 64 }).notNull(),
    kind: mealKind("kind").notNull(),
    description: text("description"),
    note: text("note"),
    photoMediaId: uuid("photo_media_id"),
    source: sourceChannel("source").notNull(),
    sourceReferenceId: uuid("source_reference_id").notNull(),
    dedupeKey: varchar("dedupe_key", { length: 256 }).notNull(),
    confidence: numeric("confidence", { precision: 4, scale: 3 }),
    supersedesId: uuid("supersedes_id"),
    correctionReason: varchar("correction_reason", { length: 512 }),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    unique("meals_id_person_uq").on(table.id, table.personId),
    foreignKey({
      name: "meals_supersedes_same_person_fk",
      columns: [table.supersedesId, table.personId],
      foreignColumns: [table.id, table.personId]
    }),
    foreignKey({
      name: "meals_source_reference_same_person_fk",
      columns: [table.sourceReferenceId, table.personId],
      foreignColumns: [sourceReferences.id, sourceReferences.personId]
    }),
    uniqueIndex("meals_person_source_dedupe_uq").on(
      table.personId,
      table.source,
      table.dedupeKey
    ),
    uniqueIndex("meals_supersedes_uq")
      .on(table.supersedesId)
      .where(sql`${table.supersedesId} IS NOT NULL`),
    index("meals_person_date_idx").on(table.personId, table.localDate),
    check(
      "meals_temporal_shape",
      sql`(${table.temporalPrecision} = 'instant' AND ${table.occurredAt} IS NOT NULL) OR (${table.temporalPrecision} = 'local_date' AND ${table.occurredAt} IS NULL)`
    ),
    check(
      "meals_confidence_range",
      sql`${table.confidence} IS NULL
          OR (${table.confidence} >= 0 AND ${table.confidence} <= 1)`
    ),
    check(
      "meals_correction_shape",
      sql`(${table.supersedesId} IS NULL AND ${table.correctionReason} IS NULL)
          OR (${table.supersedesId} IS NOT NULL AND ${table.correctionReason} IS NOT NULL)`
    ),
    check(
      "meals_no_self_supersession",
      sql`${table.supersedesId} IS NULL OR ${table.supersedesId} <> ${table.id}`
    )
  ]
);

/** A terminal withdrawal of an exact Meal owned by one Person. */
export const mealWithdrawals = pgTable(
  "meal_withdrawals",
  {
    mealId: uuid("meal_id").primaryKey(),
    personId: uuid("person_id").notNull().references(() => persons.id),
    reason: varchar("reason", { length: 512 }).notNull(),
    dedupeKey: varchar("dedupe_key", { length: 256 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull()
  },
  (table) => [
    foreignKey({
      name: "meal_withdrawals_meal_person_fk",
      columns: [table.mealId, table.personId],
      foreignColumns: [meals.id, meals.personId]
    }),
    uniqueIndex("meal_withdrawals_person_dedupe_uq").on(table.personId, table.dedupeKey)
  ]
);

export const mealItems = pgTable(
  "meal_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    mealId: uuid("meal_id").notNull(),
    position: smallint("position").notNull(),
    foodVersionId: uuid("food_version_id"),
    label: varchar("label", { length: 256 }).notNull(),
    amountKind: mealItemAmountKind("amount_kind").notNull(),
    quantity: numeric("quantity", { precision: 12, scale: 3 }),
    unit: nutritionUnit("unit"),
    amountDescription: varchar("amount_description", { length: 256 }),
    estimateMethod: mealItemEstimateMethod("estimate_method"),
    amountConfidence: numeric("amount_confidence", {
      precision: 4,
      scale: 3
    }),
    caloriesKcal: numeric("calories_kcal", {
      precision: 12,
      scale: 3
    }),
    proteinG: numeric("protein_g", { precision: 12, scale: 3 }),
    fatG: numeric("fat_g", { precision: 12, scale: 3 }),
    carbsG: numeric("carbs_g", { precision: 12, scale: 3 }),
    ...extendedNutrientColumns()
  },
  (table) => [
    check("meal_item_extra_nutrient_range", sql`${table.fiberG} BETWEEN 0 AND 10000 AND ${table.alcoholG} BETWEEN 0 AND 10000`),
    foreignKey({
      name: "meal_item_meal_fk",
      columns: [table.mealId],
      foreignColumns: [meals.id]
    }).onDelete("cascade"),
    foreignKey({
      name: "meal_item_food_version_fk",
      columns: [table.foodVersionId],
      foreignColumns: [nutritionFoodVersions.id]
    }),
    unique("meal_items_meal_position_uq").on(
      table.mealId,
      table.position
    ),
    check(
      "meal_items_positive_values",
      sql`${table.position} > 0
          AND (${table.quantity} IS NULL OR ${table.quantity} > 0)
          AND ${table.caloriesKcal} >= 0
          AND ${table.proteinG} >= 0
          AND ${table.fatG} >= 0
          AND ${table.carbsG} >= 0`
    ),
    check(
      "meal_items_amount_evidence_shape",
      sql`(
            ${table.amountKind} = 'unknown'
            AND ${table.quantity} IS NULL
            AND ${table.unit} IS NULL
            AND ${table.amountDescription} IS NULL
            AND ${table.estimateMethod} IS NULL
            AND ${table.amountConfidence} IS NULL
          ) OR (
            ${table.amountKind} = 'described'
            AND ${table.quantity} IS NULL
            AND ${table.unit} IS NULL
            AND ${table.amountDescription} IS NOT NULL
            AND ${table.estimateMethod} IS NULL
            AND ${table.amountConfidence} IS NULL
          ) OR (
            ${table.amountKind} = 'quantified'
            AND ${table.quantity} IS NOT NULL
            AND ${table.unit} IS NOT NULL
            AND ${table.estimateMethod} IS NULL
            AND ${table.amountConfidence} IS NULL
          ) OR (
            ${table.amountKind} = 'estimated'
            AND ${table.quantity} IS NOT NULL
            AND ${table.unit} IS NOT NULL
            AND ${table.estimateMethod} IS NOT NULL
            AND ${table.amountConfidence} IS NOT NULL
            AND ${table.amountConfidence} >= 0
            AND ${table.amountConfidence} <= 1
          )`
    )
  ]
);

function nutritionImportBase() {
  return {
  id: uuid("id").defaultRandom().primaryKey(),
  batchId: uuid("batch_id").notNull(),
  personId: uuid("person_id").notNull(),
  sourceSheetId: integer("source_sheet_id"),
  sourceLocator: varchar("source_locator", { length: 128 }).notNull(),
  sourceRecordId: varchar("source_record_id", { length: 512 }),
  sourceChecksum: varchar("source_checksum", { length: 64 }),
  outcome: importRecordOutcome("outcome").notNull(),
  findingCode: varchar("finding_code", { length: 64 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
    .defaultNow()
    .notNull()
  } as const;
}

export const nutritionBrandImportRecords = pgTable(
  "nutrition_brand_import_records",
  {
    ...nutritionImportBase(),
    normalizedName: varchar("normalized_name", { length: 256 }),
    normalizedType: varchar("normalized_type", { length: 256 }),
    normalizedNote: text("normalized_note"),
    targetBrandId: uuid("target_brand_id")
  },
  (table) => [
    foreignKey({
      name: "nutrition_brand_import_batch_fk",
      columns: [table.batchId, table.personId],
      foreignColumns: [importBatches.id, importBatches.personId]
    }),
    foreignKey({
      name: "nutrition_brand_import_target_fk",
      columns: [table.targetBrandId],
      foreignColumns: [nutritionBrands.id]
    }),
    unique("nutrition_brand_import_record_uq").on(
      table.batchId,
      table.sourceLocator,
      table.findingCode
    )
  ]
);

export const nutritionIngredientImportRecords = pgTable(
  "nutrition_ingredient_import_records",
  {
    ...nutritionImportBase(),
    normalizedName: varchar("normalized_name", { length: 256 }),
    normalizedCategory: varchar("normalized_category", { length: 256 }),
    sourceDefaultUnit: varchar("source_default_unit", { length: 64 }),
    referenceQuantity: numeric("reference_quantity", { precision: 12, scale: 3 }),
    referenceUnit: nutritionUnit("reference_unit"),
    caloriesKcal: numeric("calories_kcal", { precision: 12, scale: 3 }),
    proteinG: numeric("protein_g", { precision: 12, scale: 3 }),
    fatG: numeric("fat_g", { precision: 12, scale: 3 }),
    carbsG: numeric("carbs_g", { precision: 12, scale: 3 }),
    targetIngredientId: uuid("target_ingredient_id")
  },
  (table) => [
    foreignKey({
      name: "nutrition_ingredient_import_batch_fk",
      columns: [table.batchId, table.personId],
      foreignColumns: [importBatches.id, importBatches.personId]
    }),
    foreignKey({
      name: "nutrition_ingredient_import_target_fk",
      columns: [table.targetIngredientId],
      foreignColumns: [nutritionIngredients.id]
    }),
    unique("nutrition_ingredient_import_record_uq").on(
      table.batchId,
      table.sourceLocator,
      table.findingCode
    )
  ]
);

export const nutritionFoodImportRecords = pgTable(
  "nutrition_food_import_records",
  {
    ...nutritionImportBase(),
    normalizedName: varchar("normalized_name", { length: 256 }),
    normalizedType: varchar("normalized_type", { length: 256 }),
    normalizedCategory: varchar("normalized_category", { length: 256 }),
    sourceDefaultPortion: varchar("source_default_portion", { length: 256 }),
    referenceQuantity: numeric("reference_quantity", { precision: 12, scale: 3 }),
    referenceUnit: nutritionUnit("reference_unit"),
    caloriesKcal: numeric("calories_kcal", { precision: 12, scale: 3 }),
    proteinG: numeric("protein_g", { precision: 12, scale: 3 }),
    fatG: numeric("fat_g", { precision: 12, scale: 3 }),
    carbsG: numeric("carbs_g", { precision: 12, scale: 3 }),
    brandSourceId: varchar("brand_source_id", { length: 512 }),
    targetFoodId: uuid("target_food_id")
  },
  (table) => [
    foreignKey({
      name: "nutrition_food_import_batch_fk",
      columns: [table.batchId, table.personId],
      foreignColumns: [importBatches.id, importBatches.personId]
    }),
    foreignKey({
      name: "nutrition_food_import_target_fk",
      columns: [table.targetFoodId],
      foreignColumns: [nutritionFoods.id]
    }),
    unique("nutrition_food_import_record_uq").on(
      table.batchId,
      table.sourceLocator,
      table.findingCode
    )
  ]
);

export const nutritionCompositionImportRecords = pgTable(
  "nutrition_composition_import_records",
  {
    ...nutritionImportBase(),
    foodSourceId: varchar("food_source_id", { length: 512 }),
    ingredientSourceId: varchar("ingredient_source_id", { length: 512 }),
    sourceQuantity: varchar("source_quantity", { length: 256 }),
    sourceUnit: varchar("source_unit", { length: 64 }),
    normalizedQuantity: numeric("normalized_quantity", { precision: 12, scale: 3 }),
    normalizedUnit: nutritionUnit("normalized_unit"),
    normalizedPreparation: varchar("normalized_preparation", { length: 256 }),
    normalizedRequired: boolean("normalized_required"),
    normalizedNote: text("normalized_note"),
    normalizedConfidence: numeric("normalized_confidence", { precision: 4, scale: 3 }),
    targetCompositionId: uuid("target_composition_id")
  },
  (table) => [
    foreignKey({
      name: "nutrition_composition_import_batch_fk",
      columns: [table.batchId, table.personId],
      foreignColumns: [importBatches.id, importBatches.personId]
    }),
    foreignKey({
      name: "nutrition_composition_import_target_fk",
      columns: [table.targetCompositionId],
      foreignColumns: [nutritionFoodVersionIngredients.id]
    }),
    unique("nutrition_composition_import_record_uq").on(
      table.batchId,
      table.sourceLocator,
      table.findingCode
    )
  ]
);

export const nutritionMealImportRecords = pgTable(
  "nutrition_meal_import_records",
  {
    ...nutritionImportBase(),
    normalizedLocalDate: date("normalized_local_date", { mode: "string" }),
    normalizedKind: mealKind("normalized_kind"),
    sourceKind: varchar("source_kind", { length: 128 }),
    normalizedLabel: varchar("normalized_label", { length: 256 }),
    normalizedDescription: text("normalized_description"),
    normalizedNote: text("normalized_note"),
    caloriesKcal: numeric("calories_kcal", { precision: 12, scale: 3 }),
    proteinG: numeric("protein_g", { precision: 12, scale: 3 }),
    fatG: numeric("fat_g", { precision: 12, scale: 3 }),
    carbsG: numeric("carbs_g", { precision: 12, scale: 3 }),
    foodSourceId: varchar("food_source_id", { length: 512 }),
    sourcePhotoReference: text("source_photo_reference"),
    normalizedConfidence: numeric("normalized_confidence", { precision: 4, scale: 3 }),
    targetMealId: uuid("target_meal_id")
  },
  (table) => [
    foreignKey({
      name: "nutrition_meal_import_batch_fk",
      columns: [table.batchId, table.personId],
      foreignColumns: [importBatches.id, importBatches.personId]
    }),
    foreignKey({
      name: "nutrition_meal_import_target_fk",
      columns: [table.targetMealId, table.personId],
      foreignColumns: [meals.id, meals.personId]
    }),
    unique("nutrition_meal_import_record_uq").on(
      table.batchId,
      table.sourceLocator,
      table.findingCode
    )
  ]
);

export const trainingExerciseCatalogSources = pgTable(
  "training_exercise_catalog_sources",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    key: varchar("key", { length: 128 }).notNull(),
    name: varchar("name", { length: 256 }).notNull(),
    licenseName: varchar("license_name", { length: 256 }),
    termsUrl: text("terms_url"),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [unique("training_exercise_sources_key_uq").on(table.key)]
);

export const trainingExerciseCatalogSourceRecords = pgTable(
  "training_exercise_catalog_source_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sourceId: uuid("source_id").notNull(),
    externalRecordId: varchar("external_record_id", {
      length: 512
    }).notNull(),
    fetchedAt: timestamp("fetched_at", {
      withTimezone: true,
      mode: "date"
    }).notNull(),
    checksum: varchar("checksum", { length: 128 }).notNull(),
    parserVersion: varchar("parser_version", { length: 128 }).notNull(),
    status: catalogSourceRecordStatus("status").default("staged").notNull(),
    rawSnapshot: jsonb("raw_snapshot").$type<unknown>(),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "training_exercise_source_record_source_fk",
      columns: [table.sourceId],
      foreignColumns: [trainingExerciseCatalogSources.id]
    }),
    unique("training_exercise_source_records_external_uq").on(
      table.sourceId,
      table.externalRecordId
    )
  ]
);

export const trainingExercises = pgTable(
  "training_exercises",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    visibility: catalogVisibility("visibility").notNull(),
    ownerPersonId: uuid("owner_person_id"),
    currentVersionId: uuid("current_version_id"),
    lockVersion: integer("lock_version").default(0).notNull(),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "training_exercise_owner_fk",
      columns: [table.ownerPersonId],
      foreignColumns: [persons.id]
    }),
    foreignKey({
      name: "training_exercise_current_version_fk",
      columns: [table.currentVersionId, table.id],
      foreignColumns: trainingExerciseVersionOwnershipColumns()
    }),
    check(
      "training_exercises_visibility_owner",
      sql`(${table.visibility} = 'shared' AND ${table.ownerPersonId} IS NULL)
          OR (${table.visibility} = 'private' AND ${table.ownerPersonId} IS NOT NULL)`
    )
  ]
);

export const trainingExerciseVersions = pgTable(
  "training_exercise_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    exerciseId: uuid("exercise_id").notNull(),
    version: integer("version").notNull(),
    name: varchar("name", { length: 256 }).notNull(),
    category: varchar("category", { length: 256 }),
    movementPattern: varchar("movement_pattern", { length: 256 }),
    equipment: varchar("equipment", { length: 256 }),
    instructions: text("instructions"),
    note: text("note"),
    sourceRecordId: uuid("source_record_id"),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "training_exercise_version_exercise_fk",
      columns: [table.exerciseId],
      foreignColumns: [trainingExercises.id]
    }).onDelete("cascade"),
    foreignKey({
      name: "training_exercise_version_source_fk",
      columns: [table.sourceRecordId],
      foreignColumns: [trainingExerciseCatalogSourceRecords.id]
    }),
    unique("training_exercise_versions_exercise_version_uq").on(
      table.exerciseId,
      table.version
    ),
    unique("training_exercise_versions_id_exercise_uq").on(
      table.id,
      table.exerciseId
    ),
    check(
      "training_exercise_versions_version_positive",
      sql`${table.version} > 0`
    )
  ]
);

export const trainingImportExerciseMappings = pgTable(
  "training_import_exercise_mappings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id").notNull(),
    sourceSystem: varchar("source_system", { length: 128 }).notNull(),
    sourceExerciseId: varchar("source_exercise_id", { length: 512 }).notNull(),
    sourceName: varchar("source_name", { length: 256 }).notNull(),
    sourceChecksum: varchar("source_checksum", { length: 64 }).notNull(),
    exerciseId: uuid("exercise_id").notNull(),
    exerciseVersionId: uuid("exercise_version_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "training_import_exercise_mapping_person_fk",
      columns: [table.personId],
      foreignColumns: [persons.id]
    }),
    foreignKey({
      name: "training_import_exercise_mapping_version_fk",
      columns: [table.exerciseVersionId, table.exerciseId],
      foreignColumns: trainingExerciseVersionOwnershipColumns()
    }),
    unique("training_import_exercise_mapping_source_uq").on(
      table.personId,
      table.sourceSystem,
      table.sourceExerciseId
    )
  ]
);

export const trainingExerciseOverlays = pgTable(
  "training_exercise_overlays",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id").notNull(),
    exerciseId: uuid("exercise_id").notNull(),
    alias: varchar("alias", { length: 256 }),
    available: boolean("available").default(true).notNull(),
    note: text("note"),
    updatedAt: timestamp("updated_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "training_exercise_overlay_person_fk",
      columns: [table.personId],
      foreignColumns: [persons.id]
    }),
    foreignKey({
      name: "training_exercise_overlay_exercise_fk",
      columns: [table.exerciseId],
      foreignColumns: [trainingExercises.id]
    }),
    unique("training_exercise_overlays_person_exercise_uq").on(
      table.personId,
      table.exerciseId
    )
  ]
);

export const trainingPrograms = pgTable(
  "training_programs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id").notNull(),
    currentVersionId: uuid("current_version_id"),
    activeVersionId: uuid("active_version_id"),
    lockVersion: integer("lock_version").default(0).notNull(),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "training_program_person_fk",
      columns: [table.personId],
      foreignColumns: [persons.id]
    }),
    foreignKey({
      name: "training_program_current_version_fk",
      columns: [table.currentVersionId, table.id, table.personId],
      foreignColumns: trainingProgramVersionOwnershipColumns()
    }),
    foreignKey({
      name: "training_program_active_version_fk",
      columns: [table.activeVersionId, table.id, table.personId],
      foreignColumns: trainingProgramVersionOwnershipColumns()
    }),
    unique("training_programs_id_person_uq").on(table.id, table.personId),
    uniqueIndex("training_programs_person_active_uq")
      .on(table.personId)
      .where(sql`${table.activeVersionId} IS NOT NULL`)
  ]
);

export const trainingProgramVersions = pgTable(
  "training_program_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    programId: uuid("program_id").notNull(),
    personId: uuid("person_id").notNull(),
    version: integer("version").notNull(),
    name: varchar("name", { length: 256 }).notNull(),
    note: text("note"),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "training_program_version_program_fk",
      columns: [table.programId, table.personId],
      foreignColumns: [trainingPrograms.id, trainingPrograms.personId]
    }).onDelete("cascade"),
    unique("training_program_versions_program_version_uq").on(
      table.programId,
      table.version
    ),
    unique("training_program_versions_id_program_person_uq").on(
      table.id,
      table.programId,
      table.personId
    ),
    unique("training_program_versions_id_person_uq").on(
      table.id,
      table.personId
    ),
    check(
      "training_program_versions_version_positive",
      sql`${table.version} > 0`
    )
  ]
);

export const trainingProgramWorkouts = pgTable(
  "training_program_workouts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    programVersionId: uuid("program_version_id").notNull(),
    position: smallint("position").notNull(),
    name: varchar("name", { length: 256 }).notNull()
  },
  (table) => [
    foreignKey({
      name: "training_program_workout_version_fk",
      columns: [table.programVersionId],
      foreignColumns: [trainingProgramVersions.id]
    }).onDelete("cascade"),
    unique("training_program_workouts_version_position_uq").on(
      table.programVersionId,
      table.position
    ),
    check(
      "training_program_workouts_position_positive",
      sql`${table.position} > 0`
    )
  ]
);

export const trainingProgramWorkoutActivityTitles = pgTable(
  "training_program_workout_activity_titles",
  {
    programVersionId: uuid("program_version_id").notNull(),
    workoutPosition: smallint("workout_position").notNull(),
    personId: uuid("person_id").notNull(),
    title: varchar("title", { length: 256 }).notNull(),
    normalizedTitle: varchar("normalized_title", { length: 256 }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    primaryKey({
      name: "training_program_workout_activity_titles_pk",
      columns: [table.programVersionId, table.workoutPosition]
    }),
    foreignKey({
      name: "training_program_workout_activity_titles_workout_fk",
      columns: [table.programVersionId, table.workoutPosition],
      foreignColumns: [trainingProgramWorkouts.programVersionId, trainingProgramWorkouts.position]
    }).onDelete("cascade"),
    foreignKey({
      name: "training_program_workout_activity_titles_person_fk",
      columns: [table.programVersionId, table.personId],
      foreignColumns: [trainingProgramVersions.id, trainingProgramVersions.personId]
    }).onDelete("cascade"),
    unique("training_program_workout_activity_titles_name_uq").on(
      table.programVersionId, table.normalizedTitle
    )
  ]
);

/** Person-owned confirmation of a generic Garmin strength recording mode. */
export const trainingActivityRecordingModes = pgTable(
  "training_activity_recording_modes",
  {
    personId: uuid("person_id").primaryKey(),
    title: varchar("title", { length: 256 }),
    normalizedTitle: varchar("normalized_title", { length: 256 }),
    lockVersion: integer("lock_version").default(0).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    foreignKey({ name: "training_activity_recording_modes_person_fk",
      columns: [table.personId], foreignColumns: [persons.id] }),
    check("training_activity_recording_modes_title_shape",
      sql`(${table.title} IS NULL AND ${table.normalizedTitle} IS NULL) OR (${table.title} IS NOT NULL AND ${table.normalizedTitle} IS NOT NULL)`),
    check("training_activity_recording_modes_lock_positive", sql`${table.lockVersion} >= 0`)
  ]
);

export const trainingProgramCadences = pgTable(
  "training_program_cadences",
  {
    programVersionId: uuid("program_version_id").primaryKey(),
    kind: varchar("kind", { length: 32 }).notNull(),
    strengthSessionsPerWeek: smallint("strength_sessions_per_week").notNull(),
    cardioSessionsPerWeek: smallint("cardio_sessions_per_week"),
    cardioDurationSeconds: integer("cardio_duration_seconds"),
    cardioHeartRateMin: smallint("cardio_heart_rate_min"),
    cardioHeartRateMax: smallint("cardio_heart_rate_max"),
    cardioWarmupSeconds: integer("cardio_warmup_seconds"),
    cardioWorkSeconds: integer("cardio_work_seconds"),
    cardioCooldownSeconds: integer("cardio_cooldown_seconds")
  },
  (table) => [
    foreignKey({
      name: "training_program_cadence_version_fk",
      columns: [table.programVersionId],
      foreignColumns: [trainingProgramVersions.id]
    }).onDelete("cascade"),
    check(
      "training_program_cadence_values",
      sql`${table.kind} = 'rolling_weekly'
        AND ${table.strengthSessionsPerWeek} BETWEEN 1 AND 14
        AND (
          (${table.cardioSessionsPerWeek} IS NULL
            AND ${table.cardioDurationSeconds} IS NULL
            AND ${table.cardioHeartRateMin} IS NULL
            AND ${table.cardioHeartRateMax} IS NULL
            AND ${table.cardioWarmupSeconds} IS NULL
            AND ${table.cardioWorkSeconds} IS NULL
            AND ${table.cardioCooldownSeconds} IS NULL)
          OR
          (${table.cardioSessionsPerWeek} BETWEEN 1 AND 14
            AND ${table.cardioDurationSeconds} > 0
            AND ${table.cardioHeartRateMin} BETWEEN 30 AND 250
            AND ${table.cardioHeartRateMax} >= ${table.cardioHeartRateMin}
            AND ${table.cardioHeartRateMax} <= 250
            AND ${table.cardioWarmupSeconds} >= 0
            AND ${table.cardioWorkSeconds} > 0
            AND ${table.cardioCooldownSeconds} >= 0
            AND ${table.cardioWarmupSeconds} + ${table.cardioWorkSeconds} + ${table.cardioCooldownSeconds} = ${table.cardioDurationSeconds})
        )`
    )
  ]
);

export const trainingProgramCadenceWorkouts = pgTable(
  "training_program_cadence_workouts",
  {
    programVersionId: uuid("program_version_id").notNull(),
    sequencePosition: smallint("sequence_position").notNull(),
    workoutPosition: smallint("workout_position").notNull()
  },
  (table) => [
    foreignKey({
      name: "training_program_cadence_workout_version_fk",
      columns: [table.programVersionId],
      foreignColumns: [trainingProgramCadences.programVersionId]
    }).onDelete("cascade"),
    foreignKey({
      name: "training_program_cadence_workout_target_fk",
      columns: [table.programVersionId, table.workoutPosition],
      foreignColumns: [
        trainingProgramWorkouts.programVersionId,
        trainingProgramWorkouts.position
      ]
    }).onDelete("cascade"),
    unique("training_program_cadence_workouts_sequence_uq").on(
      table.programVersionId,
      table.sequencePosition
    ),
    check(
      "training_program_cadence_workouts_positions",
      sql`${table.sequencePosition} > 0 AND ${table.workoutPosition} > 0`
    )
  ]
);

export const trainingProgramPrescriptions = pgTable(
  "training_program_prescriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workoutId: uuid("workout_id").notNull(),
    position: smallint("position").notNull(),
    exerciseId: uuid("exercise_id").notNull(),
    exerciseVersionId: uuid("exercise_version_id").notNull(),
    loadBasis: trainingLoadBasis("load_basis").notNull(),
    targetWeightKg: numeric("target_weight_kg", {
      precision: 12,
      scale: 3
    }),
    targetSets: smallint("target_sets").notNull(),
    targetRepsMin: integer("target_reps_min").notNull(),
    targetRepsMax: integer("target_reps_max").notNull(),
    targetRir: numeric("target_rir", { precision: 4, scale: 1 }),
    progressionIncrementKg: numeric("progression_increment_kg", {
      precision: 12,
      scale: 3
    }),
    note: text("note")
  },
  (table) => [
    foreignKey({
      name: "training_program_prescription_workout_fk",
      columns: [table.workoutId],
      foreignColumns: [trainingProgramWorkouts.id]
    }).onDelete("cascade"),
    foreignKey({
      name: "training_program_prescription_exercise_fk",
      columns: [table.exerciseVersionId, table.exerciseId],
      foreignColumns: trainingExerciseVersionOwnershipColumns()
    }),
    unique("training_program_prescriptions_workout_position_uq").on(
      table.workoutId,
      table.position
    ),
    check(
      "training_program_prescriptions_values",
      sql`${table.position} > 0
          AND (${table.targetWeightKg} IS NULL OR ${table.targetWeightKg} >= 0)
          AND ${table.targetSets} > 0
          AND ${table.targetRepsMin} > 0
          AND ${table.targetRepsMax} >= ${table.targetRepsMin}
          AND (${table.targetRir} IS NULL OR ${table.targetRir} >= 0)
          AND (${table.progressionIncrementKg} IS NULL OR ${table.progressionIncrementKg} > 0)`
    )
  ]
);

export const workoutSessions = pgTable(
  "workout_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id").notNull(),
    occurredAt: timestamp("occurred_at", {
      withTimezone: true,
      mode: "date"
    }),
    temporalPrecision: workoutTemporalPrecision("temporal_precision")
      .default("instant")
      .notNull(),
    localDate: date("local_date", { mode: "string" }).notNull(),
    timezone: varchar("timezone", { length: 64 }).notNull(),
    programVersionId: uuid("program_version_id"),
    programWorkoutPosition: smallint("program_workout_position"),
    venueLabel: varchar("venue_label", { length: 256 }),
    workoutName: varchar("workout_name", { length: 256 }).notNull(),
    completionState: varchar("completion_state", { length: 16 }).default("completed").notNull(),
    feeling: varchar("feeling", { length: 256 }),
    note: text("note"),
    source: sourceChannel("source").notNull(),
    sourceReferenceId: uuid("source_reference_id").notNull(),
    dedupeKey: varchar("dedupe_key", { length: 256 }).notNull(),
    confidence: numeric("confidence", { precision: 4, scale: 3 }),
    supersedesId: uuid("supersedes_id"),
    correctionReason: varchar("correction_reason", { length: 512 }),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "workout_session_person_fk",
      columns: [table.personId],
      foreignColumns: [persons.id]
    }),
    foreignKey({
      name: "workout_session_program_version_person_fk",
      columns: [table.programVersionId, table.personId],
      foreignColumns: [trainingProgramVersions.id, trainingProgramVersions.personId]
    }),
    foreignKey({
      name: "workout_session_program_workout_fk",
      columns: [table.programVersionId, table.programWorkoutPosition],
      foreignColumns: [
        trainingProgramWorkouts.programVersionId,
        trainingProgramWorkouts.position
      ]
    }),
    foreignKey({
      name: "workout_session_source_reference_person_fk",
      columns: [table.sourceReferenceId, table.personId],
      foreignColumns: [sourceReferences.id, sourceReferences.personId]
    }),
    foreignKey({
      name: "workout_session_supersedes_person_fk",
      columns: [table.supersedesId, table.personId],
      foreignColumns: [table.id, table.personId]
    }),
    unique("workout_sessions_id_person_uq").on(table.id, table.personId),
    uniqueIndex("workout_sessions_person_source_dedupe_uq").on(
      table.personId,
      table.source,
      table.dedupeKey
    ),
    uniqueIndex("workout_sessions_supersedes_uq")
      .on(table.supersedesId)
      .where(sql`${table.supersedesId} IS NOT NULL`),
    index("workout_sessions_person_date_idx").on(table.personId, table.localDate),
    check("workout_sessions_completion_shape", sql`${table.completionState} IN ('in_progress', 'completed')`),
    check(
      "workout_sessions_temporal_shape",
      sql`(${table.temporalPrecision} = 'instant' AND ${table.occurredAt} IS NOT NULL)
          OR (${table.temporalPrecision} = 'local_date' AND ${table.occurredAt} IS NULL)`
    ),
    check(
      "workout_sessions_program_workout_shape",
      sql`${table.programWorkoutPosition} IS NULL OR ${table.programVersionId} IS NOT NULL`
    ),
    check(
      "workout_sessions_confidence_range",
      sql`${table.confidence} IS NULL
          OR (${table.confidence} >= 0 AND ${table.confidence} <= 1)`
    ),
    check(
      "workout_sessions_correction_shape",
      sql`(${table.supersedesId} IS NULL AND ${table.correctionReason} IS NULL)
          OR (${table.supersedesId} IS NOT NULL AND ${table.correctionReason} IS NOT NULL)`
    ),
    check(
      "workout_sessions_no_self_supersession",
      sql`${table.supersedesId} IS NULL OR ${table.supersedesId} <> ${table.id}`
    )
  ]
);

/** Immutable audit of one explicitly confirmed and atomically activated weight change. */
export const trainingProgramWeightChanges = pgTable(
  "training_program_weight_changes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id").notNull(),
    requestId: uuid("request_id").notNull(),
    payloadHash: varchar("payload_hash", { length: 64 }).notNull(),
    programId: uuid("program_id").notNull(),
    baseVersionId: uuid("base_version_id").notNull(),
    newVersionId: uuid("new_version_id").notNull(),
    workoutPosition: smallint("workout_position").notNull(),
    prescriptionPosition: smallint("prescription_position").notNull(),
    exerciseVersionId: uuid("exercise_version_id").notNull(),
    oldWeightKg: numeric("old_weight_kg", { precision: 9, scale: 3 }).notNull(),
    newWeightKg: numeric("new_weight_kg", { precision: 9, scale: 3 }).notNull(),
    evidenceSessionOneId: uuid("evidence_session_one_id").notNull(),
    evidenceSessionTwoId: uuid("evidence_session_two_id"),
    localDate: date("local_date", { mode: "string" }).notNull(),
    assessmentChecksum: varchar("assessment_checksum", { length: 64 }).notNull(),
    evidenceRevision: varchar("evidence_revision", { length: 64 }).notNull(),
    confirmationSource: varchar("confirmation_source", { length: 32 }).notNull(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true, mode: "date" }).defaultNow().notNull()
  },
  (table) => [
    foreignKey({
      name: "training_weight_change_program_fk",
      columns: [table.programId, table.personId],
      foreignColumns: [trainingPrograms.id, trainingPrograms.personId]
    }),
    foreignKey({
      name: "training_weight_change_base_version_fk",
      columns: [table.baseVersionId, table.programId, table.personId],
      foreignColumns: [trainingProgramVersions.id, trainingProgramVersions.programId, trainingProgramVersions.personId]
    }),
    foreignKey({
      name: "training_weight_change_new_version_fk",
      columns: [table.newVersionId, table.programId, table.personId],
      foreignColumns: [trainingProgramVersions.id, trainingProgramVersions.programId, trainingProgramVersions.personId]
    }),
    foreignKey({
      name: "training_weight_change_session_one_fk",
      columns: [table.evidenceSessionOneId, table.personId],
      foreignColumns: [workoutSessions.id, workoutSessions.personId]
    }),
    foreignKey({
      name: "training_weight_change_session_two_fk",
      columns: [table.evidenceSessionTwoId, table.personId],
      foreignColumns: [workoutSessions.id, workoutSessions.personId]
    }),
    foreignKey({
      name: "training_weight_change_exercise_version_fk",
      columns: [table.exerciseVersionId],
      foreignColumns: [trainingExerciseVersions.id]
    }),
    unique("training_weight_change_request_uq").on(table.personId, table.requestId),
    unique("training_weight_change_new_version_uq").on(table.newVersionId),
    check("training_weight_change_weight_increase", sql`${table.newWeightKg} > ${table.oldWeightKg}`),
    check("training_weight_change_distinct_sessions", sql`${table.evidenceSessionOneId} <> ${table.evidenceSessionTwoId}`),
    check("training_weight_change_source", sql`${table.confirmationSource} = 'coach_explicit_confirmation'`)
  ]
);

export const trainingWorkoutSessionActivityLinks = pgTable(
  "training_workout_session_activity_links",
  {
    sessionId: uuid("session_id").primaryKey(),
    personId: uuid("person_id").notNull(),
    externalActivityId: uuid("external_activity_id").notNull(),
    matchBasis: varchar("match_basis", { length: 32 }),
    matchPolicyVersion: varchar("match_policy_version", { length: 32 })
  },
  (table) => [
    foreignKey({
      name: "training_workout_activity_link_session_fk",
      columns: [table.sessionId, table.personId],
      foreignColumns: [workoutSessions.id, workoutSessions.personId]
    }).onDelete("cascade"),
    foreignKey({
      name: "training_workout_activity_link_external_fk",
      columns: [table.externalActivityId, table.personId],
      foreignColumns: [integrationActivityFacts.id, integrationActivityFacts.personId]
    }).onDelete("cascade"),
    index("training_workout_activity_link_external_idx").on(
      table.personId,
      table.externalActivityId
    ),
    check(
      "training_workout_activity_link_match_shape",
      sql`(${table.matchBasis} IS NULL AND ${table.matchPolicyVersion} IS NULL)
          OR (${table.matchBasis} IN ('source_identity', 'trusted_title_and_time')
              AND ${table.matchPolicyVersion} = 'automatic-activity-link-v2')
          OR (${table.matchBasis} = 'confirmed_recording_context'
              AND ${table.matchPolicyVersion} = 'automatic-activity-link-v3')
          OR (${table.matchBasis} = 'reported_strength_day'
              AND ${table.matchPolicyVersion} = 'automatic-activity-link-v4')`
    )
  ]
);

export const performedExercises = pgTable(
  "performed_exercises",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id").notNull(),
    position: smallint("position").notNull(),
    exerciseId: uuid("exercise_id"),
    exerciseVersionId: uuid("exercise_version_id"),
    exerciseLabel: varchar("exercise_label", { length: 256 }).notNull(),
    loadBasis: trainingLoadBasis("load_basis"),
    feeling: varchar("feeling", { length: 256 }),
    note: text("note")
  },
  (table) => [
    foreignKey({
      name: "performed_exercise_session_fk",
      columns: [table.sessionId],
      foreignColumns: [workoutSessions.id]
    }).onDelete("cascade"),
    foreignKey({
      name: "performed_exercise_version_fk",
      columns: [table.exerciseVersionId, table.exerciseId],
      foreignColumns: trainingExerciseVersionOwnershipColumns()
    }),
    unique("performed_exercises_session_position_uq").on(
      table.sessionId,
      table.position
    ),
    check("performed_exercises_identity_shape", sql`(${table.exerciseId} IS NULL) = (${table.exerciseVersionId} IS NULL)`),
    check("performed_exercises_position_positive", sql`${table.position} > 0`)
  ]
);

export const performedSets = pgTable(
  "performed_sets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    performedExerciseId: uuid("performed_exercise_id").notNull(),
    position: smallint("position").notNull(),
    weightKg: numeric("weight_kg", { precision: 12, scale: 3 }),
    reps: integer("reps"),
    durationSeconds: integer("duration_seconds"),
    distanceMeters: numeric("distance_meters", { precision: 12, scale: 3 }),
    rir: numeric("rir", { precision: 4, scale: 1 })
  },
  (table) => [
    foreignKey({
      name: "performed_set_exercise_fk",
      columns: [table.performedExerciseId],
      foreignColumns: [performedExercises.id]
    }).onDelete("cascade"),
    unique("performed_sets_exercise_position_uq").on(
      table.performedExerciseId,
      table.position
    ),
    check(
      "performed_sets_values",
      sql`${table.position} > 0
          AND (${table.weightKg} IS NULL OR ${table.weightKg} >= 0)
          AND (${table.reps} IS NULL OR ${table.reps} > 0)
          AND (${table.durationSeconds} IS NULL OR ${table.durationSeconds} > 0)
          AND (${table.distanceMeters} IS NULL OR ${table.distanceMeters} > 0)
          AND (${table.weightKg} IS NOT NULL OR ${table.reps} IS NOT NULL OR ${table.durationSeconds} IS NOT NULL OR ${table.distanceMeters} IS NOT NULL OR ${table.rir} IS NOT NULL)
          AND (${table.rir} IS NULL OR ${table.rir} >= 0)`
    )
  ]
);

export const trainingImportRecords = pgTable(
  "training_import_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    batchId: uuid("batch_id").notNull(),
    personId: uuid("person_id").notNull(),
    sourceSheetId: integer("source_sheet_id"),
    sourceLocator: varchar("source_locator", { length: 128 }).notNull(),
    sourceSessionId: varchar("source_session_id", { length: 512 }),
    sourceLocalDate: date("source_local_date", { mode: "string" }),
    sourceChecksum: varchar("source_checksum", { length: 64 }),
    normalizedWorkoutName: varchar("normalized_workout_name", { length: 256 }),
    outcome: importRecordOutcome("outcome").notNull(),
    findingCode: varchar("finding_code", { length: 64 }).notNull(),
    targetSessionId: uuid("target_session_id"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "training_import_records_batch_person_fk",
      columns: [table.batchId, table.personId],
      foreignColumns: [importBatches.id, importBatches.personId]
    }),
    foreignKey({
      name: "training_import_records_target_person_fk",
      columns: [table.targetSessionId, table.personId],
      foreignColumns: [workoutSessions.id, workoutSessions.personId]
    }),
    unique("training_import_records_batch_locator_code_uq").on(
      table.batchId,
      table.sourceLocator,
      table.findingCode
    )
  ]
);

export const trainingImportRecordExercises = pgTable(
  "training_import_record_exercises",
  {
    recordId: uuid("record_id").notNull(),
    position: smallint("position").notNull(),
    sourceLocator: varchar("source_locator", { length: 128 }).notNull(),
    sourceExerciseId: varchar("source_exercise_id", { length: 512 }).notNull(),
    sourceName: varchar("source_name", { length: 256 }).notNull(),
    sourceReps: varchar("source_reps", { length: 128 }).notNull(),
    loadBasis: trainingLoadBasis("load_basis").notNull(),
    setCount: smallint("set_count").notNull(),
    reps: integer("reps"),
    durationSeconds: integer("duration_seconds"),
    distanceMeters: numeric("distance_meters", { precision: 12, scale: 3 }),
    weightKg: numeric("weight_kg", { precision: 12, scale: 3 }),
    rir: numeric("rir", { precision: 4, scale: 1 })
  },
  (table) => [
    foreignKey({
      name: "training_import_record_exercise_record_fk",
      columns: [table.recordId],
      foreignColumns: [trainingImportRecords.id]
    }).onDelete("cascade"),
    unique("training_import_record_exercise_position_uq").on(
      table.recordId,
      table.position
    )
  ]
);

export const recoveryProviders = pgTable(
  "recovery_providers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    key: varchar("key", { length: 128 }).notNull(),
    name: varchar("name", { length: 256 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull()
  },
  (table) => [unique("recovery_providers_key_uq").on(table.key)]
);

export const recoveryDeviceModels = pgTable(
  "recovery_device_models",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    providerId: uuid("provider_id").notNull(),
    key: varchar("key", { length: 128 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "recovery_device_model_provider_fk",
      columns: [table.providerId],
      foreignColumns: [recoveryProviders.id]
    }),
    unique("recovery_device_models_provider_key_uq").on(
      table.providerId,
      table.key
    )
  ]
);

export const recoveryDeviceModelVersions = pgTable(
  "recovery_device_model_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    modelId: uuid("model_id").notNull(),
    version: integer("version").notNull(),
    name: varchar("name", { length: 256 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "recovery_device_model_version_model_fk",
      columns: [table.modelId],
      foreignColumns: [recoveryDeviceModels.id]
    }).onDelete("cascade"),
    unique("recovery_device_model_versions_model_version_uq").on(
      table.modelId,
      table.version
    ),
    unique("recovery_device_model_versions_id_model_uq").on(
      table.id,
      table.modelId
    ),
    check("recovery_device_model_versions_positive", sql`${table.version} > 0`)
  ]
);

export const recoveryDeviceCapabilities = pgTable(
  "recovery_device_capabilities",
  {
    modelVersionId: uuid("model_version_id").notNull(),
    kind: recoveryObservationKind("kind").notNull()
  },
  (table) => [
    foreignKey({
      name: "recovery_device_capability_version_fk",
      columns: [table.modelVersionId],
      foreignColumns: [recoveryDeviceModelVersions.id]
    }).onDelete("cascade"),
    unique("recovery_device_capabilities_version_kind_uq").on(
      table.modelVersionId,
      table.kind
    )
  ]
);

export const recoveryConnections = pgTable(
  "recovery_connections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id").notNull(),
    providerId: uuid("provider_id").notNull(),
    status: recoveryConnectionStatus("status").default("active").notNull(),
    dedupeKey: varchar("dedupe_key", { length: 256 }).notNull(),
    connectedAt: timestamp("connected_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    disconnectedAt: timestamp("disconnected_at", { withTimezone: true, mode: "date" }),
    erasureRequestedAt: timestamp("erasure_requested_at", {
      withTimezone: true,
      mode: "date"
    })
  },
  (table) => [
    foreignKey({
      name: "recovery_connection_person_fk",
      columns: [table.personId],
      foreignColumns: [persons.id]
    }),
    foreignKey({
      name: "recovery_connection_provider_fk",
      columns: [table.providerId],
      foreignColumns: [recoveryProviders.id]
    }),
    unique("recovery_connections_id_person_uq").on(table.id, table.personId),
    unique("recovery_connections_person_dedupe_uq").on(
      table.personId,
      table.dedupeKey
    ),
    check(
      "recovery_connections_status_shape",
      sql`(${table.status} = 'active' AND ${table.disconnectedAt} IS NULL AND ${table.erasureRequestedAt} IS NULL)
          OR (${table.status} = 'disconnected' AND ${table.disconnectedAt} IS NOT NULL)`
    )
  ]
);

export const recoveryDevices = pgTable(
  "recovery_devices",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id").notNull(),
    connectionId: uuid("connection_id").notNull(),
    modelVersionId: uuid("model_version_id").notNull(),
    label: varchar("label", { length: 256 }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "recovery_device_connection_person_fk",
      columns: [table.connectionId, table.personId],
      foreignColumns: [recoveryConnections.id, recoveryConnections.personId]
    }).onDelete("cascade"),
    foreignKey({
      name: "recovery_device_model_version_fk",
      columns: [table.modelVersionId],
      foreignColumns: [recoveryDeviceModelVersions.id]
    }),
    unique("recovery_devices_id_person_uq").on(table.id, table.personId),
    unique("recovery_devices_connection_uq").on(table.connectionId)
  ]
);

export const recoveryConsents = pgTable(
  "recovery_consents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id").notNull(),
    connectionId: uuid("connection_id").notNull(),
    purpose: varchar("purpose", { length: 512 }).notNull(),
    integrationImportScopes: text("integration_import_scopes").array().$type<("recovery" | "training" | "physical_state" | "nutrition")[]>().default([]).notNull(),
    retentionMode: recoveryRetentionMode("retention_mode").notNull(),
    retainUntil: timestamp("retain_until", { withTimezone: true, mode: "date" }),
    status: recoveryConsentStatus("status").default("active").notNull(),
    grantedAt: timestamp("granted_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "date" }),
    revocationReason: varchar("revocation_reason", { length: 512 })
  },
  (table) => [
    unique("recovery_consent_id_person_uq").on(table.id,table.personId),
    check("consent_import_scopes_valid",sql`${table.integrationImportScopes} <@ ARRAY['recovery','training','physical_state','nutrition']::text[]`),
    foreignKey({
      name: "recovery_consent_connection_person_fk",
      columns: [table.connectionId, table.personId],
      foreignColumns: [recoveryConnections.id, recoveryConnections.personId]
    }).onDelete("cascade"),
    unique("recovery_consents_id_connection_person_uq").on(
      table.id,
      table.connectionId,
      table.personId
    ),
    check(
      "recovery_consents_retention_shape",
      sql`(${table.retentionMode} = 'indefinite' AND ${table.retainUntil} IS NULL)
          OR (${table.retentionMode} = 'until' AND ${table.retainUntil} IS NOT NULL)`
    ),
    check(
      "recovery_consents_status_shape",
      sql`(${table.status} = 'active' AND ${table.revokedAt} IS NULL AND ${table.revocationReason} IS NULL)
          OR (${table.status} = 'revoked' AND ${table.revokedAt} IS NOT NULL AND ${table.revocationReason} IS NOT NULL)`
    )
  ]
);

export const recoveryConsentKinds = pgTable(
  "recovery_consent_kinds",
  {
    consentId: uuid("consent_id").notNull(),
    kind: recoveryObservationKind("kind").notNull()
  },
  (table) => [
    foreignKey({
      name: "recovery_consent_kind_consent_fk",
      columns: [table.consentId],
      foreignColumns: [recoveryConsents.id]
    }).onDelete("cascade"),
    unique("recovery_consent_kinds_consent_kind_uq").on(
      table.consentId,
      table.kind
    )
  ]
);

export const recoveryErasureRequests = pgTable(
  "recovery_erasure_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id").notNull(),
    connectionId: uuid("connection_id").notNull(),
    reason: recoveryErasureReason("reason").notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 256 }).notNull(),
    authorityId: uuid("authority_id"),
    status: recoveryErasureStatus("status").default("pending").notNull(),
    attemptCount: integer("attempt_count").default(0).notNull(),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    leaseOwner: varchar("lease_owner", { length: 128 }),
    leaseUntil: timestamp("lease_until", { withTimezone: true, mode: "date" }),
    lastFailureCode: varchar("last_failure_code", { length: 64 }),
    requestedAt: timestamp("requested_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    quarantinedAt: timestamp("quarantined_at", { withTimezone: true, mode: "date" })
      .notNull(),
    journalAcceptedAt: timestamp("journal_accepted_at", {
      withTimezone: true,
      mode: "date"
    }),
    completedAt: timestamp("completed_at", { withTimezone: true, mode: "date" }),
    journalCompletedAt: timestamp("journal_completed_at", {
      withTimezone: true,
      mode: "date"
    })
  },
  (table) => [
    foreignKey({
      name: "recovery_erasure_person_fk",
      columns: [table.personId],
      foreignColumns: [persons.id]
    }),
    unique("recovery_erasure_person_connection_uq").on(
      table.personId,
      table.connectionId
    ),
    unique("recovery_erasure_idempotency_uq").on(
      table.personId,
      table.idempotencyKey
    ),
    uniqueIndex("recovery_erasure_authority_uq")
      .on(table.authorityId)
      .where(sql`${table.authorityId} IS NOT NULL`),
    index("recovery_erasure_claim_idx").on(
      table.status,
      table.nextAttemptAt,
      table.leaseUntil
    ),
    check("recovery_erasure_attempt_count", sql`${table.attemptCount} >= 0`),
    check(
      "recovery_erasure_authority_shape",
      sql`(${table.reason} = 'user_request' AND ${table.authorityId} IS NOT NULL)
          OR (${table.reason} = 'retention_expired' AND ${table.authorityId} IS NULL)`
    ),
    check(
      "recovery_erasure_status_shape",
      sql`(${table.status} = 'pending' AND ${table.completedAt} IS NULL)
          OR (${table.status} = 'processing' AND ${table.leaseOwner} IS NOT NULL AND ${table.leaseUntil} IS NOT NULL AND ${table.completedAt} IS NULL)
          OR (${table.status} = 'completed' AND ${table.leaseOwner} IS NULL AND ${table.leaseUntil} IS NULL AND ${table.completedAt} IS NOT NULL)`
    ),
    check(
      "recovery_erasure_journal_shape",
      sql`${table.journalCompletedAt} IS NULL
          OR (${table.journalAcceptedAt} IS NOT NULL AND ${table.completedAt} IS NOT NULL)`
    )
  ]
);

export const recoveryObservations = pgTable(
  "recovery_observations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id").notNull(),
    kind: recoveryObservationKind("kind").notNull(),
    observedFrom: timestamp("observed_from", { withTimezone: true, mode: "date" }),
    observedUntil: timestamp("observed_until", { withTimezone: true, mode: "date" }),
    temporalPrecision: recoveryObservationTemporalPrecision("temporal_precision")
      .default("instant")
      .notNull(),
    localDate: date("local_date", { mode: "string" }).notNull(),
    timezone: varchar("timezone", { length: 64 }).notNull(),
    quality: recoveryObservationQuality("quality").notNull(),
    source: sourceChannel("source").notNull(),
    sourceReferenceId: uuid("source_reference_id").notNull(),
    connectionId: uuid("connection_id"),
    consentId: uuid("consent_id"),
    dedupeKey: varchar("dedupe_key", { length: 256 }).notNull(),
    supersedesId: uuid("supersedes_id"),
    correctionReason: varchar("correction_reason", { length: 512 }),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull()
  },
  (table) => [
    unique("recovery_observations_id_person_uq").on(table.id, table.personId),
    foreignKey({
      name: "recovery_observation_source_person_fk",
      columns: [table.sourceReferenceId, table.personId],
      foreignColumns: [sourceReferences.id, sourceReferences.personId]
    }),
    foreignKey({
      name: "recovery_observation_consent_connection_fk",
      columns: [table.consentId, table.connectionId, table.personId],
      foreignColumns: [recoveryConsents.id, recoveryConsents.connectionId, recoveryConsents.personId]
    }),
    foreignKey({
      name: "recovery_observation_supersedes_person_fk",
      columns: [table.supersedesId, table.personId],
      foreignColumns: [table.id, table.personId]
    }),
    uniqueIndex("recovery_observations_person_source_dedupe_uq").on(
      table.personId,
      table.source,
      table.dedupeKey
    ),
    uniqueIndex("recovery_observations_supersedes_uq")
      .on(table.supersedesId)
      .where(sql`${table.supersedesId} IS NOT NULL`),
    index("recovery_observations_person_date_idx").on(table.personId, table.localDate),
    check(
      "recovery_observations_temporal_shape",
      sql`(${table.temporalPrecision} = 'instant' AND ${table.observedFrom} IS NOT NULL AND ${table.observedUntil} IS NOT NULL AND ${table.observedUntil} >= ${table.observedFrom})
          OR (${table.temporalPrecision} = 'local_date' AND ${table.observedFrom} IS NULL AND ${table.observedUntil} IS NULL)`
    ),
    check(
      "recovery_observations_device_shape",
      sql`(${table.source}::text IN ('device', 'account') AND ${table.connectionId} IS NOT NULL AND ${table.consentId} IS NOT NULL)
          OR (${table.source}::text NOT IN ('device', 'account') AND ${table.connectionId} IS NULL AND ${table.consentId} IS NULL)`
    ),
    check(
      "recovery_observations_correction_shape",
      sql`(${table.supersedesId} IS NULL AND ${table.correctionReason} IS NULL)
          OR (${table.supersedesId} IS NOT NULL AND ${table.correctionReason} IS NOT NULL)`
    ),
    check(
      "recovery_observations_no_self_supersession",
      sql`${table.supersedesId} IS NULL OR ${table.supersedesId} <> ${table.id}`
    )
  ]
);

export const recoverySleepDetails = pgTable(
  "recovery_sleep_details",
  {
    observationId: uuid("observation_id").primaryKey(),
    totalSleepMinutes: smallint("total_sleep_minutes").notNull(),
    deepSleepMinutes: smallint("deep_sleep_minutes"),
    remSleepMinutes: smallint("rem_sleep_minutes"),
    lightSleepMinutes: smallint("light_sleep_minutes"),
    awakeSleepMinutes: smallint("awake_sleep_minutes"),
    sleepNeedMinutes: smallint("sleep_need_minutes"),
    sleepNeedBaselineMinutes: smallint("sleep_need_baseline_minutes"),
    nextSleepNeedMinutes: smallint("next_sleep_need_minutes"),
    nextSleepNeedBaselineMinutes: smallint("next_sleep_need_baseline_minutes"),
    breathingDisruptionSeverity: varchar("breathing_disruption_severity", { length: 16 }),
    sleepKind: varchar("sleep_kind", { length: 16 }),
    sleepQuality: smallint("sleep_quality")
  },
  (table) => [
    foreignKey({
      name: "recovery_sleep_detail_observation_fk",
      columns: [table.observationId],
      foreignColumns: [recoveryObservations.id]
    }).onDelete("cascade"),
    check(
      "recovery_sleep_details_values",
      sql`${table.totalSleepMinutes} >= 0 AND ${table.totalSleepMinutes} <= 1440
          AND (${table.deepSleepMinutes} IS NULL OR (${table.deepSleepMinutes} >= 0 AND ${table.deepSleepMinutes} <= 1440))
          AND (${table.remSleepMinutes} IS NULL OR (${table.remSleepMinutes} >= 0 AND ${table.remSleepMinutes} <= 1440))
          AND (${table.lightSleepMinutes} IS NULL OR (${table.lightSleepMinutes} >= 0 AND ${table.lightSleepMinutes} <= 1440))
          AND (${table.sleepQuality} IS NULL OR (${table.sleepQuality} >= 1 AND ${table.sleepQuality} <= 5))`
    )
  ]
);

export const recoveryMetricDetails = pgTable(
  "recovery_metric_details",
  {
    observationId: uuid("observation_id").primaryKey(),
    metric: recoveryMetric("metric").notNull(),
    value: numeric("value", { precision: 10, scale: 3 }).notNull(),
    unit: recoveryMetricUnit("unit").notNull()
  },
  (table) => [
    foreignKey({
      name: "recovery_metric_detail_observation_fk",
      columns: [table.observationId],
      foreignColumns: [recoveryObservations.id]
    }).onDelete("cascade"),
    check(
      "recovery_metric_details_shape",
      sql`${table.value} >= -100 AND ${table.value} <= 1000000
          AND ((${table.metric} = 'hrv_rmssd' AND ${table.value} > 0 AND ${table.unit} = 'ms')
            OR (${table.metric} IN ('resting_heart_rate', 'night_heart_rate') AND ${table.value} > 0 AND ${table.unit} = 'bpm')
            OR (${table.metric} IN ('oxygen_saturation', 'minimum_oxygen_saturation') AND ${table.value} >= 0 AND ${table.value} <= 100 AND ${table.unit} = 'percent')
            OR (${table.metric} = 'temperature_deviation' AND ${table.value} >= -20 AND ${table.value} <= 20 AND ${table.unit} = 'celsius')
            OR (${table.metric} = 'respiration_rate' AND ${table.value} > 0 AND ${table.value} <= 100 AND ${table.unit} = 'breaths_per_minute')
            OR (${table.metric} IN ('body_battery', 'body_battery_min', 'body_battery_max', 'sleep_score') AND ${table.value} >= 0 AND ${table.value} <= 100 AND ${table.unit} = 'score')
            OR (${table.metric} = 'steps' AND ${table.value} >= 0 AND ${table.value} <= 1000000 AND trunc(${table.value}) = ${table.value} AND ${table.unit} = 'count')
            OR (${table.metric}::text IN ('stress_average','stress_maximum') AND ${table.value} BETWEEN 0 AND 100 AND ${table.unit}::text='score')
            OR (${table.metric}::text IN ('stress_rest_minutes','stress_low_minutes','stress_medium_minutes','stress_high_minutes','stress_activity_minutes','stress_uncategorized_minutes') AND ${table.value} BETWEEN 0 AND 1440 AND ${table.unit}::text='minute')
            OR (${table.metric}::text IN ('body_battery_charged','body_battery_drained') AND ${table.value} BETWEEN 0 AND 1000 AND ${table.unit}::text='score')
            OR (${table.metric}::text IN ('daily_respiration_rate','daily_respiration_rate_minimum','daily_respiration_rate_maximum') AND ${table.value}>0 AND ${table.value}<=100 AND ${table.unit}::text='breaths_per_minute')
            OR (${table.metric}::text IN ('daily_oxygen_saturation','daily_minimum_oxygen_saturation') AND ${table.value} BETWEEN 0 AND 100 AND ${table.unit}::text='percent')
            OR (${table.metric}::text = 'garmin_post_activity_recovery_time' AND ${table.value} >= 0 AND ${table.value} <= 65534 AND trunc(${table.value}) = ${table.value} AND ${table.unit}::text = 'minute'))`
    )
  ]
);

export const recoveryImportRecords = pgTable(
  "recovery_import_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    batchId: uuid("batch_id").notNull(),
    personId: uuid("person_id").notNull(),
    sourceSheetId: integer("source_sheet_id"),
    sourceLocator: varchar("source_locator", { length: 128 }).notNull(),
    sourceKey: varchar("source_key", { length: 512 }),
    sourceLocalDate: date("source_local_date", { mode: "string" }),
    sourceChecksum: varchar("source_checksum", { length: 64 }),
    observationKind: recoveryObservationKind("observation_kind"),
    metric: recoveryMetric("metric"),
    metricValue: numeric("metric_value", { precision: 10, scale: 3 }),
    metricUnit: recoveryMetricUnit("metric_unit"),
    totalSleepMinutes: smallint("total_sleep_minutes"),
    deepSleepMinutes: smallint("deep_sleep_minutes"),
    remSleepMinutes: smallint("rem_sleep_minutes"),
    lightSleepMinutes: smallint("light_sleep_minutes"),
    outcome: importRecordOutcome("outcome").notNull(),
    findingCode: varchar("finding_code", { length: 64 }).notNull(),
    targetObservationId: uuid("target_observation_id"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "recovery_import_records_batch_person_fk",
      columns: [table.batchId, table.personId],
      foreignColumns: [importBatches.id, importBatches.personId]
    }),
    foreignKey({
      name: "recovery_import_records_target_person_fk",
      columns: [table.targetObservationId, table.personId],
      foreignColumns: [recoveryObservations.id, recoveryObservations.personId]
    }),
    unique("recovery_import_records_batch_locator_code_uq").on(
      table.batchId,
      table.sourceLocator,
      table.findingCode
    )
  ]
);

export const recoverySubjectiveDetails = pgTable(
  "recovery_subjective_details",
  {
    observationId: uuid("observation_id").primaryKey(),
    energy: smallint("energy"),
    fatigue: smallint("fatigue"),
    muscleSoreness: smallint("muscle_soreness"),
    stress: smallint("stress"),
    sleepQuality: smallint("sleep_quality"),
    acuteIllness: boolean("acute_illness"),
    injuryConcern: boolean("injury_concern"),
    signal: varchar("signal", { length: 32 })
  },
  (table) => [
    foreignKey({
      name: "recovery_subjective_detail_observation_fk",
      columns: [table.observationId],
      foreignColumns: [recoveryObservations.id]
    }).onDelete("cascade"),
    check(
      "recovery_subjective_details_scales",
      sql`(${table.signal} IS NULL
          AND ${table.energy} IS NOT NULL AND ${table.fatigue} IS NOT NULL
          AND ${table.muscleSoreness} IS NOT NULL AND ${table.stress} IS NOT NULL
          AND ${table.sleepQuality} IS NOT NULL
          AND ${table.energy} BETWEEN 1 AND 5
          AND ${table.fatigue} BETWEEN 1 AND 5
          AND ${table.muscleSoreness} BETWEEN 1 AND 5
          AND ${table.stress} BETWEEN 1 AND 5
          AND ${table.sleepQuality} BETWEEN 1 AND 5
          AND ${table.acuteIllness} IS NOT NULL
          AND ${table.injuryConcern} IS NOT NULL)
          OR (${table.signal} IS NOT NULL
          AND ${table.signal} IN ('feeling_well', 'fatigued', 'sore', 'acute_illness', 'injury_concern')
          AND ${table.energy} IS NULL AND ${table.fatigue} IS NULL
          AND ${table.muscleSoreness} IS NULL AND ${table.stress} IS NULL
          AND ${table.sleepQuality} IS NULL AND ${table.acuteIllness} IS NULL
          AND ${table.injuryConcern} IS NULL)`
    )
  ]
);

/** Short-lived one-use authorization intent; only the hash of OAuth state is stored. */
export const integrationAuthorizationTransactions = pgTable(
  "integration_authorization_transactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id").notNull(),
    providerKey: varchar("provider_key", { length: 64 }).notNull(),
    stateHash: varchar("state_hash", { length: 64 }).notNull(),
    returnTo: varchar("return_to", { length: 2048 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull()
  },
  (table) => [
    foreignKey({
      name: "integration_auth_transaction_person_fk",
      columns: [table.personId],
      foreignColumns: [persons.id]
    }).onDelete("cascade"),
    unique("integration_auth_transaction_state_uq").on(table.providerKey, table.stateHash),
    index("integration_auth_transaction_expiry_idx").on(table.expiresAt),
    check("integration_auth_transaction_return_to", sql`${table.returnTo} LIKE '/%' AND ${table.returnTo} NOT LIKE '//%'`)
  ]
);

/** Person-owned authorization and sync projection for an external provider. */
export const integrationConnections = pgTable(
  "integration_connections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id").notNull(),
    recoveryConnectionId: uuid("recovery_connection_id").notNull(),
    consentId: uuid("consent_id").notNull(),
    providerKey: varchar("provider_key", { length: 64 }).notNull(),
    externalUserId: varchar("external_user_id", { length: 128 }),
    lifecycle: integrationConnectionLifecycle("lifecycle").default("active").notNull(),
    importEnabled: boolean("import_enabled").default(true).notNull(),
    credentialKeyId: varchar("credential_key_id", { length: 64 }),
    credentialNonce: varchar("credential_nonce", { length: 64 }),
    credentialCiphertext: text("credential_ciphertext"),
    credentialTag: varchar("credential_tag", { length: 64 }),
    failureCode: integrationSyncFailure("failure_code"),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true, mode: "date" }),
    lastSuccessfulSyncAt: timestamp("last_successful_sync_at", { withTimezone: true, mode: "date" }),
    lastDataAt: timestamp("last_data_at", { withTimezone: true, mode: "date" }),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    leaseOwner: varchar("lease_owner", { length: 128 }),
    leaseUntil: timestamp("lease_until", { withTimezone: true, mode: "date" }),
    remoteDisconnectPending: boolean("remote_disconnect_pending").default(false).notNull(),
    remoteDisconnectAttempts: integer("remote_disconnect_attempts").default(0).notNull(),
    remoteRevokeUnconfirmed: boolean("remote_revoke_unconfirmed").default(false).notNull(),
    connectedAt: timestamp("connected_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    disconnectedAt: timestamp("disconnected_at", { withTimezone: true, mode: "date" }),
    historicalImportStatus: integrationHistoricalImportStatus("historical_import_status").default("not_requested").notNull(),
    historicalCursorBefore: date("historical_cursor_before"),
    historicalScopeFromDate: date("historical_scope_from_date").default("2000-01-01").notNull(),
    historicalRequestedAt: timestamp("historical_requested_at", { withTimezone: true, mode: "date" }),
    historicalLastAttemptAt: timestamp("historical_last_attempt_at", { withTimezone: true, mode: "date" }),
    historicalCompletedAt: timestamp("historical_completed_at", { withTimezone: true, mode: "date" }),
    historicalNextAttemptAt: timestamp("historical_next_attempt_at", { withTimezone: true, mode: "date" }),
    historicalFailureCode: integrationSyncFailure("historical_failure_code"),
    historicalClaimToken: uuid("historical_claim_token"),
    historicalClaimUntil: timestamp("historical_claim_until", { withTimezone: true, mode: "date" }),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull()
  },
  (table) => [
    unique("integration_connection_id_person_uq").on(table.id,table.personId),
    foreignKey({
      name: "integration_connection_recovery_person_fk",
      columns: [table.recoveryConnectionId, table.personId],
      foreignColumns: [recoveryConnections.id, recoveryConnections.personId]
    }).onDelete("cascade"),
    foreignKey({
      name: "integration_connection_consent_recovery_fk",
      columns: [table.consentId, table.recoveryConnectionId, table.personId],
      foreignColumns: [recoveryConsents.id, recoveryConsents.connectionId, recoveryConsents.personId]
    }).onDelete("cascade"),
    check("integration_external_identity_shape", sql`(${table.providerKey} = 'garmin_personal' AND (${table.externalUserId} IS NULL OR length(${table.externalUserId}) > 0)) OR (${table.providerKey} <> 'garmin_personal' AND ${table.externalUserId} IS NOT NULL AND length(${table.externalUserId}) > 0)`),
    unique("integration_connections_person_provider_uq").on(table.personId, table.providerKey),
    unique("integration_connections_recovery_uq").on(table.recoveryConnectionId),
    index("integration_connections_claim_idx").on(table.importEnabled, table.nextAttemptAt, table.leaseUntil),
    check(
      "integration_connections_credential_shape",
      sql`(${table.credentialKeyId} IS NULL AND ${table.credentialNonce} IS NULL AND ${table.credentialCiphertext} IS NULL AND ${table.credentialTag} IS NULL)
        OR (${table.credentialKeyId} IS NOT NULL AND ${table.credentialNonce} IS NOT NULL AND ${table.credentialCiphertext} IS NOT NULL AND ${table.credentialTag} IS NOT NULL)`
    ),
    check(
      "integration_connections_lifecycle_shape",
      sql`(${table.lifecycle} = 'disconnected' AND ${table.importEnabled} = false AND ${table.disconnectedAt} IS NOT NULL)
        OR (${table.lifecycle} <> 'disconnected' AND ${table.disconnectedAt} IS NULL)`
    ),
    check(
      "integration_connections_historical_claim_shape",
      sql`(${table.historicalClaimToken} IS NULL AND ${table.historicalClaimUntil} IS NULL)
        OR (${table.historicalClaimToken} IS NOT NULL AND ${table.historicalClaimUntil} IS NOT NULL)`
    ),
    check(
      "integration_connections_historical_state_shape",
      sql`(${table.historicalImportStatus} = 'not_requested'
          AND ${table.historicalCursorBefore} IS NULL
          AND ${table.historicalRequestedAt} IS NULL
          AND ${table.historicalLastAttemptAt} IS NULL
          AND ${table.historicalCompletedAt} IS NULL
          AND ${table.historicalNextAttemptAt} IS NULL
          AND ${table.historicalFailureCode} IS NULL
          AND ${table.historicalClaimToken} IS NULL)
        OR (${table.historicalImportStatus} = 'running'
          AND ${table.historicalRequestedAt} IS NOT NULL
          AND ${table.historicalCompletedAt} IS NULL)
        OR (${table.historicalImportStatus} = 'completed'
          AND ${table.historicalCursorBefore} = ${table.historicalScopeFromDate}
          AND ${table.historicalRequestedAt} IS NOT NULL
          AND ${table.historicalCompletedAt} IS NOT NULL
          AND ${table.historicalNextAttemptAt} IS NULL
          AND ${table.historicalFailureCode} IS NULL
          AND ${table.historicalClaimToken} IS NULL)
        OR (${table.historicalImportStatus} = 'failed'
          AND ${table.historicalRequestedAt} IS NOT NULL
          AND ${table.historicalCompletedAt} IS NULL
          AND ${table.historicalNextAttemptAt} IS NULL
          AND ${table.historicalFailureCode} IS NOT NULL
          AND ${table.historicalClaimToken} IS NULL)`
    )
  ]
);

/** Private backwards scan positions, initialized lazily under the connection's history lease. */
export const garminHistoryProgress = pgTable("garmin_history_progress", {
  connectionId: uuid("connection_id").notNull(),
  consentId: uuid("consent_id").notNull(),
  source: varchar("source", { length: 32, enum: garminHistorySources }).notNull(),
  cursorBefore: date("cursor_before").notNull(),
  lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
  attemptToken: uuid("attempt_token")
}, table => [
  primaryKey({ name: "garmin_history_pk", columns: [table.connectionId, table.source] }),
  foreignKey({ name: "garmin_history_connection_fk", columns: [table.connectionId],
    foreignColumns: [integrationConnections.id] }).onDelete("cascade"),
  check("garmin_history_source_check", sql`${table.source} in (${sql.raw(garminHistorySources.map(key => "'" + key + "'").join(", "))})`)
]);

/** Person-owned forward-only import authority; bounds survive connection erasure. */
export const integrationCutovers = pgTable("integration_cutovers", {
  id: uuid("id").defaultRandom().primaryKey(),
  personId: uuid("person_id").notNull().references(() => persons.id, { onDelete: "cascade" }),
  sourceProvider: varchar("source_provider", { length: 64 }).default("intervals_icu").notNull(),
  targetProvider: varchar("target_provider", { length: 64 }).default("garmin_personal").notNull(),
  sourceConnectionId: uuid("source_connection_id"),
  targetConnectionId: uuid("target_connection_id"),
  sourceRecoveryConnectionId: uuid("source_recovery_connection_id"),
  targetRecoveryConnectionId: uuid("target_recovery_connection_id"),
  sourceConsentId: uuid("source_consent_id"),
  targetConsentId: uuid("target_consent_id"),
  startsOn: date("starts_on").notNull(),
  timezone: varchar("timezone", { length: 64 }).notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true, mode: "date" }).notNull(),
  sourceDrainsUntil: timestamp("source_drains_until", { withTimezone: true, mode: "date" }).notNull(),
  state: varchar("state", { length: 16 }).$type<"scheduled" | "draining" | "active" | "failed" | "cancelled">().default("scheduled").notNull(),
  version: integer("version").default(1).notNull(),
  capabilityVersion: varchar("capability_version", { length: 128 }).notNull(),
  acceptedCoverageGaps: text("accepted_coverage_gaps").array().default(sql`'{}'::text[]`).notNull(),
  dedupeKey: varchar("dedupe_key", { length: 200 }).notNull(),
  actorPersonId: uuid("actor_person_id").references(() => persons.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  activatedAt: timestamp("activated_at", { withTimezone: true, mode: "date" }),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: "date" }),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  failureCode: varchar("failure_code", { length: 64 }),
  lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true, mode: "date" }),
  sourceRevocationUnconfirmed: boolean("source_revocation_unconfirmed").default(false).notNull(),
  restoreSuppressed: boolean("restore_suppressed").default(false).notNull(),
  policyJournalHash: varchar("policy_journal_hash", { length: 64 }),
  policyJournalAt: timestamp("policy_journal_at", { withTimezone: true, mode: "date" })
}, (table) => [
  foreignKey({ name: "cutover_source_connection_fk", columns: [table.sourceConnectionId], foreignColumns: [integrationConnections.id] }).onDelete("set null"),
  foreignKey({ name: "cutover_target_connection_fk", columns: [table.targetConnectionId], foreignColumns: [integrationConnections.id] }).onDelete("set null"),
  foreignKey({ name: "cutover_source_recovery_fk", columns: [table.sourceRecoveryConnectionId], foreignColumns: [recoveryConnections.id] }).onDelete("set null"),
  foreignKey({ name: "cutover_target_recovery_fk", columns: [table.targetRecoveryConnectionId], foreignColumns: [recoveryConnections.id] }).onDelete("set null"),
  foreignKey({ name: "cutover_source_consent_fk", columns: [table.sourceConsentId], foreignColumns: [recoveryConsents.id] }).onDelete("set null"),
  foreignKey({ name: "cutover_target_consent_fk", columns: [table.targetConsentId], foreignColumns: [recoveryConsents.id] }).onDelete("set null"),
  uniqueIndex("integration_cutovers_pending_person_uq").on(table.personId).where(sql`${table.state} IN ('scheduled', 'draining', 'active')`),
  unique("integration_cutovers_request_uq").on(table.personId, table.dedupeKey),
  check("integration_cutovers_journal_proof", sql`(${table.policyJournalHash} IS NULL) = (${table.policyJournalAt} IS NULL)`),
  check("integration_cutovers_pair", sql`${table.sourceProvider} = 'intervals_icu' AND ${table.targetProvider} = 'garmin_personal'`),
  check("integration_cutovers_state", sql`${table.state} IN ('scheduled','draining','active','failed','cancelled') AND ${table.version} > 0`),
  check("integration_cutovers_dates", sql`${table.sourceDrainsUntil} > ${table.startsAt}`),
  check("integration_cutovers_activation", sql`(${table.state} IN ('draining','active')) = (${table.activatedAt} IS NOT NULL)`),
  check("integration_cutovers_gaps", sql`${table.acceptedCoverageGaps} <@ ARRAY['recovery.hrv_rmssd','recovery.sleep_score','training.normalized_load','training.device_attribution','training.original_fit']::text[]`),
  index("integration_cutovers_due_idx").on(table.state, table.startsAt, table.sourceDrainsUntil)
]);

/** Bounded technical inbox identity; raw provider JSON is intentionally absent. */
export const integrationInbox = pgTable(
  "integration_inbox",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    connectionId: uuid("connection_id").notNull(),
    consentId: uuid("consent_id"),
    kind: integrationInboxKind("kind").notNull(),
    providerIdentity: varchar("provider_identity", { length: 256 }).notNull(),
    checksum: varchar("checksum", { length: 64 }).notNull(),
    status: integrationInboxStatus("status").default("pending").notNull(),
    failureCode: integrationSyncFailure("failure_code"),
    receivedAt: timestamp("received_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    activityDetailsIssue: varchar("activity_details_issue", { length: 64 }).$type<ActivityDetailsIssue>(),
    activityDetailsAttemptedAt: timestamp("activity_details_attempted_at", { withTimezone: true, mode: "date" }),
    normalizedAt: timestamp("normalized_at", { withTimezone: true, mode: "date" })
  },
  (table) => [
    foreignKey({
      name: "integration_inbox_connection_fk",
      columns: [table.connectionId],
      foreignColumns: [integrationConnections.id]
    }).onDelete("cascade"),
    foreignKey({
      name: "integration_inbox_consent_fk",
      columns: [table.consentId],
      foreignColumns: [recoveryConsents.id]
    }).onDelete("cascade"),
    index("integration_inbox_delivery_idx").on(
      table.connectionId,
      table.consentId,
      table.kind,
      table.providerIdentity,
      table.receivedAt
    )
  ]
);

/** Current pointer from a provider fact identity to its immutable Recovery chain. */
export const integrationRecoveryFacts = pgTable(
  "integration_recovery_facts",
  {
    connectionId: uuid("connection_id").notNull(),
    providerIdentity: varchar("provider_identity", { length: 256 }).notNull(),
    factKey: varchar("fact_key", { length: 64 }).notNull(),
    normalizedChecksum: varchar("normalized_checksum", { length: 64 }).notNull(),
    observationId: uuid("observation_id").notNull(),
    confirmedConsentId: uuid("confirmed_consent_id"),
    confirmedDeliveryId: uuid("confirmed_delivery_id"),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull()
  },
  (table) => [
    foreignKey({
      name: "integration_recovery_fact_connection_fk",
      columns: [table.connectionId],
      foreignColumns: [integrationConnections.id]
    }).onDelete("cascade"),
    foreignKey({
      name: "integration_recovery_fact_consent_fk",
      columns: [table.confirmedConsentId],
      foreignColumns: [recoveryConsents.id]
    }).onDelete("cascade"),
    foreignKey({
      name: "integration_recovery_fact_delivery_fk",
      columns: [table.confirmedDeliveryId],
      foreignColumns: [integrationInbox.id]
    }).onDelete("cascade"),
    foreignKey({
      name: "integration_recovery_fact_observation_fk",
      columns: [table.observationId],
      foreignColumns: [recoveryObservations.id]
    }).onDelete("cascade"),
    unique("integration_recovery_fact_identity_uq").on(table.connectionId, table.providerIdentity, table.factKey)
  ]
);

/** Typed immutable external activity summary owned by Training. */
export const integrationActivityFacts = pgTable(
  "integration_activity_facts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    connectionId: uuid("connection_id").notNull(),
    personId: uuid("person_id").notNull(),
    providerIdentity: varchar("provider_identity", { length: 256 }).notNull(),
    normalizedChecksum: varchar("normalized_checksum", { length: 64 }).notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" }).notNull(),
    localDate: date("local_date", { mode: "string" }).notNull(),
    timezone: varchar("timezone", { length: 64 }).notNull(),
    name: varchar("name", { length: 256 }).notNull(),
    durationSeconds: integer("duration_seconds").notNull(),
    distanceMeters: numeric("distance_meters", { precision: 12, scale: 3 }),
    trainingLoad: numeric("training_load", { precision: 12, scale: 3 }),
    trainingLoadBasis: varchar("training_load_basis", { length: 64 }),
    trainingLoadBasisVersion: varchar("training_load_basis_version", { length: 128 }),
    trainingStressScore: numeric("training_stress_score", { precision: 14, scale: 3 }),
    providerExerciseLoad: numeric("provider_exercise_load", { precision: 14, scale: 3 }),
    aerobicTrainingEffect: numeric("aerobic_training_effect", { precision: 14, scale: 3 }),
    anaerobicTrainingEffect: numeric("anaerobic_training_effect", { precision: 14, scale: 3 }),
    caloriesKcal: numeric("calories_kcal", { precision: 14, scale: 3 }),
    averagePowerWatts: numeric("average_power_watts", { precision: 14, scale: 3 }),
    normalizedPowerWatts: numeric("normalized_power_watts", { precision: 14, scale: 3 }),
    maximumPowerWatts: numeric("maximum_power_watts", { precision: 14, scale: 3 }),
    intensityFactor: numeric("intensity_factor", { precision: 14, scale: 3 }),
    bodyBatteryDelta: numeric("body_battery_delta", { precision: 14, scale: 3 }),
    providerExerciseLoadBasis: varchar("provider_exercise_load_basis", { length: 64 }),
    averageHeartRate: numeric("average_heart_rate", { precision: 8, scale: 3 }),
    maximumHeartRate: numeric("maximum_heart_rate", { precision: 8, scale: 3 }),
    deviceName: varchar("device_name", { length: 256 }),
    sourceProvider: varchar("source_provider", { length: 64 }).notNull(),
    garminAttributed: boolean("garmin_attributed").notNull(),
    supersedesId: uuid("supersedes_id"),
    correctionReason: varchar("correction_reason", { length: 256 }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull()
  },
  (table) => [
    foreignKey({
      name: "integration_activity_connection_fk",
      columns: [table.connectionId],
      foreignColumns: [integrationConnections.id]
    }).onDelete("cascade"),
    foreignKey({
      name: "integration_activity_person_fk",
      columns: [table.personId],
      foreignColumns: [persons.id]
    }).onDelete("cascade"),
    foreignKey({
      name: "integration_activity_supersedes_fk",
      columns: [table.supersedesId],
      foreignColumns: [table.id]
    }),
    uniqueIndex("integration_activity_supersedes_uq").on(table.supersedesId).where(sql`${table.supersedesId} IS NOT NULL`),
    unique("integration_activity_id_person_uq").on(table.id, table.personId),
    index("integration_activity_person_date_idx").on(table.personId, table.localDate),
    check("activity_physiology_ranges",sql`(${table.trainingStressScore} IS NULL OR ${table.trainingStressScore} BETWEEN 0 AND 10000) AND (${table.providerExerciseLoad} IS NULL OR ${table.providerExerciseLoad} BETWEEN 0 AND 100000) AND (${table.aerobicTrainingEffect} IS NULL OR ${table.aerobicTrainingEffect} BETWEEN 0 AND 5) AND (${table.anaerobicTrainingEffect} IS NULL OR ${table.anaerobicTrainingEffect} BETWEEN 0 AND 5) AND (${table.caloriesKcal} IS NULL OR ${table.caloriesKcal} BETWEEN 0 AND 100000) AND (${table.averagePowerWatts} IS NULL OR ${table.averagePowerWatts} BETWEEN 0 AND 10000) AND (${table.normalizedPowerWatts} IS NULL OR ${table.normalizedPowerWatts} BETWEEN 0 AND 10000) AND (${table.maximumPowerWatts} IS NULL OR ${table.maximumPowerWatts} BETWEEN 0 AND 10000) AND (${table.intensityFactor} IS NULL OR ${table.intensityFactor} BETWEEN 0 AND 10) AND (${table.bodyBatteryDelta} IS NULL OR ${table.bodyBatteryDelta} BETWEEN -100 AND 100)`),
    check("activity_provider_load_basis",sql`(${table.providerExerciseLoad} IS NULL AND ${table.providerExerciseLoadBasis} IS NULL) OR (${table.providerExerciseLoad} IS NOT NULL AND ${table.providerExerciseLoadBasis} IS NOT NULL AND ${table.providerExerciseLoadBasis}='garmin_activity_training_load_v1')`),
    check("integration_activity_duration_nonnegative", sql`${table.durationSeconds} >= 0`),
    check(
      "integration_activity_load_semantics_shape",
      sql`(${table.trainingLoadBasis} IS NULL AND ${table.trainingLoadBasisVersion} IS NULL)
        OR (${table.trainingLoadBasis} IS NOT NULL AND ${table.trainingLoadBasisVersion} IS NOT NULL)`
    ),
    check(
      "integration_activity_correction_shape",
      sql`(${table.supersedesId} IS NULL AND ${table.correctionReason} IS NULL)
        OR (${table.supersedesId} IS NOT NULL AND ${table.correctionReason} IS NOT NULL)`
    )
  ]
);

/** Immutable normalized activity detail versions owned by Training, scoped to one consent generation. */
export const externalActivityDetails = pgTable("external_activity_details", {
  id: uuid("id").defaultRandom().primaryKey(),
  personId: uuid("person_id").notNull(), connectionId: uuid("connection_id").notNull(), consentId: uuid("consent_id").notNull(),
  lineageRootActivityId: uuid("lineage_root_activity_id").notNull(), sourceActivityVersion: uuid("source_activity_version").notNull(),
  fileChecksum: varchar("file_checksum", { length: 64 }).notNull(), normalizationVersion: varchar("normalization_version", { length: 64 }).notNull(),
  payload: jsonb("payload").$type<ActivityDetailsPayload>(), supersedesId: uuid("supersedes_id"),
  importedAt: timestamp("imported_at", { withTimezone: true, mode: "date" }).defaultNow().notNull()
}, (table) => [
  foreignKey({ name: "activity_details_person_fk", columns: [table.personId], foreignColumns: [persons.id] }).onDelete("cascade"),
  foreignKey({ name: "activity_details_connection_fk", columns: [table.connectionId], foreignColumns: [integrationConnections.id] }).onDelete("cascade"),
  foreignKey({ name: "activity_details_consent_fk", columns: [table.consentId], foreignColumns: [recoveryConsents.id] }).onDelete("cascade"),
  foreignKey({ name: "activity_details_root_person_fk", columns: [table.lineageRootActivityId, table.personId], foreignColumns: [integrationActivityFacts.id, integrationActivityFacts.personId] }).onDelete("cascade"),
  foreignKey({ name: "activity_details_source_person_fk", columns: [table.sourceActivityVersion, table.personId], foreignColumns: [integrationActivityFacts.id, integrationActivityFacts.personId] }).onDelete("cascade"),
  foreignKey({ name: "activity_details_successor_person_fk", columns: [table.supersedesId, table.personId], foreignColumns: [table.id, table.personId] }).onDelete("cascade"),
  unique("activity_details_id_person_uq").on(table.id, table.personId),
  uniqueIndex("activity_details_successor_uq").on(table.supersedesId).where(sql`${table.supersedesId} IS NOT NULL`),
  index("activity_details_root_consent_idx").on(table.lineageRootActivityId, table.consentId),
  check("activity_details_checksum_shape", sql`${table.fileChecksum} ~ '^[0-9a-f]{64}$'`)
]);

/** Append-only user authority relating one external activity lineage to a program. */
export const externalActivityProgramClassifications = pgTable(
  "external_activity_program_classifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id").notNull(),
    lineageRootActivityId: uuid("lineage_root_activity_id").notNull(),
    activityId: uuid("activity_id").notNull(),
    programId: uuid("program_id").notNull(),
    programVersionId: uuid("program_version_id").notNull(),
    kind: varchar("kind", { length: 32 }).notNull(),
    workoutPosition: smallint("workout_position"),
    supersedesId: uuid("supersedes_id"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "ext_activity_class_person_fk",
      columns: [table.personId],
      foreignColumns: [persons.id]
    }).onDelete("cascade"),
    foreignKey({
      name: "ext_activity_class_root_fk",
      columns: [table.lineageRootActivityId, table.personId],
      foreignColumns: [integrationActivityFacts.id, integrationActivityFacts.personId]
    }).onDelete("cascade"),
    foreignKey({
      name: "ext_activity_class_fact_fk",
      columns: [table.activityId, table.personId],
      foreignColumns: [integrationActivityFacts.id, integrationActivityFacts.personId]
    }).onDelete("cascade"),
    foreignKey({
      name: "ext_activity_class_version_fk",
      columns: [table.programVersionId, table.programId, table.personId],
      foreignColumns: [
        trainingProgramVersions.id,
        trainingProgramVersions.programId,
        trainingProgramVersions.personId
      ]
    }).onDelete("cascade"),
    foreignKey({
      name: "ext_activity_class_workout_fk",
      columns: [table.programVersionId, table.workoutPosition],
      foreignColumns: [
        trainingProgramWorkouts.programVersionId,
        trainingProgramWorkouts.position
      ]
    }),
    foreignKey({
      name: "ext_activity_class_supersedes_fk",
      columns: [table.supersedesId, table.personId, table.lineageRootActivityId],
      foreignColumns: [table.id, table.personId, table.lineageRootActivityId]
    }),
    unique("ext_activity_class_id_person_uq").on(table.id, table.personId),
    unique("ext_activity_class_id_owner_root_uq").on(
      table.id,
      table.personId,
      table.lineageRootActivityId
    ),
    uniqueIndex("ext_activity_class_initial_uq")
      .on(table.lineageRootActivityId)
      .where(sql`${table.supersedesId} IS NULL`),
    uniqueIndex("ext_activity_class_supersedes_uq")
      .on(table.supersedesId)
      .where(sql`${table.supersedesId} IS NOT NULL`),
    index("ext_activity_class_current_idx").on(
      table.personId,
      table.lineageRootActivityId,
      table.createdAt
    ),
    check(
      "ext_activity_class_shape",
      sql`(${table.kind} = 'program_workout' AND ${table.workoutPosition} IS NOT NULL)
        OR (${table.kind} = 'not_program_workout' AND ${table.workoutPosition} IS NULL)`
    ),
    check(
      "ext_activity_class_no_self_supersession",
      sql`${table.supersedesId} IS NULL OR ${table.supersedesId} <> ${table.id}`
    )
  ]
);

export const recoveryAssessmentPolicies = pgTable(
  "recovery_assessment_policies",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    key: varchar("key", { length: 128 }).notNull(),
    name: varchar("name", { length: 256 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull()
  },
  (table) => [unique("recovery_assessment_policies_key_uq").on(table.key)]
);

export const recoveryAssessmentPolicyVersions = pgTable(
  "recovery_assessment_policy_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    policyId: uuid("policy_id").notNull(),
    version: integer("version").notNull(),
    effectiveFrom: timestamp("effective_from", { withTimezone: true, mode: "date" }).notNull(),
    effectiveUntil: timestamp("effective_until", { withTimezone: true, mode: "date" }),
    analysisWindowDays: smallint("analysis_window_days").notNull(),
    minimumObservations: smallint("minimum_observations").notNull(),
    sufficientObservations: smallint("sufficient_observations").notNull(),
    insufficientConfidenceCap: numeric("insufficient_confidence_cap", { precision: 4, scale: 3 }).notNull(),
    poorQualityConfidenceCap: numeric("poor_quality_confidence_cap", { precision: 4, scale: 3 }).notNull(),
    targetSleepMinutes: smallint("target_sleep_minutes").notNull(),
    fatigueWeight: numeric("fatigue_weight", { precision: 6, scale: 3 }).notNull(),
    sorenessWeight: numeric("soreness_weight", { precision: 6, scale: 3 }).notNull(),
    stressWeight: numeric("stress_weight", { precision: 6, scale: 3 }).notNull(),
    lowEnergyWeight: numeric("low_energy_weight", { precision: 6, scale: 3 }).notNull(),
    lowSleepQualityWeight: numeric("low_sleep_quality_weight", { precision: 6, scale: 3 }).notNull(),
    sleepDeficitWeight: numeric("sleep_deficit_weight", { precision: 6, scale: 3 }).notNull(),
    externalSetWeight: numeric("external_set_weight", { precision: 6, scale: 3 }).notNull(),
    bodyweightSetWeight: numeric("bodyweight_set_weight", { precision: 6, scale: 3 }).notNull(),
    assistedSetWeight: numeric("assisted_set_weight", { precision: 6, scale: 3 }).notNull(),
    moderateRiskThreshold: numeric("moderate_risk_threshold", { precision: 6, scale: 3 }).notNull(),
    highRiskThreshold: numeric("high_risk_threshold", { precision: 6, scale: 3 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "recovery_assessment_policy_version_policy_fk",
      columns: [table.policyId],
      foreignColumns: [recoveryAssessmentPolicies.id]
    }).onDelete("cascade"),
    unique("recovery_assessment_policy_versions_policy_version_uq").on(
      table.policyId,
      table.version
    ),
    check(
      "recovery_assessment_policy_versions_values",
      sql`${table.version} > 0
          AND ${table.analysisWindowDays} > 0
          AND ${table.minimumObservations} > 0
          AND ${table.sufficientObservations} >= ${table.minimumObservations}
          AND ${table.insufficientConfidenceCap} BETWEEN 0 AND 1
          AND ${table.poorQualityConfidenceCap} BETWEEN 0 AND 1
          AND ${table.targetSleepMinutes} > 0
          AND ${table.fatigueWeight} >= 0
          AND ${table.sorenessWeight} >= 0
          AND ${table.stressWeight} >= 0
          AND ${table.lowEnergyWeight} >= 0
          AND ${table.lowSleepQualityWeight} >= 0
          AND ${table.sleepDeficitWeight} >= 0
          AND ${table.externalSetWeight} >= 0
          AND ${table.bodyweightSetWeight} >= 0
          AND ${table.assistedSetWeight} >= 0
          AND ${table.moderateRiskThreshold} >= 0
          AND ${table.highRiskThreshold} > ${table.moderateRiskThreshold}
          AND (${table.effectiveUntil} IS NULL OR ${table.effectiveUntil} > ${table.effectiveFrom})`
    )
  ]
);

export const recoveryAssessments = pgTable(
  "recovery_assessments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id").notNull(),
    policyVersionId: uuid("policy_version_id").notNull(),
    asOf: timestamp("as_of", { withTimezone: true, mode: "date" }).notNull(),
    windowStart: timestamp("window_start", { withTimezone: true, mode: "date" }).notNull(),
    windowEnd: timestamp("window_end", { withTimezone: true, mode: "date" }).notNull(),
    localDate: date("local_date", { mode: "string" }).notNull(),
    timezone: varchar("timezone", { length: 64 }).notNull(),
    readinessScore: numeric("readiness_score", { precision: 6, scale: 3 }).notNull(),
    riskLevel: recoveryRiskLevel("risk_level").notNull(),
    confidence: numeric("confidence", { precision: 4, scale: 3 }).notNull(),
    dataQuality: recoveryAssessmentDataQuality("data_quality").notNull(),
    hardStop: boolean("hard_stop").notNull(),
    evidenceChecksum: varchar("evidence_checksum", { length: 128 }).notNull(),
    calculationSnapshot: jsonb("calculation_snapshot").$type<Record<string, unknown>>().notNull(),
    dedupeKey: varchar("dedupe_key", { length: 256 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "recovery_assessment_person_fk",
      columns: [table.personId],
      foreignColumns: [persons.id]
    }),
    foreignKey({
      name: "recovery_assessment_policy_version_fk",
      columns: [table.policyVersionId],
      foreignColumns: [recoveryAssessmentPolicyVersions.id]
    }),
    unique("recovery_assessments_id_person_uq").on(table.id, table.personId),
    unique("recovery_assessments_person_dedupe_uq").on(table.personId, table.dedupeKey),
    unique("recovery_assessments_person_evidence_uq").on(
      table.personId,
      table.policyVersionId,
      table.evidenceChecksum
    ),
    check(
      "recovery_assessments_values",
      sql`${table.windowEnd} >= ${table.windowStart}
          AND ${table.readinessScore} BETWEEN 0 AND 100
          AND ${table.confidence} BETWEEN 0 AND 1
          AND (NOT ${table.hardStop} OR ${table.riskLevel} = 'blocked')`
    )
  ]
);

export const recoveryAssessmentObservationEvidence = pgTable(
  "recovery_assessment_observation_evidence",
  {
    assessmentId: uuid("assessment_id").notNull(),
    observationId: uuid("observation_id").notNull(),
    personId: uuid("person_id").notNull()
  },
  (table) => [
    foreignKey({
      name: "recovery_assessment_observation_assessment_fk",
      columns: [table.assessmentId, table.personId],
      foreignColumns: [recoveryAssessments.id, recoveryAssessments.personId]
    }).onDelete("cascade"),
    foreignKey({
      name: "recovery_assessment_observation_observation_fk",
      columns: [table.observationId, table.personId],
      foreignColumns: [recoveryObservations.id, recoveryObservations.personId]
    }),
    unique("recovery_assessment_observation_evidence_uq").on(
      table.assessmentId,
      table.observationId
    )
  ]
);

export const recoveryAssessmentTrainingEvidence = pgTable(
  "recovery_assessment_training_evidence",
  {
    assessmentId: uuid("assessment_id").notNull(),
    workoutSessionId: uuid("workout_session_id").notNull(),
    personId: uuid("person_id").notNull()
  },
  (table) => [
    foreignKey({
      name: "recovery_assessment_training_assessment_fk",
      columns: [table.assessmentId, table.personId],
      foreignColumns: [recoveryAssessments.id, recoveryAssessments.personId]
    }).onDelete("cascade"),
    foreignKey({
      name: "recovery_assessment_training_session_fk",
      columns: [table.workoutSessionId, table.personId],
      foreignColumns: [workoutSessions.id, workoutSessions.personId]
    }),
    unique("recovery_assessment_training_evidence_uq").on(
      table.assessmentId,
      table.workoutSessionId
    )
  ]
);

export const coachingPolicies = pgTable(
  "coaching_policies",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    key: varchar("key", { length: 128 }).notNull(),
    name: varchar("name", { length: 256 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull()
  },
  (table) => [unique("coaching_policies_key_uq").on(table.key)]
);

export const coachingPolicyVersions = pgTable(
  "coaching_policy_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    policyId: uuid("policy_id").notNull(),
    version: integer("version").notNull(),
    effectiveFrom: timestamp("effective_from", { withTimezone: true, mode: "date" }).notNull(),
    effectiveUntil: timestamp("effective_until", { withTimezone: true, mode: "date" }),
    recommendationTtlMinutes: integer("recommendation_ttl_minutes").notNull(),
    minimumConfidence: numeric("minimum_confidence", { precision: 4, scale: 3 }).notNull(),
    highRiskLoadFactor: numeric("high_risk_load_factor", { precision: 4, scale: 3 }).notNull(),
    repetitionReduction: smallint("repetition_reduction").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "coaching_policy_version_policy_fk",
      columns: [table.policyId],
      foreignColumns: [coachingPolicies.id]
    }).onDelete("cascade"),
    unique("coaching_policy_versions_policy_version_uq").on(table.policyId, table.version),
    check(
      "coaching_policy_versions_values",
      sql`${table.version} > 0
          AND ${table.recommendationTtlMinutes} > 0
          AND ${table.minimumConfidence} BETWEEN 0 AND 1
          AND ${table.highRiskLoadFactor} > 0
          AND ${table.highRiskLoadFactor} < 1
          AND ${table.repetitionReduction} > 0
          AND (${table.effectiveUntil} IS NULL OR ${table.effectiveUntil} > ${table.effectiveFrom})`
    )
  ]
);

export const coachingRecommendations = pgTable(
  "coaching_recommendations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id").notNull(),
    kind: coachingRecommendationKind("kind").notNull(),
    policyVersionId: uuid("policy_version_id").notNull(),
    asOf: timestamp("as_of", { withTimezone: true, mode: "date" }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
    evidenceChecksum: varchar("evidence_checksum", { length: 128 }).notNull(),
    explanation: varchar("explanation", { length: 2048 }).notNull(),
    dedupeKey: varchar("dedupe_key", { length: 256 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "coaching_recommendation_person_fk",
      columns: [table.personId],
      foreignColumns: [persons.id]
    }),
    foreignKey({
      name: "coaching_recommendation_policy_version_fk",
      columns: [table.policyVersionId],
      foreignColumns: [coachingPolicyVersions.id]
    }),
    unique("coaching_recommendations_id_person_uq").on(table.id, table.personId),
    unique("coaching_recommendations_person_dedupe_uq").on(table.personId, table.dedupeKey),
    unique("coaching_recommendations_person_evidence_uq").on(
      table.personId,
      table.policyVersionId,
      table.evidenceChecksum
    ),
    check("coaching_recommendations_expiry", sql`${table.expiresAt} > ${table.asOf}`)
  ]
);

/** Typed immutable detail for the API-owned daily recommendation snapshot. */
export const coachingDailyAssessmentDetails = pgTable(
  "coaching_daily_assessment_details",
  {
    recommendationId: uuid("recommendation_id").primaryKey(),
    personId: uuid("person_id").notNull(),
    localDate: date("local_date", { mode: "string" }).notNull(),
    timezone: varchar("timezone", { length: 64 }).notNull(),
    status: dailyAssessmentStatus("status").notNull(),
    confidence: numeric("confidence", { precision: 4, scale: 3 }).notNull(),
    policyVersion: varchar("policy_version", { length: 128 }).notNull(),
    usedFacts: jsonb("used_facts").$type<DailyAssessmentUsedFacts>().notNull(),
    missingImportantData: text("missing_important_data").array().notNull(),
    reasons: text("reasons").array().notNull(),
    recommendedAction: jsonb("recommended_action").$type<DailyNextAction>().notNull(),
    alternatives: jsonb("alternatives").$type<DailyNextAction[]>().notNull(),
    limitations: text("limitations").array().notNull(),
    personalBaseline: jsonb("personal_baseline").$type<DailyAssessmentPersonalBaseline>(),
    personalBaselineCalculation: jsonb("personal_baseline_calculation").$type<DailyAssessmentPersonalCalculation>(),
    movement: jsonb("movement").$type<DailyAssessmentMovement>()
  },
  (table) => [
    foreignKey({
      name: "coaching_daily_assessment_recommendation_fk",
      columns: [table.recommendationId, table.personId],
      foreignColumns: [coachingRecommendations.id, coachingRecommendations.personId]
    }).onDelete("cascade"),
    unique("coach_daily_assessment_id_person_uq").on(
      table.recommendationId,
      table.personId
    ),
    index("coaching_daily_assessment_person_date_idx").on(table.personId, table.localDate),
    check("coaching_daily_assessment_confidence", sql`${table.confidence} BETWEEN 0 AND 1`),
    check(
      "coaching_daily_assessment_policy_payload",
        sql`(${table.policyVersion} = 'daily-assessment-v1'
            AND ${table.personalBaseline} IS NULL
            AND ${table.personalBaselineCalculation} IS NULL
            AND ${table.movement} IS NULL)
        OR (${table.policyVersion} = 'daily-assessment-v2'
            AND ${table.personalBaseline} IS NOT NULL
            AND ${table.personalBaselineCalculation} IS NOT NULL
            AND ${table.movement} IS NULL)
        OR (${table.policyVersion} in ('daily-assessment-v3', 'daily-assessment-v4', 'daily-assessment-v5', 'daily-assessment-v6')
            AND ${table.personalBaseline} IS NOT NULL
            AND ${table.personalBaselineCalculation} IS NOT NULL
            AND ${table.movement} IS NOT NULL)`
    )
  ]
);

/** Append-only typed evidence reported about one daily recommendation snapshot. */
export const coachingDailyRecommendationFeedback = pgTable(
  "coaching_daily_recommendation_feedback",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    recommendationId: uuid("recommendation_id").notNull(),
    personId: uuid("person_id").notNull(),
    actorPersonId: uuid("actor_person_id").notNull(),
    status: dailyRecommendationFeedbackStatus("status")
      .$type<DailyRecommendationFeedbackStatus>()
      .notNull(),
    comment: varchar("comment", { length: 1000 }),
    idempotencyKey: varchar("idempotency_key", { length: 256 }).notNull(),
    supersedesFeedbackId: uuid("supersedes_feedback_id"),
    reportedAt: timestamp("reported_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "coach_daily_feedback_snapshot_fk",
      columns: [table.recommendationId, table.personId],
      foreignColumns: [
        coachingDailyAssessmentDetails.recommendationId,
        coachingDailyAssessmentDetails.personId
      ]
    }).onDelete("cascade"),
    foreignKey({
      name: "coach_daily_feedback_actor_fk",
      columns: [table.actorPersonId],
      foreignColumns: [persons.id]
    }),
    unique("coach_daily_feedback_person_dedupe_uq").on(
      table.personId,
      table.idempotencyKey
    ),
    foreignKey({
      name: "coach_daily_feedback_supersedes_fk",
      columns: [table.supersedesFeedbackId],
      foreignColumns: [table.id]
    }),
    uniqueIndex("coach_daily_feedback_supersedes_uq")
      .on(table.supersedesFeedbackId)
      .where(sql`${table.supersedesFeedbackId} IS NOT NULL`),
    index("coach_daily_feedback_person_time_idx").on(
      table.personId,
      table.reportedAt
    ),
    check(
      "coach_daily_feedback_actor_owner",
      sql`${table.actorPersonId} = ${table.personId}`
    ),
    check(
      "coach_daily_feedback_comment_nonblank",
      sql`${table.comment} IS NULL OR btrim(${table.comment}) <> ''`
    )
  ]
);

/** Atomic typed criteria owned by the immutable recommendation snapshot. */
export const coachingDailyCompletionCriteria = pgTable(
  "coaching_daily_completion_criteria",
  {
    recommendationId: uuid("recommendation_id").notNull(),
    personId: uuid("person_id").notNull(),
    position: smallint("position").notNull(),
    criterionKey: varchar("criterion_key", { length: 64 }).notNull(),
    type: dailyCompletionCriterionType("type").$type<DailyCompletionCriterionType>().notNull(),
    role: dailyCompletionCriterionRole("role").notNull(),
    ownerDomain: dailyCompletionOwnerDomain("owner_domain").$type<DailyCompletionOwnerDomain>().notNull(),
    observationWindow: varchar("observation_window", { length: 64 }).notNull(),
    targetValue: numeric("target_value", { precision: 14, scale: 3 }),
    trainingProgramVersionId: uuid("training_program_version_id")
  },
  (table) => [
    primaryKey({ name: "coach_daily_completion_criteria_pk", columns: [table.recommendationId, table.position] }),
    foreignKey({
      name: "coach_daily_completion_criteria_snapshot_fk",
      columns: [table.recommendationId, table.personId],
      foreignColumns: [coachingDailyAssessmentDetails.recommendationId, coachingDailyAssessmentDetails.personId]
    }).onDelete("cascade"),
    foreignKey({
      name: "coach_daily_completion_criteria_program_fk",
      columns: [table.trainingProgramVersionId, table.personId],
      foreignColumns: [trainingProgramVersions.id, trainingProgramVersions.personId]
    }),
    unique("coach_daily_completion_criteria_key_uq").on(table.recommendationId, table.criterionKey),
    check("coach_daily_completion_criteria_position", sql`${table.position} > 0`)
  ]
);

/** Immutable conclusion over one exact evidence checksum. */
export const coachingDailyCompletionAssessments = pgTable(
  "coaching_daily_completion_assessments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    recommendationId: uuid("recommendation_id").notNull(),
    personId: uuid("person_id").notNull(),
    policyVersion: varchar("policy_version", { length: 128 }).notNull(),
    evidenceChecksum: varchar("evidence_checksum", { length: 64 }).notNull(),
    completionState: dailyCompletionState("completion_state").$type<DailyRecommendationCompletionState>().notNull(),
    evidenceMode: dailyCompletionEvidenceMode("evidence_mode").$type<DailyRecommendationEvidenceMode>().notNull(),
    reasons: text("reasons").array().notNull(),
    limitations: text("limitations").array().notNull(),
    evaluatedAt: timestamp("evaluated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull()
  },
  (table) => [
    foreignKey({
      name: "coach_daily_completion_assessment_snapshot_fk",
      columns: [table.recommendationId, table.personId],
      foreignColumns: [coachingDailyAssessmentDetails.recommendationId, coachingDailyAssessmentDetails.personId]
    }).onDelete("cascade"),
    unique("coach_daily_completion_assessment_evidence_uq").on(
      table.recommendationId, table.policyVersion, table.evidenceChecksum
    ),
    unique("coach_daily_completion_assessment_owner_uq").on(table.id, table.recommendationId, table.personId)
  ]
);

/** Per-criterion provenance; each result points to at most one owning-domain fact. */
export const coachingDailyCompletionResults = pgTable(
  "coaching_daily_completion_results",
  {
    assessmentId: uuid("assessment_id").notNull(),
    recommendationId: uuid("recommendation_id").notNull(),
    personId: uuid("person_id").notNull(),
    criterionPosition: smallint("criterion_position").notNull(),
    status: dailyCompletionResultStatus("status").notNull(),
    freshness: dailyCompletionFreshness("freshness").notNull(),
    completeness: dailyCompletionCompleteness("completeness").notNull(),
    observedAt: timestamp("observed_at", { withTimezone: true, mode: "date" }),
    limitations: text("limitations").array().notNull(),
    weightMeasurementId: uuid("weight_measurement_id"),
    mealId: uuid("meal_id"),
    workoutSessionId: uuid("workout_session_id"),
    externalActivityId: uuid("external_activity_id"),
    recoveryObservationId: uuid("recovery_observation_id"),
    trainingProgramVersionId: uuid("training_program_version_id")
  },
  (table) => [
    primaryKey({ name: "coach_daily_completion_results_pk", columns: [table.assessmentId, table.criterionPosition] }),
    foreignKey({
      name: "coach_daily_completion_results_assessment_fk",
      columns: [table.assessmentId, table.recommendationId, table.personId],
      foreignColumns: [coachingDailyCompletionAssessments.id, coachingDailyCompletionAssessments.recommendationId, coachingDailyCompletionAssessments.personId]
    }).onDelete("cascade"),
    foreignKey({
      name: "coach_daily_completion_results_criterion_fk",
      columns: [table.recommendationId, table.criterionPosition],
      foreignColumns: [coachingDailyCompletionCriteria.recommendationId, coachingDailyCompletionCriteria.position]
    }),
    foreignKey({ name: "coach_daily_completion_results_weight_fk", columns: [table.weightMeasurementId, table.personId], foreignColumns: [weightMeasurements.id, weightMeasurements.personId] }),
    foreignKey({ name: "coach_daily_completion_results_meal_fk", columns: [table.mealId, table.personId], foreignColumns: [meals.id, meals.personId] }),
    foreignKey({ name: "coach_daily_completion_results_workout_fk", columns: [table.workoutSessionId, table.personId], foreignColumns: [workoutSessions.id, workoutSessions.personId] }),
    foreignKey({ name: "coach_daily_completion_results_activity_fk", columns: [table.externalActivityId, table.personId], foreignColumns: [integrationActivityFacts.id, integrationActivityFacts.personId] }),
    foreignKey({ name: "coach_daily_completion_results_recovery_fk", columns: [table.recoveryObservationId, table.personId], foreignColumns: [recoveryObservations.id, recoveryObservations.personId] }),
    foreignKey({ name: "coach_daily_completion_results_program_fk", columns: [table.trainingProgramVersionId, table.personId], foreignColumns: [trainingProgramVersions.id, trainingProgramVersions.personId] }),
    check("coach_daily_completion_results_evidence_count", sql`num_nonnulls(${table.weightMeasurementId}, ${table.mealId}, ${table.workoutSessionId}, ${table.externalActivityId}, ${table.recoveryObservationId}, ${table.trainingProgramVersionId}) <= 1`)
  ]
);

/** Relational evidence needed to erase snapshots derived from Recovery facts. */
export const coachingDailyAssessmentRecoveryEvidence = pgTable(
  "coaching_daily_assessment_recovery_evidence",
  {
    recommendationId: uuid("recommendation_id").notNull(),
    personId: uuid("person_id").notNull(),
    observationId: uuid("observation_id").notNull()
  },
  (table) => [
    primaryKey({
      name: "coach_daily_recovery_evidence_pk",
      columns: [table.recommendationId, table.observationId]
    }),
    foreignKey({
      name: "coach_daily_recovery_evidence_recommendation_fk",
      columns: [table.recommendationId, table.personId],
      foreignColumns: [coachingRecommendations.id, coachingRecommendations.personId]
    }).onDelete("cascade"),
    foreignKey({
      name: "coach_daily_recovery_evidence_observation_fk",
      columns: [table.observationId, table.personId],
      foreignColumns: [recoveryObservations.id, recoveryObservations.personId]
    }).onDelete("cascade")
  ]
);

/** Relational assessment evidence needed for ownership and privacy erasure. */
export const coachingDailyAssessmentAssessmentEvidence = pgTable(
  "coaching_daily_assessment_assessment_evidence",
  {
    recommendationId: uuid("recommendation_id").notNull(),
    personId: uuid("person_id").notNull(),
    assessmentId: uuid("assessment_id").notNull()
  },
  (table) => [
    primaryKey({
      name: "coach_daily_assessment_evidence_pk",
      columns: [table.recommendationId, table.assessmentId]
    }),
    foreignKey({
      name: "coach_daily_assessment_evidence_recommendation_fk",
      columns: [table.recommendationId, table.personId],
      foreignColumns: [coachingRecommendations.id, coachingRecommendations.personId]
    }).onDelete("cascade"),
    foreignKey({
      name: "coach_daily_assessment_evidence_assessment_fk",
      columns: [table.assessmentId, table.personId],
      foreignColumns: [recoveryAssessments.id, recoveryAssessments.personId]
    }).onDelete("cascade")
  ]
);

/** Relational activity evidence needed to erase personal-baseline snapshots. */
export const coachingDailyAssessmentTrainingEvidence = pgTable(
  "coaching_daily_assessment_training_evidence",
  {
    recommendationId: uuid("recommendation_id").notNull(),
    personId: uuid("person_id").notNull(),
    activityId: uuid("activity_id").notNull()
  },
  (table) => [
    primaryKey({
      name: "coach_daily_training_evidence_pk",
      columns: [table.recommendationId, table.activityId]
    }),
    foreignKey({
      name: "coach_daily_training_evidence_recommendation_fk",
      columns: [table.recommendationId, table.personId],
      foreignColumns: [coachingRecommendations.id, coachingRecommendations.personId]
    }).onDelete("cascade"),
    foreignKey({
      name: "coach_daily_training_evidence_activity_fk",
      columns: [table.activityId, table.personId],
      foreignColumns: [integrationActivityFacts.id, integrationActivityFacts.personId]
    }).onDelete("cascade")
  ]
);

export const coachingTrainingAdjustmentDetails = pgTable(
  "coaching_training_adjustment_details",
  {
    recommendationId: uuid("recommendation_id").primaryKey(),
    personId: uuid("person_id").notNull(),
    programId: uuid("program_id").notNull(),
    programVersionId: uuid("program_version_id").notNull(),
    prescriptionId: uuid("prescription_id").notNull(),
    workoutPosition: smallint("workout_position").notNull(),
    prescriptionPosition: smallint("prescription_position").notNull(),
    exerciseId: uuid("exercise_id").notNull(),
    exerciseVersionId: uuid("exercise_version_id").notNull(),
    action: coachingTrainingAdjustmentAction("action").notNull(),
    reasonCode: coachingTrainingAdjustmentReason("reason_code").notNull(),
    currentTargetWeightKg: numeric("current_target_weight_kg", { precision: 12, scale: 3 }),
    suggestedTargetWeightKg: numeric("suggested_target_weight_kg", { precision: 12, scale: 3 }),
    currentRepsMin: integer("current_reps_min").notNull(),
    currentRepsMax: integer("current_reps_max").notNull(),
    suggestedRepsMin: integer("suggested_reps_min"),
    suggestedRepsMax: integer("suggested_reps_max")
  },
  (table) => [
    foreignKey({
      name: "coaching_training_adjustment_recommendation_fk",
      columns: [table.recommendationId, table.personId],
      foreignColumns: [coachingRecommendations.id, coachingRecommendations.personId]
    }).onDelete("cascade"),
    foreignKey({
      name: "coaching_training_adjustment_program_version_fk",
      columns: [table.programVersionId, table.programId, table.personId],
      foreignColumns: [trainingProgramVersions.id, trainingProgramVersions.programId, trainingProgramVersions.personId]
    }),
    foreignKey({
      name: "coaching_training_adjustment_prescription_fk",
      columns: [table.prescriptionId],
      foreignColumns: [trainingProgramPrescriptions.id]
    }),
    check(
      "coaching_training_adjustment_values",
      sql`${table.workoutPosition} > 0
          AND ${table.prescriptionPosition} > 0
          AND ${table.currentRepsMin} > 0
          AND ${table.currentRepsMax} >= ${table.currentRepsMin}
          AND (${table.currentTargetWeightKg} IS NULL OR ${table.currentTargetWeightKg} >= 0)
          AND (
            (${table.action} = 'hold'
              AND ${table.suggestedTargetWeightKg} IS NULL
              AND ${table.suggestedRepsMin} IS NULL
              AND ${table.suggestedRepsMax} IS NULL)
            OR (${table.action} = 'target_weight'
              AND ${table.currentTargetWeightKg} IS NOT NULL
              AND ${table.suggestedTargetWeightKg} IS NOT NULL
              AND ${table.suggestedTargetWeightKg} >= 0
              AND ${table.suggestedTargetWeightKg} <> ${table.currentTargetWeightKg}
              AND ${table.suggestedRepsMin} IS NULL
              AND ${table.suggestedRepsMax} IS NULL)
            OR (${table.action} = 'repetition_range'
              AND ${table.suggestedTargetWeightKg} IS NULL
              AND ${table.suggestedRepsMin} > 0
              AND ${table.suggestedRepsMax} >= ${table.suggestedRepsMin}
              AND (${table.suggestedRepsMin} <> ${table.currentRepsMin}
                OR ${table.suggestedRepsMax} <> ${table.currentRepsMax}))
          )`
    )
  ]
);

export const coachingRecommendationRecoveryEvidence = pgTable(
  "coaching_recommendation_recovery_evidence",
  {
    recommendationId: uuid("recommendation_id").notNull(),
    personId: uuid("person_id").notNull(),
    recoveryAssessmentId: uuid("recovery_assessment_id").notNull()
  },
  (table) => [
    foreignKey({
      name: "coaching_recovery_evidence_recommendation_fk",
      columns: [table.recommendationId, table.personId],
      foreignColumns: [coachingRecommendations.id, coachingRecommendations.personId]
    }).onDelete("cascade"),
    foreignKey({
      name: "coaching_recovery_evidence_assessment_fk",
      columns: [table.recoveryAssessmentId, table.personId],
      foreignColumns: [recoveryAssessments.id, recoveryAssessments.personId]
    }),
    unique("coaching_recovery_evidence_recommendation_uq").on(table.recommendationId)
  ]
);

export const coachingRecommendationTrainingSessionEvidence = pgTable(
  "coaching_recommendation_training_session_evidence",
  {
    recommendationId: uuid("recommendation_id").notNull(),
    personId: uuid("person_id").notNull(),
    workoutSessionId: uuid("workout_session_id").notNull()
  },
  (table) => [
    foreignKey({
      name: "coaching_training_evidence_recommendation_fk",
      columns: [table.recommendationId, table.personId],
      foreignColumns: [coachingRecommendations.id, coachingRecommendations.personId]
    }).onDelete("cascade"),
    foreignKey({
      name: "coaching_training_evidence_session_fk",
      columns: [table.workoutSessionId, table.personId],
      foreignColumns: [workoutSessions.id, workoutSessions.personId]
    }),
    unique("coaching_training_evidence_uq").on(table.recommendationId, table.workoutSessionId)
  ]
);

export const coachingRecommendationDecisions = pgTable(
  "coaching_recommendation_decisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    recommendationId: uuid("recommendation_id").notNull(),
    personId: uuid("person_id").notNull(),
    actorPersonId: uuid("actor_person_id").notNull(),
    outcome: coachingDecisionOutcome("outcome").notNull(),
    reason: varchar("reason", { length: 512 }).notNull(),
    dedupeKey: varchar("dedupe_key", { length: 256 }).notNull(),
    decidedAt: timestamp("decided_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull()
  },
  (table) => [
    foreignKey({
      name: "coaching_decision_recommendation_fk",
      columns: [table.recommendationId, table.personId],
      foreignColumns: [coachingRecommendations.id, coachingRecommendations.personId]
    }).onDelete("cascade"),
    foreignKey({
      name: "coaching_decision_actor_fk",
      columns: [table.actorPersonId],
      foreignColumns: [persons.id]
    }),
    unique("coaching_decisions_recommendation_uq").on(table.recommendationId),
    unique("coaching_decisions_person_dedupe_uq").on(table.personId, table.dedupeKey),
    check("coaching_decisions_actor_is_owner", sql`${table.actorPersonId} = ${table.personId}`)
  ]
);

export const intakeRequests = pgTable(
  "intake_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id")
      .notNull()
      .references(() => persons.id),
    source: sourceChannel("source").notNull(),
    sourceReferenceId: uuid("source_reference_id").notNull(),
    originalText: text("original_text").notNull(),
    locale: varchar("locale", { length: 35 }).notNull(),
    timezone: varchar("timezone", { length: 64 }).notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 256 }).notNull(),
    parsingStatus: intakeParsingStatus("parsing_status")
      .default("queued")
      .notNull(),
    failureCode: varchar("failure_code", { length: 128 }),
    receivedAt: timestamp("received_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    unique("intake_requests_id_person_uq").on(table.id, table.personId),
    foreignKey({
      name: "intake_requests_source_person_fk",
      columns: [table.sourceReferenceId, table.personId],
      foreignColumns: [sourceReferences.id, sourceReferences.personId]
    }),
    unique("intake_requests_person_source_dedupe_uq").on(
      table.personId,
      table.source,
      table.idempotencyKey
    ),
    check(
      "intake_requests_failure_state",
      sql`(${table.parsingStatus} = 'failed') = (${table.failureCode} IS NOT NULL)`
    )
  ]
);

export const intakeItems = pgTable(
  "intake_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    requestId: uuid("request_id").notNull(),
    personId: uuid("person_id").notNull(),
    position: smallint("position").notNull(),
    kind: intakeItemKind("kind").notNull(),
    status: intakeItemStatus("status").notNull(),
    confidence: numeric("confidence", { precision: 4, scale: 3 }),
    clarificationQuestion: varchar("clarification_question", { length: 2_000 }),
    clarificationAnswer: varchar("clarification_answer", { length: 2_000 }),
    clarificationIdempotencyKey: varchar("clarification_idempotency_key", {
      length: 256
    }),
    decisionIdempotencyKey: varchar("decision_idempotency_key", { length: 256 }),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    unique("intake_items_id_person_uq").on(table.id, table.personId),
    foreignKey({
      name: "intake_items_request_person_fk",
      columns: [table.requestId, table.personId],
      foreignColumns: [intakeRequests.id, intakeRequests.personId]
    }).onDelete("cascade"),
    unique("intake_items_request_position_uq").on(
      table.requestId,
      table.position
    ),
    index("intake_items_request_status_idx").on(
      table.requestId,
      table.status
    ),
    check("intake_items_position_nonnegative", sql`${table.position} >= 0`),
    check(
      "intake_items_confidence_range",
      sql`${table.confidence} IS NULL OR (${table.confidence} >= 0 AND ${table.confidence} <= 1)`
    ),
    check(
      "intake_items_clarification_shape",
      sql`(${table.status} = 'needs_clarification') = (${table.clarificationQuestion} IS NOT NULL)`
    )
  ]
);

export const intakeWeightDetails = pgTable(
  "intake_weight_details",
  {
    itemId: uuid("item_id").primaryKey(),
    personId: uuid("person_id").notNull(),
    measuredAt: timestamp("measured_at", {
      withTimezone: true,
      mode: "date"
    }).notNull(),
    timezone: varchar("timezone", { length: 64 }).notNull(),
    weightKg: numeric("weight_kg", { precision: 6, scale: 3 }).notNull(),
    dedupeKey: varchar("dedupe_key", { length: 256 }).notNull(),
    measurementId: uuid("measurement_id")
  },
  (table) => [
    foreignKey({
      name: "intake_weight_detail_item_person_fk",
      columns: [table.itemId, table.personId],
      foreignColumns: [intakeItems.id, intakeItems.personId]
    }).onDelete("cascade"),
    foreignKey({
      name: "intake_weight_detail_measurement_person_fk",
      columns: [table.measurementId, table.personId],
      foreignColumns: [weightMeasurements.id, weightMeasurements.personId]
    }),
    check(
      "intake_weight_details_weight_range",
      sql`${table.weightKg} >= 0.500 AND ${table.weightKg} <= 700.000`
    )
  ]
);

export const intakeJobs = pgTable(
  "intake_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id").notNull(),
    requestId: uuid("request_id").notNull(),
    itemId: uuid("item_id"),
    kind: intakeJobKind("kind").notNull(),
    jobKey: varchar("job_key", { length: 256 }).notNull(),
    status: intakeJobStatus("status").default("available").notNull(),
    availableAt: timestamp("available_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull(),
    leasedUntil: timestamp("leased_until", {
      withTimezone: true,
      mode: "date"
    }),
    leaseToken: uuid("lease_token"),
    attempts: smallint("attempts").default(0).notNull(),
    maxAttempts: smallint("max_attempts").default(5).notNull(),
    errorCode: varchar("error_code", { length: 128 }),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull(),
    completedAt: timestamp("completed_at", {
      withTimezone: true,
      mode: "date"
    })
  },
  (table) => [
    foreignKey({
      name: "intake_jobs_request_person_fk",
      columns: [table.requestId, table.personId],
      foreignColumns: [intakeRequests.id, intakeRequests.personId]
    }).onDelete("cascade"),
    foreignKey({
      name: "intake_jobs_item_person_fk",
      columns: [table.itemId, table.personId],
      foreignColumns: [intakeItems.id, intakeItems.personId]
    }).onDelete("cascade"),
    unique("intake_jobs_person_key_uq").on(table.personId, table.jobKey),
    index("intake_jobs_available_idx").on(
      table.status,
      table.availableAt,
      table.createdAt
    ),
    check(
      "intake_jobs_attempt_limits",
      sql`${table.attempts} >= 0 AND ${table.maxAttempts} > 0 AND ${table.attempts} <= ${table.maxAttempts}`
    ),
    check(
      "intake_jobs_lease_shape",
      sql`(${table.status} = 'leased') = (${table.leasedUntil} IS NOT NULL AND ${table.leaseToken} IS NOT NULL)`
    ),
    check(
      "intake_jobs_completion_shape",
      sql`(${table.status} = 'completed') = (${table.completedAt} IS NOT NULL)`
    ),
    check(
      "intake_jobs_item_shape",
      sql`(${table.kind} = 'parse_request' AND ${table.itemId} IS NULL) OR (${table.kind} <> 'parse_request' AND ${table.itemId} IS NOT NULL)`
    )
  ]
);

export const intakeTimelineEntries = pgTable(
  "intake_timeline_entries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    personId: uuid("person_id").notNull(),
    requestId: uuid("request_id").notNull(),
    itemId: uuid("item_id"),
    event: intakeTimelineEvent("event").notNull(),
    detailCode: varchar("detail_code", { length: 128 }),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date"
    })
      .defaultNow()
      .notNull()
  },
  (table) => [
    index("intake_timeline_request_created_idx").on(
      table.requestId,
      table.createdAt
    ),
    foreignKey({
      name: "intake_timeline_request_person_fk",
      columns: [table.requestId, table.personId],
      foreignColumns: [intakeRequests.id, intakeRequests.personId]
    }).onDelete("cascade"),
    foreignKey({
      name: "intake_timeline_item_person_fk",
      columns: [table.itemId, table.personId],
      foreignColumns: [intakeItems.id, intakeItems.personId]
    }).onDelete("cascade")
  ]
);

/** Persisted SourceReference row returned by Drizzle queries. */
export type SourceReferenceRow = typeof sourceReferences.$inferSelect;
/** Persisted DailyContextNote row returned by Drizzle queries. */
export type DailyContextNoteRow = typeof dailyContextNotes.$inferSelect;
/** Insertable DailyContextNote row accepted by Drizzle mutations. */
export type NewDailyContextNoteRow = typeof dailyContextNotes.$inferInsert;
/** Insertable SourceReference row accepted by Drizzle mutations. */
export type NewSourceReferenceRow = typeof sourceReferences.$inferInsert;
/** Persisted WeightMeasurement row returned by Drizzle queries. */
export type WeightMeasurementRow = typeof weightMeasurements.$inferSelect;
/** Insertable WeightMeasurement row accepted by Drizzle mutations. */
export type NewWeightMeasurementRow = typeof weightMeasurements.$inferInsert;
/** Persisted common import execution audit row. */
export type ImportBatchRow = typeof importBatches.$inferSelect;
/** Persisted typed Weight reconciliation finding. */
export type WeightImportRecordRow = typeof weightImportRecords.$inferSelect;
/** Persisted person-owned natural-language intake request. */
export type IntakeRequestRow = typeof intakeRequests.$inferSelect;
/** Persisted independently actionable intake item. */
export type IntakeItemRow = typeof intakeItems.$inferSelect;
/** Persisted typed proposed WeightMeasurement command. */
export type IntakeWeightDetailRow = typeof intakeWeightDetails.$inferSelect;
/** Persisted durable Intake work item. */
export type IntakeJobRow = typeof intakeJobs.$inferSelect;
export type ChatAssistantConversationBindingRow =
  typeof chatAssistantConversationBindings.$inferSelect;
/** Persisted BodyMeasurementSession root returned by Drizzle queries. */
export type BodyMeasurementSessionRow =
  typeof bodyMeasurementSessions.$inferSelect;
/** Insertable BodyMeasurementSession root accepted by Drizzle mutations. */
export type NewBodyMeasurementSessionRow =
  typeof bodyMeasurementSessions.$inferInsert;
/** Persisted typed value owned by a BodyMeasurementSession. */
export type BodyMeasurementValueRow =
  typeof bodyMeasurementValues.$inferSelect;
/** Persisted PhysicalGoal aggregate root. */
export type PhysicalGoalRow = typeof physicalGoals.$inferSelect;
/** Persisted immutable PhysicalGoal version. */
export type PhysicalGoalVersionRow =
  typeof physicalGoalVersions.$inferSelect;
/** Persisted typed criterion owned by a PhysicalGoal version. */
export type PhysicalGoalCriterionRow =
  typeof physicalGoalCriteria.$inferSelect;
/** Persisted immutable Recovery observation root. */
export type RecoveryObservationRow = typeof recoveryObservations.$inferSelect;
/** Persisted immutable Recovery assessment. */
export type RecoveryAssessmentRow = typeof recoveryAssessments.$inferSelect;
/** Persisted durable Recovery connection-erasure request and receipt. */
export type RecoveryErasureRequestRow = typeof recoveryErasureRequests.$inferSelect;
/** Persisted external provider connection and safe sync projection. */
export type IntegrationConnectionRow = typeof integrationConnections.$inferSelect;
/** Persisted typed external activity summary. */
export type IntegrationActivityFactRow = typeof integrationActivityFacts.$inferSelect;
/** Persisted append-only external activity program classification. */
export type ExternalActivityProgramClassificationRow =
  typeof externalActivityProgramClassifications.$inferSelect;
/** Persisted shared or private Nutrition Brand identity. */
export type NutritionBrandRow = typeof nutritionBrands.$inferSelect;
/** Persisted immutable Nutrition Brand version. */
export type NutritionBrandVersionRow =
  typeof nutritionBrandVersions.$inferSelect;
/** Persisted shared or private Nutrition Ingredient identity. */
export type NutritionIngredientRow =
  typeof nutritionIngredients.$inferSelect;
/** Persisted immutable Nutrition Ingredient version. */
export type NutritionIngredientVersionRow =
  typeof nutritionIngredientVersions.$inferSelect;
/** Persisted shared or private Nutrition Food identity. */
export type NutritionFoodRow = typeof nutritionFoods.$inferSelect;
/** Persisted immutable Nutrition Food version. */
export type NutritionFoodVersionRow =
  typeof nutritionFoodVersions.$inferSelect;
/** Persisted immutable Food composition row. */
export type NutritionFoodCompositionRow =
  typeof nutritionFoodVersionIngredients.$inferSelect;
/** Persisted Person-owned Food overlay. */
export type NutritionFoodOverlayRow =
  typeof nutritionFoodOverlays.$inferSelect;
/** Persisted Person-owned Meal fact. */
export type MealRow = typeof meals.$inferSelect;
/** Persisted immutable Meal snapshot item. */
export type MealItemRow = typeof mealItems.$inferSelect;
/** Persisted shared or Person-private Exercise identity. */
export type TrainingExerciseRow = typeof trainingExercises.$inferSelect;
/** Persisted immutable Exercise revision. */
export type TrainingExerciseVersionRow =
  typeof trainingExerciseVersions.$inferSelect;
/** Persisted Person-owned Exercise overlay. */
export type TrainingExerciseOverlayRow =
  typeof trainingExerciseOverlays.$inferSelect;
/** Persisted Person-owned TrainingProgram root. */
export type TrainingProgramRow = typeof trainingPrograms.$inferSelect;
/** Persisted immutable TrainingProgram version. */
export type TrainingProgramVersionRow =
  typeof trainingProgramVersions.$inferSelect;
/** Persisted ordered workout in one program version. */
export type TrainingProgramWorkoutRow =
  typeof trainingProgramWorkouts.$inferSelect;
/** Persisted exercise prescription in one program workout. */
export type TrainingProgramPrescriptionRow =
  typeof trainingProgramPrescriptions.$inferSelect;
/** Persisted immutable WorkoutSession fact. */
export type WorkoutSessionRow = typeof workoutSessions.$inferSelect;
/** Persisted immutable performed exercise snapshot. */
export type PerformedExerciseRow = typeof performedExercises.$inferSelect;
/** Persisted immutable individual performed set. */
export type PerformedSetRow = typeof performedSets.$inferSelect;

/** Immutable, integration-owned typed connected_daily_fitness facts. */
export const connectedDailyFitnessSummaries = pgTable("connected_daily_fitness",{

 id: uuid("id").defaultRandom().primaryKey(),
 personId: uuid("person_id").notNull(),
 connectionId: uuid("connection_id").notNull(),
 consentId: uuid("consent_id").notNull(),
 provider: varchar("provider",{length:64}).notNull(),sourceIdentity: varchar("source_identity",{length:256}).notNull(),
 localDate: date("local_date",{mode:"string"}).notNull(),timezone:varchar("timezone",{length:64}).notNull(),
 normalizedChecksum:varchar("normalized_checksum",{length:64}).notNull(),
 version:integer("version").notNull(),supersedesId:uuid("supersedes_id"),withdrawn:boolean("withdrawn").default(false).notNull(),
 createdAt:timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
 restingExpenditureKcal:numeric("resting_expenditure_kcal",{precision:14,scale:3}),
 activeExpenditureKcal:numeric("active_expenditure_kcal",{precision:14,scale:3}),
 totalExpenditureKcal:numeric("total_expenditure_kcal",{precision:14,scale:3}),
 energyObservedThrough:timestamp("energy_observed_through",{withTimezone:true,mode:"date"}),
 energyUpdatedAt:timestamp("energy_updated_at",{withTimezone:true,mode:"date"}),
 energyObservedThroughLocal:varchar("energy_observed_through_local",{length:23}),
 movementDistanceMeters:numeric("movement_distance_meters",{precision:14,scale:3}),
 floorsUp:numeric("floors_up",{precision:14,scale:3}),
 floorsDown:numeric("floors_down",{precision:14,scale:3}),
 moderateMinutes:numeric("moderate_minutes",{precision:14,scale:3}),
 vigorousMinutes:numeric("vigorous_minutes",{precision:14,scale:3}),
 fitnessAgeYears:numeric("fitness_age_years",{precision:14,scale:3}),
 achievableFitnessAgeYears:numeric("achievable_fitness_age_years",{precision:14,scale:3}),
 vo2Max:numeric("vo2_max",{precision:14,scale:3}),
 vo2MaxCycling:numeric("vo2_max_cycling",{precision:14,scale:3}),
 vo2MaxRowing:numeric("vo2_max_rowing",{precision:14,scale:3}),
 fitnessAgeAsOf:date("fitness_age_as_of",{mode:"string"}),fitnessAgeComputedAt:timestamp("fitness_age_computed_at",{withTimezone:true,mode:"date"}),
},(t)=>[
 unique("connected_daily_fitness_id_person_uq").on(t.id,t.personId),
 foreignKey({name:"connected_daily_fitness_person_fk",columns:[t.personId],foreignColumns:[persons.id]}).onDelete("cascade"),
 foreignKey({name:"connected_daily_fitness_connection_fk",columns:[t.connectionId,t.personId],foreignColumns:[integrationConnections.id,integrationConnections.personId]}).onDelete("cascade"),
 foreignKey({name:"connected_daily_fitness_consent_fk",columns:[t.consentId,t.personId],foreignColumns:[recoveryConsents.id,recoveryConsents.personId]}).onDelete("cascade"),

 uniqueIndex("connected_daily_fitness_successor_uq").on(t.supersedesId).where(sql`${t.supersedesId} IS NOT NULL`),
 index("connected_daily_fitness_person_date_idx").on(t.personId,t.localDate),
 foreignKey({name:"connected_daily_fitness_supersedes_fk",columns:[t.supersedesId,t.personId],foreignColumns:[t.id,t.personId]}),
 check("connected_daily_fitness_version_positive",sql`${t.version} > 0`),
 check("connected_daily_fitness_values_nonnegative",sql`(${t.restingExpenditureKcal} IS NULL OR (${t.restingExpenditureKcal} >= 0 AND ${t.restingExpenditureKcal} <= 1000000)) AND (${t.activeExpenditureKcal} IS NULL OR (${t.activeExpenditureKcal} >= 0 AND ${t.activeExpenditureKcal} <= 1000000)) AND (${t.totalExpenditureKcal} IS NULL OR (${t.totalExpenditureKcal} >= 0 AND ${t.totalExpenditureKcal} <= 1000000)) AND (${t.movementDistanceMeters} IS NULL OR (${t.movementDistanceMeters} >= 0 AND ${t.movementDistanceMeters} <= 1000000)) AND (${t.floorsUp} IS NULL OR (${t.floorsUp} >= 0 AND ${t.floorsUp} <= 1000000)) AND (${t.floorsDown} IS NULL OR (${t.floorsDown} >= 0 AND ${t.floorsDown} <= 1000000)) AND (${t.moderateMinutes} IS NULL OR (${t.moderateMinutes} >= 0 AND ${t.moderateMinutes} <= 1440)) AND (${t.vigorousMinutes} IS NULL OR (${t.vigorousMinutes} >= 0 AND ${t.vigorousMinutes} <= 1440)) AND (${t.fitnessAgeYears} IS NULL OR (${t.fitnessAgeYears} >= 0 AND ${t.fitnessAgeYears} <= 150)) AND (${t.achievableFitnessAgeYears} IS NULL OR (${t.achievableFitnessAgeYears} >= 0 AND ${t.achievableFitnessAgeYears} <= 150)) AND (${t.vo2Max} IS NULL OR (${t.vo2Max} >= 0 AND ${t.vo2Max} <= 150)) AND (${t.vo2MaxCycling} IS NULL OR (${t.vo2MaxCycling} >= 0 AND ${t.vo2MaxCycling} <= 150)) AND (${t.vo2MaxRowing} IS NULL OR (${t.vo2MaxRowing} >= 0 AND ${t.vo2MaxRowing} <= 150))`)
]);

/** Immutable, integration-owned typed connected_nutrition_days facts. */
export const connectedNutritionDays = pgTable("connected_nutrition_days",{

 id: uuid("id").defaultRandom().primaryKey(),
 personId: uuid("person_id").notNull(),
 connectionId: uuid("connection_id").notNull(),
 consentId: uuid("consent_id").notNull(),
 provider: varchar("provider",{length:64}).notNull(),sourceIdentity: varchar("source_identity",{length:256}).notNull(),
 localDate: date("local_date",{mode:"string"}).notNull(),timezone:varchar("timezone",{length:64}).notNull(),
 normalizedChecksum:varchar("normalized_checksum",{length:64}).notNull(),
 version:integer("version").notNull(),supersedesId:uuid("supersedes_id"),withdrawn:boolean("withdrawn").default(false).notNull(),
 createdAt:timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
 consumedCaloriesKcal:numeric("consumed_calories_kcal",{precision:14,scale:3}),
 proteinGrams:numeric("protein_grams",{precision:14,scale:3}),
 fatGrams:numeric("fat_grams",{precision:14,scale:3}),
 carbohydrateGrams:numeric("carbohydrate_grams",{precision:14,scale:3}),
 consumedFluidMl:numeric("consumed_fluid_ml",{precision:14,scale:3}),
},(t)=>[
 unique("connected_nutrition_days_id_person_uq").on(t.id,t.personId),
 foreignKey({name:"connected_nutrition_days_person_fk",columns:[t.personId],foreignColumns:[persons.id]}).onDelete("cascade"),
 foreignKey({name:"connected_nutrition_days_connection_fk",columns:[t.connectionId,t.personId],foreignColumns:[integrationConnections.id,integrationConnections.personId]}).onDelete("cascade"),
 foreignKey({name:"connected_nutrition_days_consent_fk",columns:[t.consentId,t.personId],foreignColumns:[recoveryConsents.id,recoveryConsents.personId]}).onDelete("cascade"),

 uniqueIndex("connected_nutrition_days_successor_uq").on(t.supersedesId).where(sql`${t.supersedesId} IS NOT NULL`),
 index("connected_nutrition_days_person_date_idx").on(t.personId,t.localDate),
 foreignKey({name:"connected_nutrition_days_supersedes_fk",columns:[t.supersedesId,t.personId],foreignColumns:[t.id,t.personId]}),
 check("connected_nutrition_days_version_positive",sql`${t.version} > 0`),
 check("connected_nutrition_days_values_nonnegative",sql`(${t.consumedCaloriesKcal} IS NULL OR (${t.consumedCaloriesKcal} >= 0 AND ${t.consumedCaloriesKcal} <= 1000000)) AND (${t.proteinGrams} IS NULL OR (${t.proteinGrams} >= 0 AND ${t.proteinGrams} <= 1000000)) AND (${t.fatGrams} IS NULL OR (${t.fatGrams} >= 0 AND ${t.fatGrams} <= 1000000)) AND (${t.carbohydrateGrams} IS NULL OR (${t.carbohydrateGrams} >= 0 AND ${t.carbohydrateGrams} <= 1000000)) AND (${t.consumedFluidMl} IS NULL OR (${t.consumedFluidMl} >= 0 AND ${t.consumedFluidMl} <= 1000000))`)
]);

/** Immutable, integration-owned typed body_composition_observations facts. */
export const bodyCompositionObservations = pgTable("body_composition_observations",{

 id: uuid("id").defaultRandom().primaryKey(),
 personId: uuid("person_id").notNull(),
 connectionId: uuid("connection_id").notNull(),
 consentId: uuid("consent_id").notNull(),
 provider: varchar("provider",{length:64}).notNull(),sourceIdentity: varchar("source_identity",{length:256}).notNull(),
 localDate: date("local_date",{mode:"string"}).notNull(),timezone:varchar("timezone",{length:64}).notNull(),
 normalizedChecksum:varchar("normalized_checksum",{length:64}).notNull(),
 version:integer("version").notNull(),supersedesId:uuid("supersedes_id"),withdrawn:boolean("withdrawn").default(false).notNull(),
 createdAt:timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
 bodyFatPercent:numeric("body_fat_percent",{precision:14,scale:3}),
 bodyWaterPercent:numeric("body_water_percent",{precision:14,scale:3}),
 muscleMassKg:numeric("muscle_mass_kg",{precision:14,scale:3}),
 boneMassKg:numeric("bone_mass_kg",{precision:14,scale:3}),
 bmi:numeric("bmi",{precision:14,scale:3}),
 measuredAt:timestamp("measured_at",{withTimezone:true,mode:"date"}),weightMeasurementId:uuid("weight_measurement_id"),
},(t)=>[
 unique("body_composition_observations_id_person_uq").on(t.id,t.personId),
 foreignKey({name:"body_composition_weight_fk",columns:[t.weightMeasurementId,t.personId],foreignColumns:[weightMeasurements.id,weightMeasurements.personId]}),
 foreignKey({name:"body_composition_observations_person_fk",columns:[t.personId],foreignColumns:[persons.id]}).onDelete("cascade"),
 foreignKey({name:"body_composition_observations_connection_fk",columns:[t.connectionId,t.personId],foreignColumns:[integrationConnections.id,integrationConnections.personId]}).onDelete("cascade"),
 foreignKey({name:"body_composition_observations_consent_fk",columns:[t.consentId,t.personId],foreignColumns:[recoveryConsents.id,recoveryConsents.personId]}).onDelete("cascade"),

 uniqueIndex("body_composition_observations_successor_uq").on(t.supersedesId).where(sql`${t.supersedesId} IS NOT NULL`),
 index("body_composition_observations_person_date_idx").on(t.personId,t.localDate),
 foreignKey({name:"body_composition_observations_supersedes_fk",columns:[t.supersedesId,t.personId],foreignColumns:[t.id,t.personId]}),
 check("body_composition_observations_version_positive",sql`${t.version} > 0`),
 check("body_composition_observations_values_nonnegative",sql`(${t.bodyFatPercent} IS NULL OR (${t.bodyFatPercent} >= 0 AND ${t.bodyFatPercent} <= 100)) AND (${t.bodyWaterPercent} IS NULL OR (${t.bodyWaterPercent} >= 0 AND ${t.bodyWaterPercent} <= 100)) AND (${t.muscleMassKg} IS NULL OR (${t.muscleMassKg} >= 0 AND ${t.muscleMassKg} <= 700)) AND (${t.boneMassKg} IS NULL OR (${t.boneMassKg} >= 0 AND ${t.boneMassKg} <= 700)) AND (${t.bmi} IS NULL OR (${t.bmi} >= 0 AND ${t.bmi} <= 200))`)
]);

/** One opaque browser handle bound to a verified Identity login and Person. */
export const browserLogins = pgTable("browser_logins", {
  digest: text("digest").primaryKey(),
  csrfDigest: text("csrf_digest").notNull(),
  issuer: text("issuer").notNull(),
  client: text("client").notNull(),
  subject: text("subject").notNull(),
  sid: text("sid").notNull(),
  personId: uuid("person_id").notNull().references(() => persons.id),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  closing: boolean("closing").default(false).notNull()
}, table => [index("browser_logins_sid_idx").on(table.sid), index("browser_logins_expiry_idx").on(table.expiresAt)]);

/** Latest committed journal change per Person, coalescing intermediate notifications. */
export const journalRevisions = pgTable("journal_revisions", {
  personId: uuid("person_id").primaryKey(),
  revision: uuid("revision").notNull()
});

/** Replay receipts for verified Identity logout events. */
export const browserLogoutReceipts = pgTable("browser_logout_receipts", {
  eventId: uuid("event_id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
});
