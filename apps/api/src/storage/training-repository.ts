import { connectedImportAllowed } from "./connected-provider-repository.js";
import { integrationParentRecordAllowed, integrationRecordAllowed, readIntegrationImportPolicy } from "./integration-cutover-policy.js";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lte,
  ne,
  notExists,
  or,
  sql
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { createHash } from "node:crypto";

import type {
  CompleteTrainingProgram,
  ListTrainingProgramsQuery,
  TrainingProgramList,
  ActivityDetailsPayload,
  ActivityDetailsIssue,
  AcceptProgressionCandidate,
  AppliedWorkingWeight,
  ApplyConfirmedWorkingWeight,
  ActivityRecordingMode,
  ActivateTrainingProgramVersion,
  ClassifyExternalActivity,
  ClassifyExternalActivityResult,
  ConfirmWorkoutActivityLink,
  ConfirmWorkoutActivityLinkResult,
  CorrectWorkoutSession,
  CorrectWorkoutSessionV2,
  CreateExercise,
  CreateExerciseVersion,
  CreateTrainingProgram,
  CreateTrainingProgramVersion,
  CreateWorkoutSession,
  CreateWorkoutSessionV2,
  Exercise,
  ExerciseOverlay,
  ExternalActivityProgramClassification,
  PersonalRecordList,
  ProgressionCandidateList,
  MaterializeTrainingProgramCadence,
  MaterializeTrainingProgramCadenceResult,
  NextTrainingStep,
  SaveConfirmedTrainingProgram,
  SaveConfirmedTrainingProgramResult,
  SetActivityRecordingMode,
  SetActivityRecordingModeResult,
  SetTrustedExternalActivityTitle,
  SetTrustedExternalActivityTitleResult,
  TrustedExternalActivityTitle,
  TrainingProgramCadence,
  TrainingProgram,
  TrainingProgramVersion,
  UpsertExerciseOverlay,
  WorkoutSession,
  WorkoutSessionHistory,
  WorkoutSessionList
} from "@shape-of-you/contracts";

import type { DatabaseContext } from "../database/context.js";
import {
  readTrainingBaselineDays,
  type TrainingBaselineDay
} from "../training/personal-baseline-history.js";
import type { DataCoverageEvidence } from "../domain/data-coverage.js";
import {
  performedExercises,
  performedSets,
  externalActivityProgramClassifications,
  integrationActivityFacts,
  integrationInbox,
  externalActivityDetails,
  integrationConnections,
  persons,
  sourceReferences,
  trainingExerciseCatalogSourceRecords,
  trainingExerciseCatalogSources,
  trainingExerciseOverlays,
  trainingExercises,
  trainingExerciseVersions,
  trainingProgramPrescriptions,
  trainingProgramCadences,
  trainingProgramCadenceWorkouts,
  trainingPrograms,
  trainingProgramVersions,
  trainingProgramWeightChanges,
  trainingProgramWorkouts,
  trainingProgramWorkoutActivityTitles,
  trainingActivityRecordingModes,
  trainingWorkoutSessionActivityLinks,
  workoutSessions,
  type SourceReferenceRow,
  type TrainingExerciseOverlayRow,
  type TrainingExerciseRow,
  type TrainingExerciseVersionRow,
  type TrainingProgramRow,
  type TrainingProgramVersionRow,
  type WorkoutSessionRow
} from "../database/schema.js";
import {
  canAccessTrainingExercise,
  type ResolvedTrainingProgramSnapshot,
  trainingProgramSnapshotMatches,
  evaluateNextTrainingStep,
  trainingPolicyWindowStart,
  validateTrainingProgramVersion,
  WORKOUT_FIRST_REPORT_SOURCE
} from "../domain/training.js";
import { evaluateTrainingProgression } from "../domain/training-progression.js";
import { deriveLocalDate } from "../domain/weight-measurement.js";
import { shiftLocalDate } from "../progress-overview/progress-data-coverage.policy.js";
import {
  findAutomaticActivityLinks,
  type ActivityLinkExternalCandidate,
  type ActivityLinkSessionCandidate
} from "../domain/automatic-activity-link.js";
import {
  ConflictError,
  DomainValidationError,
  NotFoundError
} from "../domain/errors.js";
import { toSourceReference } from "../domain/source-reference.js";
import {
  discardUnusedSourceReference,
  ensureSourceReference,
  isPersonContextEvidence,
  lockPersonEvidenceMutation,
  type DatabaseTransaction
} from "./source-reference-repository.js";
import { readEvidenceRevision } from "./daily-assessment-repository.js";

/** Result of an idempotent workout create or correction command. */
export interface CreateWorkoutSessionResult {
  /** Whether the command inserted a new immutable fact. */
  readonly created: boolean;
  /** Inserted or previously existing session. */
  readonly session: WorkoutSession;
}

/** Strength classifications from immutable catalog and program versions. */
export interface WorkoutStrengthEvidence {
  readonly workoutPositions: ReadonlySet<string>;
  readonly exerciseVersionIds: ReadonlySet<string>;
  readonly nonStrengthExerciseVersionIds: ReadonlySet<string>;
}

/** Source-neutral external exercise record accepted by the staging boundary. */
export interface StageExerciseSourceRecord {
  readonly sourceKey: string;
  readonly sourceName: string;
  readonly licenseName: string | null;
  readonly termsUrl: string | null;
  readonly externalRecordId: string;
  readonly fetchedAt: string;
  readonly checksum: string;
  readonly parserVersion: string;
  readonly rawSnapshot?: unknown;
}

/** Persisted identity returned by idempotent exercise-source staging. */
export interface StagedExerciseSourceRecord {
  readonly id: string;
  readonly created: boolean;
}

/** Provider-neutral typed activity command accepted by the Training boundary. */
export interface ImportExternalActivity {
  readonly connectionId: string;
  readonly personId: string;
  /** Consent generation captured with the provider request; stale generations must not write. */
  readonly consentId: string;
  readonly providerIdentity: string;
  readonly normalizedChecksum: string;
  readonly occurredAt: string;
  readonly localDate: string;
  readonly timezone: string;
  readonly name: string;
  readonly durationSeconds: number;
  readonly distanceMeters: number | null;
  readonly trainingLoad: number | null;
  readonly trainingLoadBasis: "relative_training_stress" | null;
  readonly trainingLoadBasisVersion: string | null;
  readonly averageHeartRate: number | null;
  readonly maximumHeartRate: number | null;
  readonly deviceName: string | null;
  readonly sourceProvider: string;
  readonly garminAttributed: boolean;
  readonly trainingStressScore?: number | null;
  readonly providerExerciseLoad?: number | null;
  readonly aerobicTrainingEffect?: number | null;
  readonly anaerobicTrainingEffect?: number | null;
  readonly caloriesKcal?: number | null;
  readonly averagePowerWatts?: number | null;
  readonly normalizedPowerWatts?: number | null;
  readonly maximumPowerWatts?: number | null;
  readonly intensityFactor?: number | null;
  readonly bodyBatteryDelta?: number | null;
  readonly providerExerciseLoadBasis?: "garmin_activity_training_load_v1" | null;
}

/** Current immutable external activity projection owned by Training. */
export interface ExternalActivityFact extends Omit<ImportExternalActivity, "consentId"> {
  readonly id: string;
  readonly supersedesId: string | null;
  readonly classification: ExternalActivityProgramClassification | null;
  /** True when any fact in this correction lineage is covered by a current real session. */
  readonly sessionCovered: boolean;
  /** Sports in the current consent-scoped FIT details, when requested. */
  readonly fitSports?: readonly string[];
}

interface ActivityLinkSessionRow {
  readonly id: string;
  readonly local_date: string;
  readonly occurred_at: Date | string | null;
  readonly workout_name: string;
  readonly program_version_id: string | null;
  readonly program_workout_position: number | null;
  readonly program_workout_name: string | null;
  readonly trusted_external_title: string | null;
  readonly has_strength_sets: boolean;
  readonly has_strength_program: boolean;
  readonly source_channel: string;
  readonly external_system: string | null;
  readonly external_record_id: string | null;
  readonly linked_activity_id: string | null;
  readonly match_basis: string | null;
  readonly match_policy_version: string | null;
}

interface ActivityLinkExternalRow {
  readonly id: string;
  readonly local_date: string;
  readonly occurred_at: Date | string;
  readonly name: string;
  readonly duration_seconds: number;
  readonly distance_meters: string | null;
  readonly garmin_attributed: boolean;
  readonly source_provider: string;
  readonly provider_identity: string;
}

/** Immutable program metadata used when explaining possible activity links. */
export interface ActivityLinkProgramContext {
  readonly hasStrengthProgram?: boolean;
  readonly sessionId: string;
  readonly programWorkoutName: string | null;
  readonly trustedExternalTitle: string | null;
}

/** Persistence contract for Training catalog, plans, facts, and projections. */
export interface ImportActivityDetails {
  readonly personId: string;
  readonly connectionId: string;
  readonly consentId: string;
  readonly providerIdentity: string;
  readonly fileChecksum: string;
  readonly normalizationVersion: string;
  readonly payload: ActivityDetailsPayload | null;
}

/** Local immutable detail version returned only after activity and consent authorization. */
export interface StoredActivityDetails {
  readonly sourceProvider?: string;
  readonly id: string;
  readonly sourceActivityVersion: string;
  readonly normalizationVersion: string;
  readonly payload: ActivityDetailsPayload | null;
  readonly fileChecksum: string;
  readonly importedAt: Date;
}

/** Authorized composition of retained measurements and the latest current-consent receipt outcome. */
export interface ActivityDetailsRead {
  readonly details: StoredActivityDetails | null;
  readonly latestImportIssue: ActivityDetailsIssue | null;
}

/** Persistence contract for Training catalog, plans, facts, and projections. */
export interface TrainingStore {
  /** Imports one bounded immutable FIT version under the current enabled consent; null records successful absence. */
  importExternalActivityDetails(input: ImportActivityDetails): Promise<boolean>;
  /** Reads latest authorized details for a current activity; missing or inaccessible activity throws NotFoundError. */
  readExternalActivityDetails(personId: string, activityId: string): Promise<ActivityDetailsRead>;
  importExternalActivity(input: ImportExternalActivity): Promise<"created" | "corrected" | "unchanged" | "stopped">;
  /** Rechecks recent current session/activity pairs after an otherwise unchanged sync. */
  reconcileRecentActivityLinks(personId: string, from: string, to: string): Promise<void>;
  /** Reads user-confirmed external titles for one exact program version. */
  listTrustedExternalActivityTitles(personId: string, programId: string, versionId: string): Promise<readonly TrustedExternalActivityTitle[]>;
  /** Applies an explicit title-authority change and rechecks affected current sessions. */
  setTrustedExternalActivityTitle(personId: string, input: SetTrustedExternalActivityTitle): Promise<SetTrustedExternalActivityTitleResult>;
  /** Reads the current Person-wide generic Garmin strength recording mode. */
  readActivityRecordingMode(personId: string): Promise<ActivityRecordingMode>;
  /** Applies explicit recording-mode authority under an optimistic lock and rechecks recent links. */
  setActivityRecordingMode(personId: string, input: SetActivityRecordingMode): Promise<SetActivityRecordingModeResult>;
  /** Persists an explicit Person-confirmed association between two current unoccupied facts. */
  confirmWorkoutActivityLink(personId: string, input: ConfirmWorkoutActivityLink): Promise<ConfirmWorkoutActivityLinkResult>;
  /** Lists newest current external-activity revisions for one Person with a SQL-applied bound. */
  listExternalActivities(personId: string, limit: number): Promise<readonly ExternalActivityFact[]>;
  /** Lists every current external-activity revision for one Person-local date. */
  listExternalActivitiesForLocalDate(personId: string, localDate: string): Promise<readonly ExternalActivityFact[]>;
  /** Lists current external-activity revisions within one bounded Person-local date range. */
  listExternalActivitiesForLocalDateRange(personId: string, from: string, to: string, includeFitSports?: boolean): Promise<readonly ExternalActivityFact[]>;
  /** Reports whether connected activity history is complete enough for a comparison ending on the requested day. */
  hasCompleteConnectedActivityHistory(personId: string, localDate: string, timezone: string): Promise<boolean>;
  /** Reads immutable workout names and title authority for current sessions on one date. */
  listActivityLinkProgramContextForLocalDate(
    personId: string, localDate: string
  ): Promise<readonly ActivityLinkProgramContext[]>;
  /** Appends or reuses explicit user classification for one exact activity lineage. */
  classifyExternalActivity(
    personId: string,
    input: ClassifyExternalActivity
  ): Promise<ClassifyExternalActivityResult>;
  /** Recomputes the exact date-scoped next-step policy from one database snapshot. */
  readNextTrainingStep(personId: string, localDate: string): Promise<NextTrainingStep>;
  /** Reads bounded owner-consolidated Training days for personal assessment. */
  listPersonalBaselineDays(personId: string, from: string, to: string, includeGarminExerciseLoad?: boolean): Promise<readonly TrainingBaselineDay[]>;
  createExercise(personId: string, input: CreateExercise): Promise<Exercise>;
  appendExerciseVersion(
    personId: string,
    id: string,
    input: CreateExerciseVersion
  ): Promise<Exercise>;
  findExercise(personId: string, id: string): Promise<Exercise | null>;
  upsertExerciseOverlay(
    personId: string,
    id: string,
    input: UpsertExerciseOverlay
  ): Promise<ExerciseOverlay>;
  stageExerciseSourceRecord(
    input: StageExerciseSourceRecord
  ): Promise<StagedExerciseSourceRecord>;
  createProgram(
    personId: string,
    input: CreateTrainingProgram
  ): Promise<TrainingProgram>;
  appendProgramVersion(
    personId: string,
    id: string,
    input: CreateTrainingProgramVersion
  ): Promise<TrainingProgram>;
  activateProgramVersion(
    personId: string,
    id: string,
    versionId: string,
    input: ActivateTrainingProgramVersion
  ): Promise<TrainingProgram>;
  saveConfirmedProgram(
    personId: string,
    input: SaveConfirmedTrainingProgram
  ): Promise<SaveConfirmedTrainingProgramResult>;
  materializeProgramCadence(
    personId: string,
    input: MaterializeTrainingProgramCadence
  ): Promise<MaterializeTrainingProgramCadenceResult>;
  completeProgram(personId: string, input: CompleteTrainingProgram): Promise<TrainingProgram>;
  listPrograms(personId: string, query: ListTrainingProgramsQuery): Promise<TrainingProgramList>;
  findProgramVersion(personId: string, programId: string, versionId: string): Promise<TrainingProgramVersion | null>;
  findProgram(personId: string, id: string): Promise<TrainingProgram | null>;
  findActiveProgram(personId: string): Promise<TrainingProgram | null>;
  createWorkoutSession(
    personId: string,
    input: CreateWorkoutSession | CreateWorkoutSessionV2
  ): Promise<CreateWorkoutSessionResult>;
  correctWorkoutSession(
    personId: string,
    id: string,
    input: CorrectWorkoutSession | CorrectWorkoutSessionV2
  ): Promise<CreateWorkoutSessionResult>;
  findWorkoutSession(
    personId: string,
    id: string
  ): Promise<WorkoutSession | null>;
  listWorkoutSessions(
    personId: string,
    limit: number,
    localDate?: string
  ): Promise<WorkoutSessionList>;
  /** Reads the two latest current detailed sessions for one exact workout through a local date. */
  listProgressionSessions(personId: string, programVersionId: string, workoutPosition: number, throughLocalDate: string): Promise<readonly WorkoutSession[]>;
  /** Reads every current workout session for one exact Person-local date. */
  listWorkoutSessionsForLocalDate(personId: string, localDate: string): Promise<readonly WorkoutSession[]>;
  listWorkoutSessionsForLocalDateRange(personId: string, from: string, to: string): Promise<readonly WorkoutSession[]>;
  /** Resolves strength categories from exact immutable program and exercise versions. */
  readStrengthEvidence(
    personId: string, programVersionIds: readonly string[], exerciseVersionIds: readonly string[]
  ): Promise<WorkoutStrengthEvidence>;
  /** Reads current WorkoutSession and external-activity coverage as one date union. */
  getDataCoverage(personId: string, from: string, to: string, asOf: string): Promise<DataCoverageEvidence>;
  workoutSessionHistory(
    personId: string,
    id: string
  ): Promise<WorkoutSessionHistory | null>;
  personalRecords(personId: string): Promise<PersonalRecordList>;
  progressionCandidates(personId: string): Promise<ProgressionCandidateList>;
  acceptProgressionCandidate(
    personId: string,
    programId: string,
    input: AcceptProgressionCandidate
  ): Promise<TrainingProgram>;
  /** Revalidates and atomically activates one explicitly confirmed weight change. */
  applyConfirmedWorkingWeight(
    personId: string,
    input: ApplyConfirmedWorkingWeight
  ): Promise<AppliedWorkingWeight>;
  /** Finds a completed retry by exact request identity without creating a version. */
  findAppliedWorkingWeight(
    personId: string,
    input: ApplyConfirmedWorkingWeight
  ): Promise<AppliedWorkingWeight | null>;
}

type ProgramVersionInput =
  | CreateTrainingProgram
  | CreateTrainingProgramVersion
  | ResolvedTrainingProgramSnapshot;

type ConfirmedPrescription =
  SaveConfirmedTrainingProgram["workouts"][number]["prescriptions"][number];
type ConfirmedExerciseDescriptor = Extract<
  ConfirmedPrescription,
  { readonly exercise: unknown }
>["exercise"];
type ResolvedExercise = {
  readonly exercise: TrainingExerciseRow;
  readonly version: TrainingExerciseVersionRow;
};

function normalizeExerciseText(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}

function descriptorKey(descriptor: ConfirmedExerciseDescriptor): string {
  return JSON.stringify([
    normalizeExerciseText(descriptor.name),
    ...[
      descriptor.category,
      descriptor.movementPattern,
      descriptor.equipment,
      descriptor.instructions,
      descriptor.note
    ].map((value) => value === null ? null : normalizeExerciseText(value))
  ]);
}

function trainingProgramCadenceMatches(
  left: TrainingProgramCadence | null,
  right: TrainingProgramCadence
): boolean {
  if (
    left === null ||
    left.kind !== right.kind ||
    left.strengthSessionsPerWeek !== right.strengthSessionsPerWeek ||
    left.workoutSequence.length !== right.workoutSequence.length ||
    left.workoutSequence.some((position, index) =>
      position !== right.workoutSequence[index]
    )
  ) {
    return false;
  }
  if (left.lightCardio === null || right.lightCardio === null) {
    return left.lightCardio === right.lightCardio;
  }
  return (
    left.lightCardio.sessionsPerWeek === right.lightCardio.sessionsPerWeek &&
    left.lightCardio.durationSeconds === right.lightCardio.durationSeconds &&
    left.lightCardio.targetAverageHeartRateMin ===
      right.lightCardio.targetAverageHeartRateMin &&
    left.lightCardio.targetAverageHeartRateMax ===
      right.lightCardio.targetAverageHeartRateMax &&
    left.lightCardio.warmupSeconds === right.lightCardio.warmupSeconds &&
    left.lightCardio.workSeconds === right.lightCardio.workSeconds &&
    left.lightCardio.cooldownSeconds === right.lightCardio.cooldownSeconds
  );
}

function descriptorMatches(
  descriptor: ConfirmedExerciseDescriptor,
  version: TrainingExerciseVersionRow,
  alias: string | null
): boolean {
  const requestedName = normalizeExerciseText(descriptor.name);
  if (
    normalizeExerciseText(version.name) !== requestedName &&
    (alias === null || normalizeExerciseText(alias) !== requestedName)
  ) {
    return false;
  }
  return ([
    [descriptor.category, version.category],
    [descriptor.movementPattern, version.movementPattern],
    [descriptor.equipment, version.equipment],
    [descriptor.instructions, version.instructions],
    [descriptor.note, version.note]
  ] as const).every(
    ([requested, actual]) =>
      requested === null ||
      (actual !== null &&
        normalizeExerciseText(requested) === normalizeExerciseText(actual))
  );
}

const replacementSession = alias(workoutSessions, "replacement_session");

function catalogOwner(
  personId: string,
  visibility: "shared" | "private"
): string | null {
  return visibility === "private" ? personId : null;
}

function numberOrNull(value: string | null): number | null {
  return value === null ? null : Number(value);
}

type ActivityLineageClassificationRow = {
  readonly root_id: string;
  readonly classification_id: string | null;
  readonly program_id: string | null;
  readonly program_version_id: string | null;
  readonly kind: "program_workout" | "not_program_workout" | null;
  readonly workout_position: number | null;
  readonly classification_created_at: Date | string | null;
  readonly session_covered: boolean;
  readonly fit_sports?: string[];
};

function serializeActivityClassification(
  row: ActivityLineageClassificationRow
): ExternalActivityProgramClassification | null {
  if (
    row.classification_id === null ||
    row.program_id === null ||
    row.program_version_id === null ||
    row.kind === null ||
    row.classification_created_at === null
  ) {
    return null;
  }
  return {
    id: row.classification_id,
    programId: row.program_id,
    programVersionId: row.program_version_id,
    classification: row.kind === "program_workout"
      ? { kind: row.kind, workoutPosition: row.workout_position! }
      : { kind: row.kind },
    createdAt: row.classification_created_at instanceof Date
      ? row.classification_created_at.toISOString()
      : new Date(row.classification_created_at).toISOString()
  };
}

async function readActivityLineageClassification(
  executor: Pick<DatabaseContext["db"], "execute"> | DatabaseTransaction,
  personId: string,
  activityId: string,
  detailsConnectionId?: string
): Promise<ActivityLineageClassificationRow | null> {
  const sports = detailsConnectionId === undefined ? sql`` : sql`, array(
    select distinct session.sport #>> '{}' as sport
      from external_activity_details detail
      join integration_connections integration on integration.id = detail.connection_id
        and integration.person_id = detail.person_id and integration.consent_id = detail.consent_id
      join recovery_consents consent on consent.id = detail.consent_id and consent.person_id = detail.person_id
      join recovery_connections recovery on recovery.id = consent.connection_id and recovery.person_id = detail.person_id
      cross join lateral jsonb_path_query(detail.payload, '$.sessions[*].sport ? (@.type() == "string")') session(sport)
     where detail.person_id = ${personId} and detail.connection_id = ${detailsConnectionId}
       and detail.lineage_root_activity_id = root.root_id
       and integration.lifecycle in ('active', 'degraded') and integration.import_enabled
       and consent.status = 'active' and consent.integration_import_scopes @> ARRAY['training']::text[]
       and recovery.status = 'active' and recovery.erasure_requested_at is null
       and nullif(session.sport #>> '{}', '') is not null
       and not exists (select 1 from external_activity_details successor where successor.supersedes_id = detail.id)
     order by sport
  ) as fit_sports`;
  const result = await executor.execute(sql<ActivityLineageClassificationRow>`
    with recursive lineage as (
      select id, supersedes_id
        from integration_activity_facts
       where id = ${activityId} and person_id = ${personId}
      union all
      select parent.id, parent.supersedes_id
        from integration_activity_facts parent
        join lineage child on child.supersedes_id = parent.id
       where parent.person_id = ${personId}
    ), root as (
      select id as root_id from lineage where supersedes_id is null
    )
    select root.root_id,
           current_class.id as classification_id,
           current_class.program_id,
           current_class.program_version_id,
           current_class.kind,
           current_class.workout_position,
           current_class.created_at as classification_created_at,
           exists (
             select 1
               from lineage member
               join training_workout_session_activity_links link
                 on link.external_activity_id = member.id
                and link.person_id = ${personId}
               join workout_sessions session on session.id = link.session_id
               join source_references source
                 on source.id = session.source_reference_id
                and source.person_id = session.person_id
                and source.evidence_purpose = 'person_context'
              where not exists (
                select 1 from workout_sessions successor
                 where successor.supersedes_id = session.id
              )
           ) as session_covered${sports}
      from root
      left join external_activity_program_classifications current_class
        on current_class.person_id = ${personId}
       and current_class.lineage_root_activity_id = root.root_id
       and not exists (
         select 1 from external_activity_program_classifications successor
          where successor.supersedes_id = current_class.id
       )
  `);
  return (result.rows[0] as ActivityLineageClassificationRow | undefined) ?? null;
}

function serializeExercise(
  exercise: TrainingExerciseRow,
  version: TrainingExerciseVersionRow
): Exercise {
  return {
    id: exercise.id,
    visibility: exercise.visibility,
    ownerPersonId: exercise.ownerPersonId,
    lockVersion: exercise.lockVersion,
    createdAt: exercise.createdAt.toISOString(),
    currentVersion: {
      id: version.id,
      version: version.version,
      name: version.name,
      category: version.category,
      movementPattern: version.movementPattern,
      equipment: version.equipment,
      instructions: version.instructions,
      note: version.note,
      createdAt: version.createdAt.toISOString()
    }
  };
}

function serializeOverlay(row: TrainingExerciseOverlayRow): ExerciseOverlay {
  return {
    personId: row.personId,
    exerciseId: row.exerciseId,
    alias: row.alias,
    available: row.available,
    note: row.note,
    updatedAt: row.updatedAt.toISOString()
  };
}

async function lockPerson(
  transaction: DatabaseTransaction,
  personId: string
): Promise<void> {
  await lockPersonEvidenceMutation(transaction, personId);
}

/** PostgreSQL implementation of the Training persistence boundary. */
export class TrainingRepository implements TrainingStore {
  public constructor(private readonly database: DatabaseContext) {}

  /** {@inheritDoc TrainingStore.importExternalActivityDetails} */
  public importExternalActivityDetails(input: ImportActivityDetails): Promise<boolean> {
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, input.personId);
      const connection = await transaction.query.integrationConnections.findFirst({ columns: { id: true }, where: and(
        eq(integrationConnections.id, input.connectionId), eq(integrationConnections.personId, input.personId),
        eq(integrationConnections.consentId, input.consentId), eq(integrationConnections.importEnabled, true), inArray(integrationConnections.lifecycle, ["active", "degraded"]),
        sql`exists (select 1 from recovery_consents consent join recovery_connections recovery on recovery.id = consent.connection_id where consent.id = ${input.consentId} and consent.person_id = ${input.personId} and consent.status = 'active' and consent.integration_import_scopes @> ARRAY['training']::text[] and recovery.status = 'active' and recovery.erasure_requested_at is null)`
      ) });
      if (!connection || !await integrationParentRecordAllowed(transaction, input.connectionId, input.consentId, input.providerIdentity)) return false;
      const activitySuccessor = alias(integrationActivityFacts, "details_activity_successor");
      const [activity] = await transaction.select({ id: integrationActivityFacts.id }).from(integrationActivityFacts).where(and(
        eq(integrationActivityFacts.connectionId, input.connectionId), eq(integrationActivityFacts.personId, input.personId),
        eq(integrationActivityFacts.providerIdentity, input.providerIdentity),
        notExists(transaction.select({ id: activitySuccessor.id }).from(activitySuccessor).where(eq(activitySuccessor.supersedesId, integrationActivityFacts.id)))
      )).limit(1);
      if (!activity) return false;
      const lineage = await readActivityLineageClassification(transaction, input.personId, activity.id);
      if (!lineage) throw new Error("Activity detail lineage is broken");
      const successor = alias(externalActivityDetails, "details_successor");
      const [current] = await transaction.select().from(externalActivityDetails).where(and(
        eq(externalActivityDetails.lineageRootActivityId, lineage.root_id), eq(externalActivityDetails.consentId, input.consentId),
        notExists(transaction.select({ id: successor.id }).from(successor).where(eq(successor.supersedesId, externalActivityDetails.id)))
      )).limit(1);
      if (current?.fileChecksum === input.fileChecksum && current.normalizationVersion === input.normalizationVersion) return false;
      await transaction.insert(externalActivityDetails).values({ personId: input.personId, connectionId: input.connectionId,
        consentId: input.consentId, fileChecksum: input.fileChecksum, normalizationVersion: input.normalizationVersion, payload: input.payload,
        lineageRootActivityId: lineage.root_id, sourceActivityVersion: activity.id, supersedesId: current?.id ?? null });
      return true;
    });
  }

  /** {@inheritDoc TrainingStore.readExternalActivityDetails} */
  public readExternalActivityDetails(personId: string, activityId: string): Promise<ActivityDetailsRead> {
    return this.database.db.transaction(async (transaction) => {
      const successor = alias(integrationActivityFacts, "details_read_activity_successor");
      const [activity] = await transaction.select({ connectionId: integrationActivityFacts.connectionId, providerIdentity: integrationActivityFacts.providerIdentity, sourceProvider: integrationActivityFacts.sourceProvider }).from(integrationActivityFacts)
        .where(and(eq(integrationActivityFacts.id, activityId), eq(integrationActivityFacts.personId, personId),
          notExists(transaction.select({ id: successor.id }).from(successor).where(eq(successor.supersedesId, integrationActivityFacts.id))))).limit(1);
      if (!activity) throw new NotFoundError("External activity was not found");
      const connection = await transaction.query.integrationConnections.findFirst({ columns: { consentId: true }, where: and(
        eq(integrationConnections.id, activity.connectionId), eq(integrationConnections.personId, personId),
        inArray(integrationConnections.lifecycle, ["active", "degraded"]), eq(integrationConnections.importEnabled, true),
        sql`exists (select 1 from recovery_consents consent join recovery_connections recovery on recovery.id = consent.connection_id where consent.id = ${integrationConnections.consentId} and consent.person_id = ${personId} and consent.status = 'active' and consent.integration_import_scopes @> ARRAY['training']::text[] and recovery.status = 'active' and recovery.erasure_requested_at is null)`
      ) });
      if (!connection) return { details: null, latestImportIssue: null };
      const lineage = await readActivityLineageClassification(transaction, personId, activityId);
      if (!lineage) throw new Error("Activity detail lineage is broken");
      const detailSuccessor = alias(externalActivityDetails, "details_read_successor");
      const [details] = await transaction.select().from(externalActivityDetails).where(and(
        eq(externalActivityDetails.personId, personId), eq(externalActivityDetails.lineageRootActivityId, lineage.root_id),
        eq(externalActivityDetails.connectionId, activity.connectionId), eq(externalActivityDetails.consentId, connection.consentId),
        notExists(transaction.select({ id: detailSuccessor.id }).from(detailSuccessor).where(eq(detailSuccessor.supersedesId, externalActivityDetails.id)))
      )).limit(1);
      const receipt = await transaction.query.integrationInbox.findFirst({ columns: { activityDetailsIssue: true }, where: and(
        eq(integrationInbox.connectionId, activity.connectionId), eq(integrationInbox.consentId, connection.consentId),
        eq(integrationInbox.kind, "activity"), eq(integrationInbox.providerIdentity, activity.providerIdentity),
        sql`${integrationInbox.activityDetailsAttemptedAt} is not null`
      ), orderBy: [desc(integrationInbox.activityDetailsAttemptedAt), desc(integrationInbox.id)] });
      return { details: details ? { ...details, sourceProvider: activity.sourceProvider } : null, latestImportIssue: receipt?.activityDetailsIssue ?? null };
    });
  }

  public listPersonalBaselineDays(
    personId: string,
    from: string,
    to: string,
    includeGarminExerciseLoad = false
  ): Promise<readonly TrainingBaselineDay[]> {
    return readTrainingBaselineDays(this.database.pool, personId, from, to, includeGarminExerciseLoad);
  }

  public async listTrustedExternalActivityTitles(
    personId: string,
    programId: string,
    versionId: string
  ): Promise<readonly TrustedExternalActivityTitle[]> {
    return this.database.db.select({
      programVersionId: trainingProgramWorkoutActivityTitles.programVersionId,
      workoutPosition: trainingProgramWorkoutActivityTitles.workoutPosition,
      title: trainingProgramWorkoutActivityTitles.title
    }).from(trainingProgramWorkoutActivityTitles)
      .innerJoin(trainingProgramVersions, eq(
        trainingProgramWorkoutActivityTitles.programVersionId, trainingProgramVersions.id
      )).where(and(
      eq(trainingProgramWorkoutActivityTitles.personId, personId),
      eq(trainingProgramVersions.programId, programId),
      eq(trainingProgramWorkoutActivityTitles.programVersionId, versionId)
    )).orderBy(asc(trainingProgramWorkoutActivityTitles.workoutPosition));
  }

  public async setTrustedExternalActivityTitle(
    personId: string,
    input: SetTrustedExternalActivityTitle
  ): Promise<SetTrustedExternalActivityTitleResult> {
    const title = input.title?.normalize("NFKC").trim().replace(/\s+/gu, " ") ?? null;
    const normalizedTitle = title?.toLocaleLowerCase("und") ?? null;
    if (title !== null && (title.length === 0 || title.length > 256 || normalizedTitle!.length > 256)) {
      throw new DomainValidationError("Trusted external activity title must be 1..256 characters");
    }
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, personId);
      const [program] = await transaction.select().from(trainingPrograms).where(and(
        eq(trainingPrograms.id, input.expectedProgramId),
        eq(trainingPrograms.personId, personId)
      )).limit(1);
      if (!program || program.lockVersion !== input.expectedLockVersion ||
        (input.title !== null && program.activeVersionId !== input.expectedProgramVersionId)) {
        return { outcome: "stale", currentTitle: null };
      }
      const [version] = await transaction.select({ id: trainingProgramVersions.id })
        .from(trainingProgramVersions).where(and(
          eq(trainingProgramVersions.id, input.expectedProgramVersionId),
          eq(trainingProgramVersions.programId, input.expectedProgramId),
          eq(trainingProgramVersions.personId, personId)
        )).limit(1);
      if (!version) return { outcome: "stale", currentTitle: null };
      const [workout] = await transaction.select({ id: trainingProgramWorkouts.id })
        .from(trainingProgramWorkouts).where(and(
          eq(trainingProgramWorkouts.programVersionId, input.expectedProgramVersionId),
          eq(trainingProgramWorkouts.position, input.workoutPosition)
        )).limit(1);
      if (!workout) return { outcome: "stale", currentTitle: null };
      const [current] = await transaction.select().from(trainingProgramWorkoutActivityTitles).where(and(
        eq(trainingProgramWorkoutActivityTitles.programVersionId, input.expectedProgramVersionId),
        eq(trainingProgramWorkoutActivityTitles.workoutPosition, input.workoutPosition)
      )).limit(1);
      const currentTitle = current?.title ?? null;
      if (currentTitle === title) return { outcome: "unchanged", currentTitle };
      if (currentTitle !== input.expectedCurrentTitle) return { outcome: "stale", currentTitle };
      if (normalizedTitle !== null) {
        const [other] = await transaction.select({
          workoutPosition: trainingProgramWorkoutActivityTitles.workoutPosition
        }).from(trainingProgramWorkoutActivityTitles).where(and(
          eq(trainingProgramWorkoutActivityTitles.programVersionId, input.expectedProgramVersionId),
          eq(trainingProgramWorkoutActivityTitles.normalizedTitle, normalizedTitle)
        )).limit(1);
        if (other && other.workoutPosition !== input.workoutPosition) {
          throw new ConflictError("Trusted external activity title belongs to another workout");
        }
        await transaction.insert(trainingProgramWorkoutActivityTitles).values({
          programVersionId: input.expectedProgramVersionId,
          workoutPosition: input.workoutPosition,
          personId,
          title: title!,
          normalizedTitle
        }).onConflictDoUpdate({
          target: [trainingProgramWorkoutActivityTitles.programVersionId,
            trainingProgramWorkoutActivityTitles.workoutPosition],
          set: { title: title!, normalizedTitle, updatedAt: new Date() }
        });
      } else {
        await transaction.delete(trainingProgramWorkoutActivityTitles).where(and(
          eq(trainingProgramWorkoutActivityTitles.programVersionId, input.expectedProgramVersionId),
          eq(trainingProgramWorkoutActivityTitles.workoutPosition, input.workoutPosition)
        ));
      }
      const dates = await transaction.execute(sql<{ local_date: string }>`
        select distinct session.local_date::text as local_date
          from workout_sessions session
         where session.person_id = ${personId}
           and session.program_version_id = ${input.expectedProgramVersionId}
           and session.program_workout_position = ${input.workoutPosition}
           and not exists (
             select 1 from workout_sessions successor
              where successor.supersedes_id = session.id
           )
         order by local_date
      `);
      for (const row of dates.rows as unknown as Array<{ local_date: string }>) {
        await this.reconcileActivityLinksForDate(transaction, personId, row.local_date);
      }
      return {
        outcome: title === null ? "revoked" : current === undefined ? "created" : "replaced",
        currentTitle: title
      };
    });
  }

  public async readActivityRecordingMode(personId: string): Promise<ActivityRecordingMode> {
    const [current] = await this.database.db.select().from(trainingActivityRecordingModes)
      .where(eq(trainingActivityRecordingModes.personId, personId)).limit(1);
    return current ? {
      title: current.title,
      lockVersion: current.lockVersion,
      updatedAt: current.updatedAt.toISOString()
    } : { title: null, lockVersion: 0, updatedAt: null };
  }

  public async setActivityRecordingMode(
    personId: string,
    input: SetActivityRecordingMode
  ): Promise<SetActivityRecordingModeResult> {
    const title = input.title?.normalize("NFKC").trim().replace(/\s+/gu, " ") ?? null;
    const normalizedTitle = title?.toLocaleLowerCase("und") ?? null;
    if (title !== null && (title.length === 0 || title.length > 256 || normalizedTitle!.length > 256)) {
      throw new DomainValidationError("Activity recording mode title must be 1..256 characters");
    }
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, personId);
      const [row] = await transaction.select().from(trainingActivityRecordingModes)
        .where(eq(trainingActivityRecordingModes.personId, personId)).limit(1);
      const current: ActivityRecordingMode = row ? {
        title: row.title,
        lockVersion: row.lockVersion,
        updatedAt: row.updatedAt.toISOString()
      } : { title: null, lockVersion: 0, updatedAt: null };
      if (current.lockVersion !== input.expectedLockVersion) {
        return { outcome: "stale", current };
      }
      if (current.title === title) {
        return { outcome: "unchanged", current };
      }
      const updatedAt = new Date();
      const lockVersion = current.lockVersion + 1;
      await transaction.insert(trainingActivityRecordingModes).values({
        personId,
        title,
        normalizedTitle,
        lockVersion,
        updatedAt
      }).onConflictDoUpdate({
        target: trainingActivityRecordingModes.personId,
        set: { title, normalizedTitle, lockVersion, updatedAt }
      });
      const cutoff = new Date(updatedAt.getTime() - 30 * 86_400_000).toISOString().slice(0, 10);
      const dates = await transaction.execute(sql<{ local_date: string }>`
        select distinct session.local_date::text as local_date
          from workout_sessions session
         where session.person_id = ${personId}
           and (session.local_date >= ${cutoff}
             or exists (
               select 1 from training_workout_session_activity_links link
                where link.session_id = session.id
                  and link.person_id = ${personId}
                  and link.match_basis in ('confirmed_recording_context', 'reported_strength_day')
             ))
           and not exists (
             select 1 from workout_sessions successor
              where successor.supersedes_id = session.id
           )
         order by local_date
      `);
      for (const date of dates.rows as Array<{ local_date: string }>) {
        await this.reconcileActivityLinksForDate(transaction, personId, date.local_date);
      }
      return {
        outcome: title === null ? "revoked" : row === undefined || row.title === null ? "created" : "replaced",
        current: { title, lockVersion, updatedAt: updatedAt.toISOString() }
      };
    });
  }

  public async confirmWorkoutActivityLink(
    personId: string,
    input: ConfirmWorkoutActivityLink
  ): Promise<ConfirmWorkoutActivityLinkResult> {
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, personId);
      const stale = (): ConfirmWorkoutActivityLinkResult => ({
        outcome: "stale", sessionId: input.sessionId,
        externalActivityId: input.externalActivityId
      });
      const sessionSuccessor = alias(workoutSessions, "confirmed_link_session_successor");
      const activitySuccessor = alias(integrationActivityFacts, "confirmed_link_activity_successor");
      const [session] = await transaction.select().from(workoutSessions).where(and(
        eq(workoutSessions.id, input.sessionId),
        eq(workoutSessions.personId, personId),
        notExists(transaction.select({ id: sessionSuccessor.id }).from(sessionSuccessor)
          .where(eq(sessionSuccessor.supersedesId, workoutSessions.id)))
      )).limit(1);
      const [activity] = await transaction.select().from(integrationActivityFacts).where(and(
        eq(integrationActivityFacts.id, input.externalActivityId),
        eq(integrationActivityFacts.personId, personId),
        notExists(transaction.select({ id: activitySuccessor.id }).from(activitySuccessor)
          .where(eq(activitySuccessor.supersedesId, integrationActivityFacts.id)))
      )).limit(1);
      if (!session || !activity || session.localDate !== activity.localDate) return stale();
      const [currentLink] = await transaction.select().from(trainingWorkoutSessionActivityLinks)
        .where(and(eq(trainingWorkoutSessionActivityLinks.sessionId, session.id),
          eq(trainingWorkoutSessionActivityLinks.personId, personId))).limit(1);
      const lineageLinks = await transaction.execute(sql<{
        session_id: string; linked_activity_id: string;
      }>`
        with recursive lineage as (
          select id, supersedes_id from integration_activity_facts
           where id = ${activity.id} and person_id = ${personId}
          union all
          select predecessor.id, predecessor.supersedes_id
            from integration_activity_facts predecessor
            join lineage successor on successor.supersedes_id = predecessor.id
           where predecessor.person_id = ${personId}
        )
        select link.session_id, link.external_activity_id as linked_activity_id
          from training_workout_session_activity_links link
          join workout_sessions linked_session on linked_session.id = link.session_id
         where link.person_id = ${personId}
           and link.external_activity_id in (select id from lineage)
           and not exists (
             select 1 from workout_sessions successor
              where successor.supersedes_id = linked_session.id
           )
      `);
      const occupiedLinks = lineageLinks.rows as Array<{
        session_id: string; linked_activity_id: string;
      }>;
      if (occupiedLinks.some((link) => link.session_id !== session.id)) return stale();
      const currentLinkInLineage = currentLink === undefined ||
        occupiedLinks.some((link) => link.session_id === session.id &&
          link.linked_activity_id === currentLink.externalActivityId);
      if (!currentLinkInLineage) return stale();
      if (currentLink && currentLink.matchBasis === null &&
        currentLink.matchPolicyVersion === null) {
        return { outcome: "unchanged", sessionId: session.id, externalActivityId: activity.id };
      }
      if (currentLink) return stale();
      await transaction.insert(trainingWorkoutSessionActivityLinks).values({
        sessionId: session.id, personId, externalActivityId: activity.id,
        matchBasis: null, matchPolicyVersion: null
      });
      return { outcome: "created", sessionId: session.id, externalActivityId: activity.id };
    });
  }

  private async reconcileActivityLinksForDate(
    transaction: DatabaseTransaction,
    personId: string,
    localDate: string
  ): Promise<void> {
    const [recordingMode] = await transaction.select({
      title: trainingActivityRecordingModes.title
    }).from(trainingActivityRecordingModes).where(eq(
      trainingActivityRecordingModes.personId, personId
    )).limit(1);
    const sessionRows = await transaction.execute(sql<ActivityLinkSessionRow>`
      select session.id, session.local_date::text, session.occurred_at,
             session.workout_name, session.program_version_id,
             session.program_workout_position,
             program_workout.name as program_workout_name,
             trusted_title.title as trusted_external_title,
             source.channel as source_channel,
             source.external_system, source.external_record_id,
             link.external_activity_id as linked_activity_id,
             link.match_basis, link.match_policy_version,
             exists (
               select 1 from training_program_prescriptions prescription
               join training_exercise_versions version on version.id = prescription.exercise_version_id
               where prescription.workout_id = program_workout.id and version.category = 'strength'
             ) as has_strength_program,
             exists (
               select 1 from performed_exercises exercise
               join performed_sets performed_set
                 on performed_set.performed_exercise_id = exercise.id
               where exercise.session_id = session.id
                 and (performed_set.reps is not null or performed_set.weight_kg > 0)
             ) as has_strength_sets
        from workout_sessions session
        join source_references source on source.id = session.source_reference_id
        left join training_program_workouts program_workout
          on program_workout.program_version_id = session.program_version_id
         and program_workout.position = session.program_workout_position
        left join training_program_workout_activity_titles trusted_title
          on trusted_title.program_version_id = session.program_version_id
         and trusted_title.workout_position = session.program_workout_position
        left join training_workout_session_activity_links link
          on link.session_id = session.id
       where session.person_id = ${personId}
         and session.completion_state = 'completed'
         and session.local_date = ${localDate}
         and not exists (
           select 1 from workout_sessions successor
            where successor.supersedes_id = session.id
         )
    `);
    const activityRows = await transaction.execute(sql<ActivityLinkExternalRow>`
      select activity.id, activity.local_date::text, activity.occurred_at,
             activity.name, activity.duration_seconds, activity.distance_meters,
             activity.garmin_attributed, activity.source_provider,
             activity.provider_identity
        from integration_activity_facts activity
       where activity.person_id = ${personId}
         and activity.local_date = ${localDate}
         and not exists (
           select 1 from integration_activity_facts successor
            where successor.supersedes_id = activity.id
         )
    `);
    const currentSessions = sessionRows.rows as unknown as ActivityLinkSessionRow[];
    const currentActivities = activityRows.rows as unknown as ActivityLinkExternalRow[];
    const candidateSessionIds = new Set(currentSessions.map((row) => row.id));
    const occupancyRows = await transaction.execute(sql<{
      current_id: string; session_id: string; match_policy_version: string | null;
    }>`
      with recursive current_activity as (
        select activity.id
          from integration_activity_facts activity
         where activity.person_id = ${personId}
           and activity.local_date = ${localDate}
           and not exists (
             select 1 from integration_activity_facts successor
              where successor.supersedes_id = activity.id
           )
      ), ancestors as (
        select id as current_id, id as member_id from current_activity
        union all
        select ancestors.current_id, parent.supersedes_id
          from ancestors
          join integration_activity_facts parent on parent.id = ancestors.member_id
         where parent.supersedes_id is not null
      )
      select ancestors.current_id, link.session_id, link.match_policy_version
        from ancestors
        join training_workout_session_activity_links link
          on link.external_activity_id = ancestors.member_id
         and link.person_id = ${personId}
        join workout_sessions session on session.id = link.session_id
       where not exists (
         select 1 from workout_sessions successor
          where successor.supersedes_id = session.id
       )
    `);
    const occupied = new Map<string, Array<{ sessionId: string; policy: string | null }>>();
    for (const row of occupancyRows.rows as unknown as Array<{
      current_id: string; session_id: string; match_policy_version: string | null
    }>) {
      occupied.set(row.current_id, [
        ...(occupied.get(row.current_id) ?? []),
        { sessionId: row.session_id, policy: row.match_policy_version }
      ]);
    }
    const populationSessions: ActivityLinkSessionCandidate[] = currentSessions
      .map((row) => ({
        id: row.id, localDate: row.local_date,
        occurredAt: row.occurred_at === null ? null : new Date(row.occurred_at).toISOString(),
        workoutName: row.workout_name,
        programVersionId: row.program_version_id,
        programWorkoutPosition: row.program_workout_position,
        programWorkoutName: row.program_workout_name,
        trustedExternalTitle: row.trusted_external_title,
        hasStrengthSets: row.has_strength_sets, hasStrengthProgram: row.has_strength_program,
        sourceChannel: row.source_channel,
        sourceExternalSystem: row.external_system,
        sourceExternalRecordId: row.external_record_id
      }));
    const sessions = populationSessions.filter((session) => {
      const row = currentSessions.find((row) => row.id === session.id)!;
      return row.linked_activity_id === null || row.match_policy_version !== null;
    });
    const populationActivities: ActivityLinkExternalCandidate[] = [];
    for (const row of currentActivities) {
      const lineage = await readActivityLineageClassification(transaction, personId, row.id);
      if (!lineage) throw new Error("External activity correction lineage is broken");
      populationActivities.push({
        id: row.id, localDate: row.local_date,
        occurredAt: new Date(row.occurred_at).toISOString(),
        name: row.name, durationSeconds: row.duration_seconds,
        distanceMeters: row.distance_meters === null ? null : Number(row.distance_meters),
        garminAttributed: row.garmin_attributed,
        sourceProvider: row.source_provider,
        providerIdentity: row.provider_identity,
        classification: lineage.classification_id === null ? null : {
          kind: lineage.kind!,
          programVersionId: lineage.program_version_id!,
          workoutPosition: lineage.workout_position
        }
      });
    }
    const activities = populationActivities.filter((activity) => !(occupied.get(activity.id) ?? []).some((link) =>
      link.policy === null || !candidateSessionIds.has(link.sessionId)));
    const expected = new Map(findAutomaticActivityLinks(sessions, activities, recordingMode?.title ?? null,
      { sessions: populationSessions, activities: populationActivities })
      .map((link) => [link.sessionId, link] as const));
    for (const row of currentSessions) {
      if (row.match_policy_version === null) continue;
      const match = expected.get(row.id);
      if (match?.externalActivityId === row.linked_activity_id && match.basis === row.match_basis) continue;
      await transaction.delete(trainingWorkoutSessionActivityLinks).where(and(
        eq(trainingWorkoutSessionActivityLinks.sessionId, row.id),
        eq(trainingWorkoutSessionActivityLinks.personId, personId),
        sql`${trainingWorkoutSessionActivityLinks.matchPolicyVersion} IS NOT NULL`
      ));
    }
    for (const match of expected.values()) {
      const existing = currentSessions.find((row) => row.id === match.sessionId);
      if (existing?.linked_activity_id === match.externalActivityId && existing.match_basis === match.basis) continue;
      await transaction.insert(trainingWorkoutSessionActivityLinks).values({
        sessionId: match.sessionId, personId,
        externalActivityId: match.externalActivityId,
        matchBasis: match.basis,
        matchPolicyVersion: match.basis === "reported_strength_day" ? "automatic-activity-link-v4" : match.basis === "confirmed_recording_context"
          ? "automatic-activity-link-v3" : "automatic-activity-link-v2"
      });
    }
  }

  public async reconcileRecentActivityLinks(personId: string, from: string, to: string): Promise<void> {
    await this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, personId);
      const dates = await transaction.execute(sql<{ local_date: string }>`
        select distinct local_date::text from (
          select local_date from workout_sessions where person_id = ${personId}
            and local_date between ${from} and ${to}
          union
          select local_date from integration_activity_facts where person_id = ${personId}
            and local_date between ${from} and ${to}
        ) candidate_dates order by local_date
      `);
      for (const row of dates.rows as unknown as Array<{ local_date: string }>) {
        await this.reconcileActivityLinksForDate(transaction, personId, row.local_date);
      }
    });
  }

  public importExternalActivity(input: ImportExternalActivity): Promise<"created" | "corrected" | "unchanged" | "stopped"> {
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, input.personId);
      const enabled = await transaction.query.integrationConnections.findFirst({
        columns: { id: true, providerKey: true },
        where: and(
          eq(integrationConnections.id, input.connectionId),
          eq(integrationConnections.personId, input.personId),
          eq(integrationConnections.consentId, input.consentId),
          eq(integrationConnections.importEnabled, true)
        )
      });
      if (!enabled || !await connectedImportAllowed(transaction, { id: input.connectionId, personId: input.personId, consentId: input.consentId, providerKey: enabled.providerKey }, "training", input.localDate, input.occurredAt, "activity")) return "stopped";
      const policy = await readIntegrationImportPolicy(transaction, input.connectionId, input.consentId);
      if (!integrationRecordAllowed(policy, "activity", { localDate: input.localDate, occurredAt: input.occurredAt })) return "stopped";
      const currentRows = await transaction.execute(sql<{ id: string; normalized_checksum: string; local_date: string }>`select id, normalized_checksum, local_date::text from integration_activity_facts current where current.connection_id = ${input.connectionId} and current.provider_identity = ${input.providerIdentity} and not exists (select 1 from integration_activity_facts successor where successor.supersedes_id = current.id) limit 1`);
      const current = currentRows.rows[0] as { readonly id: string; readonly normalized_checksum: string; readonly local_date: string } | undefined;
      if (current?.normalized_checksum === input.normalizedChecksum) return "unchanged";
      if (current) {
        await transaction.delete(trainingWorkoutSessionActivityLinks).where(and(
          eq(trainingWorkoutSessionActivityLinks.personId, input.personId),
          eq(trainingWorkoutSessionActivityLinks.externalActivityId, current.id),
          sql`${trainingWorkoutSessionActivityLinks.matchPolicyVersion} IS NOT NULL`
        ));
      }
      await transaction.insert(integrationActivityFacts).values({
        connectionId: input.connectionId, personId: input.personId, providerIdentity: input.providerIdentity,
        normalizedChecksum: input.normalizedChecksum, occurredAt: new Date(input.occurredAt), localDate: input.localDate,
        timezone: input.timezone, name: input.name, durationSeconds: input.durationSeconds,
        distanceMeters: input.distanceMeters?.toFixed(3), trainingLoad: input.trainingLoad?.toFixed(3),
        trainingStressScore: input.trainingStressScore?.toFixed(3) ?? null,
        providerExerciseLoad: input.providerExerciseLoad?.toFixed(3) ?? null,
        aerobicTrainingEffect: input.aerobicTrainingEffect?.toFixed(3) ?? null,
        anaerobicTrainingEffect: input.anaerobicTrainingEffect?.toFixed(3) ?? null,
        caloriesKcal: input.caloriesKcal?.toFixed(3) ?? null,
        averagePowerWatts: input.averagePowerWatts?.toFixed(3) ?? null,
        normalizedPowerWatts: input.normalizedPowerWatts?.toFixed(3) ?? null,
        maximumPowerWatts: input.maximumPowerWatts?.toFixed(3) ?? null,
        intensityFactor: input.intensityFactor?.toFixed(3) ?? null,
        bodyBatteryDelta: input.bodyBatteryDelta?.toFixed(3) ?? null,
        providerExerciseLoadBasis: input.providerExerciseLoadBasis ?? null,
        trainingLoadBasis: input.trainingLoadBasis,
        trainingLoadBasisVersion: input.trainingLoadBasisVersion,
        averageHeartRate: input.averageHeartRate?.toFixed(3), maximumHeartRate: input.maximumHeartRate?.toFixed(3),
        deviceName: input.deviceName, sourceProvider: input.sourceProvider, garminAttributed: input.garminAttributed,
        supersedesId: current?.id ?? null, correctionReason: current ? "provider_record_changed" : null
      });
      if (current?.local_date && current.local_date !== input.localDate) {
        await this.reconcileActivityLinksForDate(transaction, input.personId, current.local_date);
      }
      await this.reconcileActivityLinksForDate(transaction, input.personId, input.localDate);
      return current ? "corrected" : "created";
    });
  }

  private async readExternalActivities(
    transaction: DatabaseTransaction,
    personId: string,
    options: { readonly limit?: number; readonly from?: string; readonly to?: string; readonly fitSports?: "garmin" | "classification" }
  ): Promise<readonly ExternalActivityFact[]> {
    const successor = alias(integrationActivityFacts, "external_activity_successor");
    const conditions = [
      eq(integrationActivityFacts.personId, personId),
      notExists(transaction.select({ id: successor.id }).from(successor).where(eq(successor.supersedesId, integrationActivityFacts.id)))
    ];
    if (options.from) conditions.push(gte(integrationActivityFacts.localDate, options.from));
    if (options.to) conditions.push(lte(integrationActivityFacts.localDate, options.to));
    const query = transaction.select().from(integrationActivityFacts).where(and(
      ...conditions
    )).orderBy(
      desc(integrationActivityFacts.occurredAt),
      desc(integrationActivityFacts.createdAt),
      desc(integrationActivityFacts.id)
    );
    const rows = options.limit === undefined ? await query : await query.limit(options.limit);
    const activities: ExternalActivityFact[] = [];
    for (const row of rows) {
      const readFitSports = (row.garminAttributed || row.sourceProvider === "garmin_personal") &&
        (options.fitSports === "garmin" || (options.fitSports === "classification" && row.distanceMeters === null && row.durationSeconds >= 1200));
      const lineage = await readActivityLineageClassification(
        transaction,
        personId,
        row.id,
        readFitSports ? row.connectionId : undefined
      );
      if (!lineage) {
        throw new Error("External activity correction lineage is broken");
      }
      activities.push({
        id: row.id, connectionId: row.connectionId, personId: row.personId,
        providerIdentity: row.providerIdentity, normalizedChecksum: row.normalizedChecksum,
        occurredAt: row.occurredAt.toISOString(), localDate: row.localDate, timezone: row.timezone,
        name: row.name, durationSeconds: row.durationSeconds, distanceMeters: numberOrNull(row.distanceMeters),
        trainingLoad: numberOrNull(row.trainingLoad), averageHeartRate: numberOrNull(row.averageHeartRate),
        trainingLoadBasis: row.trainingLoadBasis as "relative_training_stress" | null,
        trainingLoadBasisVersion: row.trainingLoadBasisVersion,
        trainingStressScore: numberOrNull(row.trainingStressScore),
        providerExerciseLoad: numberOrNull(row.providerExerciseLoad),
        aerobicTrainingEffect: numberOrNull(row.aerobicTrainingEffect),
        anaerobicTrainingEffect: numberOrNull(row.anaerobicTrainingEffect),
        caloriesKcal: numberOrNull(row.caloriesKcal),
        averagePowerWatts: numberOrNull(row.averagePowerWatts),
        normalizedPowerWatts: numberOrNull(row.normalizedPowerWatts),
        maximumPowerWatts: numberOrNull(row.maximumPowerWatts),
        intensityFactor: numberOrNull(row.intensityFactor),
        bodyBatteryDelta: numberOrNull(row.bodyBatteryDelta),
        providerExerciseLoadBasis: row.providerExerciseLoadBasis as "garmin_activity_training_load_v1" | null,
        maximumHeartRate: numberOrNull(row.maximumHeartRate), deviceName: row.deviceName,
        sourceProvider: row.sourceProvider, garminAttributed: row.garminAttributed,
        supersedesId: row.supersedesId,
        classification: serializeActivityClassification(lineage),
        sessionCovered: lineage.session_covered,
        ...(lineage.fit_sports === undefined ? {} : { fitSports: lineage.fit_sports })
      });
    }
    return activities;
  }

  public listExternalActivities(personId: string, limit: number): Promise<readonly ExternalActivityFact[]> {
    return this.database.db.transaction((transaction) =>
      this.readExternalActivities(transaction, personId, { limit })
    );
  }

  /** {@inheritDoc TrainingStore.listExternalActivitiesForLocalDate} */
  public listExternalActivitiesForLocalDate(personId: string, localDate: string): Promise<readonly ExternalActivityFact[]> {
    return this.database.db.transaction((transaction) =>
      this.readExternalActivities(transaction, personId, { from: localDate, to: localDate })
    );
  }

  /** {@inheritDoc TrainingStore.listExternalActivitiesForLocalDateRange} */
  public listExternalActivitiesForLocalDateRange(personId: string, from: string, to: string, includeFitSports = false): Promise<readonly ExternalActivityFact[]> {
    return this.database.db.transaction((transaction) =>
      this.readExternalActivities(transaction, personId, { from, to, ...(includeFitSports ? { fitSports: "garmin" } : {}) })
    );
  }

  /** {@inheritDoc TrainingStore.hasCompleteConnectedActivityHistory} */
  public async hasCompleteConnectedActivityHistory(personId: string, localDate: string, timezone: string): Promise<boolean> {
    const connections = await this.database.db.select({
      importEnabled: integrationConnections.importEnabled,
      lifecycle: integrationConnections.lifecycle,
      historicalImportStatus: integrationConnections.historicalImportStatus,
      lastSuccessfulSyncAt: integrationConnections.lastSuccessfulSyncAt,
      completedDayCutoff: sql<Date>`(${localDate}::date::timestamp at time zone ${timezone})`
        .mapWith((value) => value instanceof Date ? value : new Date(String(value)))
    }).from(integrationConnections).where(eq(integrationConnections.personId, personId));
    return connections.every((connection) => connection.importEnabled && connection.lifecycle === "active" &&
      connection.historicalImportStatus === "completed" && connection.lastSuccessfulSyncAt !== null &&
      connection.lastSuccessfulSyncAt >= connection.completedDayCutoff);
  }

  /** {@inheritDoc TrainingStore.listActivityLinkProgramContextForLocalDate} */
  public async listActivityLinkProgramContextForLocalDate(
    personId: string, localDate: string
  ): Promise<readonly ActivityLinkProgramContext[]> {
    const result = await this.database.db.execute(sql<{
      session_id: string;
      program_workout_name: string | null;
      trusted_external_title: string | null;
      has_strength_program: boolean;
    }>`
      select session.id as session_id,
             program_workout.name as program_workout_name,
             trusted_title.title as trusted_external_title,
             exists (select 1 from training_program_prescriptions prescription
               join training_exercise_versions version on version.id = prescription.exercise_version_id
               where prescription.workout_id = program_workout.id and version.category = 'strength') as has_strength_program
        from workout_sessions session
        left join training_program_workouts program_workout
          on program_workout.program_version_id = session.program_version_id
         and program_workout.position = session.program_workout_position
        left join training_program_workout_activity_titles trusted_title
          on trusted_title.program_version_id = session.program_version_id
         and trusted_title.workout_position = session.program_workout_position
       where session.person_id = ${personId}
         and session.completion_state = 'completed'
         and session.local_date = ${localDate}
         and not exists (
           select 1 from workout_sessions successor
            where successor.supersedes_id = session.id
         )
    `);
    return (result.rows as unknown as Array<{
      session_id: string;
      program_workout_name: string | null;
      trusted_external_title: string | null;
      has_strength_program: boolean;
    }>).map((row) => ({
      sessionId: row.session_id,
      programWorkoutName: row.program_workout_name,
      trustedExternalTitle: row.trusted_external_title,
      hasStrengthProgram: row.has_strength_program
    }));
  }

  private async readPriorClassifiedTraining(
    transaction: DatabaseTransaction,
    personId: string,
    programId: string,
    weekStart: string
  ): Promise<readonly {
    id: string;
    localDate: string;
    occurredAt: string;
    programVersionId: string;
    workoutPosition: number;
  }[]> {
    type AnchorRow = {
      id: string;
      local_date: string;
      occurred_at: Date | string | null;
      program_version_id: string;
      workout_position: number;
    };
    const sessionResult = await transaction.execute(sql<AnchorRow>`
      select session.id, session.local_date::text,
             coalesce(session.occurred_at,
               (session.local_date::text || 'T23:59:59.999Z')::timestamptz) as occurred_at,
             session.program_version_id,
             session.program_workout_position as workout_position
        from workout_sessions session
        join training_program_versions version
          on version.id = session.program_version_id
         and version.person_id = ${personId}
         and version.program_id = ${programId}
       where session.person_id = ${personId}
         and session.completion_state = 'completed'
         and session.local_date < ${weekStart}
         and session.program_workout_position is not null
         and not exists (
           select 1 from workout_sessions successor
            where successor.supersedes_id = session.id
         )
       order by session.local_date desc, occurred_at desc, session.id desc
       limit 2
    `);
    const externalResult = await transaction.execute(sql<AnchorRow>`
      with recursive current_class as (
        select classification.id, classification.lineage_root_activity_id,
               classification.program_version_id, classification.workout_position
          from external_activity_program_classifications classification
         where classification.person_id = ${personId}
           and classification.program_id = ${programId}
           and classification.kind = 'program_workout'
           and not exists (
             select 1 from external_activity_program_classifications successor
              where successor.supersedes_id = classification.id
           )
      ), activity_chain as (
        select classification.id as class_id, classification.program_version_id,
               classification.workout_position, activity.id,
               activity.local_date, activity.occurred_at
          from current_class classification
          join integration_activity_facts activity
            on activity.id = classification.lineage_root_activity_id
           and activity.person_id = ${personId}
        union all
        select parent.class_id, parent.program_version_id,
               parent.workout_position, child.id,
               child.local_date, child.occurred_at
          from activity_chain parent
          join integration_activity_facts child
            on child.supersedes_id = parent.id
           and child.person_id = ${personId}
      )
      select current.id, current.local_date::text, current.occurred_at,
             current.program_version_id, current.workout_position
        from activity_chain current
       where current.local_date < ${weekStart}
         and not exists (
           select 1 from integration_activity_facts successor
            where successor.supersedes_id = current.id
         )
         and not exists (
           select 1
             from activity_chain member
             join training_workout_session_activity_links link
               on link.external_activity_id = member.id
              and link.person_id = ${personId}
             join workout_sessions session on session.id = link.session_id
            where member.class_id = current.class_id
              and not exists (
                select 1 from workout_sessions successor
                 where successor.supersedes_id = session.id
              )
         )
       order by current.local_date desc, current.occurred_at desc, current.id desc
       limit 2
    `);
    return [
      ...(sessionResult.rows as unknown as AnchorRow[]),
      ...(externalResult.rows as unknown as AnchorRow[])
    ]
      .map((row) => ({
        id: row.id,
        localDate: row.local_date,
        occurredAt: row.occurred_at === null
          ? `${row.local_date}T23:59:59.999Z`
          : new Date(row.occurred_at).toISOString(),
        programVersionId: row.program_version_id,
        workoutPosition: row.workout_position
      }))
      .sort((left, right) =>
        right.localDate.localeCompare(left.localDate) ||
        right.occurredAt.localeCompare(left.occurredAt) || right.id.localeCompare(left.id)
      )
      .slice(0, 2);
  }

  private async readNextTrainingStepInTransaction(
    transaction: DatabaseTransaction,
    personId: string,
    localDate: string
  ): Promise<NextTrainingStep> {
    const [programRow] = await transaction
      .select()
      .from(trainingPrograms)
      .where(and(
        eq(trainingPrograms.personId, personId),
        sql`${trainingPrograms.activeVersionId} IS NOT NULL`
      ))
      .limit(1);
    const program = programRow
      ? await this.serializeProgram(transaction, programRow)
      : null;
    const weekStart = trainingPolicyWindowStart(localDate);
    const replacement = alias(workoutSessions, "next_step_session_successor");
    const sessionRows = await transaction
      .select()
      .from(workoutSessions)
      .where(and(
        eq(workoutSessions.personId, personId),
        gte(workoutSessions.localDate, weekStart),
        lte(workoutSessions.localDate, localDate),
        notExists(transaction.select({ id: replacement.id }).from(replacement).where(
          eq(replacement.supersedesId, workoutSessions.id)
        ))
      ))
      .orderBy(desc(workoutSessions.occurredAt), desc(workoutSessions.id));
    const sessions: WorkoutSession[] = [];
    for (const row of sessionRows) {
      sessions.push(await this.serializeSession(transaction, row));
    }
    const externalActivities = await this.readExternalActivities(
      transaction,
      personId,
      { from: weekStart, to: localDate, fitSports: "classification" }
    );
    const priorClassified = program === null ? [] : await this.readPriorClassifiedTraining(
      transaction, personId, program.id, weekStart
    );
    const versionIds = [...new Set([
      ...sessions.flatMap((session) => session.programVersionId === null ? [] : [session.programVersionId]),
      ...externalActivities.flatMap((activity) =>
        activity.classification === null ? [] : [activity.classification.programVersionId]
      ),
      ...priorClassified.map((item) => item.programVersionId)
    ])].filter((id) => id !== program?.activeVersionId);
    const versionRows = versionIds.length === 0 ? [] : await transaction
      .select({ id: trainingProgramVersions.id, programId: trainingProgramVersions.programId })
      .from(trainingProgramVersions)
      .where(and(
        eq(trainingProgramVersions.personId, personId),
        inArray(trainingProgramVersions.id, versionIds)
      ));
    const priorVersions = [];
    for (const row of versionRows) {
      const version = await this.readProgramVersion(transaction, personId, row.id);
      if (version !== null) priorVersions.push({ programId: row.programId, version });
    }
    return evaluateNextTrainingStep({
      program,
      localDate,
      sessions,
      externalActivities,
      priorVersions,
      priorClassified
    });
  }

  public readNextTrainingStep(personId: string, localDate: string): Promise<NextTrainingStep> {
    return this.database.db.transaction((transaction) =>
      this.readNextTrainingStepInTransaction(transaction, personId, localDate)
    );
  }

  public classifyExternalActivity(
    personId: string,
    input: ClassifyExternalActivity
  ): Promise<ClassifyExternalActivityResult> {
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, personId);

      const activityRows = await transaction.execute(sql<{ id: string }>`
        select current.id
          from integration_activity_facts current
         where current.id = ${input.expectedExternalActivityId}
           and current.person_id = ${personId}
           and not exists (
             select 1 from integration_activity_facts successor
              where successor.supersedes_id = current.id
           )
         limit 1
      `);
      if (!activityRows.rows[0]) {
        return { outcome: "stale", classification: null };
      }

      const lineage = await readActivityLineageClassification(
        transaction,
        personId,
        input.expectedExternalActivityId
      );
      if (!lineage) {
        return { outcome: "stale", classification: null };
      }
      const currentClassification = serializeActivityClassification(lineage);
      if (
        (currentClassification?.id ?? null) !==
        input.expectedCurrentClassificationId
      ) {
        return { outcome: "stale", classification: currentClassification };
      }

      const active = await transaction.query.trainingPrograms.findFirst({
        columns: { id: true, activeVersionId: true, lockVersion: true },
        where: and(
          eq(trainingPrograms.personId, personId),
          eq(trainingPrograms.id, input.expectedActiveProgramId)
        )
      });
      if (
        !active ||
        active.activeVersionId !== input.expectedActiveVersionId ||
        active.lockVersion !== input.expectedLockVersion
      ) {
        return { outcome: "stale", classification: currentClassification };
      }

      const linkedRows = await transaction.execute(sql<{ linked: boolean }>`
        with recursive lineage as (
          select id, supersedes_id
            from integration_activity_facts
           where id = ${input.expectedExternalActivityId} and person_id = ${personId}
          union all
          select parent.id, parent.supersedes_id
            from integration_activity_facts parent
            join lineage child on child.supersedes_id = parent.id
           where parent.person_id = ${personId}
        )
        select exists (
          select 1
            from lineage
            join training_workout_session_activity_links link
              on link.external_activity_id = lineage.id and link.person_id = ${personId}
            join workout_sessions session on session.id = link.session_id
           where not exists (
             select 1 from workout_sessions successor
              where successor.supersedes_id = session.id
           )
        ) as linked
      `);
      if (linkedRows.rows[0]?.linked) {
        return { outcome: "not_pending", classification: currentClassification };
      }

      if (input.classification.kind === "program_workout") {
        const workout = await transaction.query.trainingProgramWorkouts.findFirst({
          columns: { id: true },
          where: and(
            eq(trainingProgramWorkouts.programVersionId, input.expectedActiveVersionId),
            eq(trainingProgramWorkouts.position, input.classification.workoutPosition)
          )
        });
        if (!workout) {
          return { outcome: "not_pending", classification: currentClassification };
        }
      }

      if (
        currentClassification !== null &&
        currentClassification.programId === input.expectedActiveProgramId &&
        currentClassification.programVersionId === input.expectedActiveVersionId &&
        currentClassification.classification.kind === input.classification.kind &&
        (currentClassification.classification.kind !== "program_workout" ||
          input.classification.kind !== "program_workout" ||
          currentClassification.classification.workoutPosition ===
            input.classification.workoutPosition)
      ) {
        return { outcome: "unchanged", classification: currentClassification };
      }

      if (currentClassification === null) {
        const nextStep = await this.readNextTrainingStepInTransaction(
          transaction,
          personId,
          input.expectedLocalDate
        );
        if (
          nextStep.state !== "needs_classification" ||
          nextStep.externalActivityId !== input.expectedExternalActivityId
        ) {
          return { outcome: "not_pending", classification: null };
        }
      }

      const [inserted] = await transaction
        .insert(externalActivityProgramClassifications)
        .values({
          personId,
          lineageRootActivityId: lineage.root_id,
          activityId: input.expectedExternalActivityId,
          programId: input.expectedActiveProgramId,
          programVersionId: input.expectedActiveVersionId,
          kind: input.classification.kind,
          workoutPosition: input.classification.kind === "program_workout"
            ? input.classification.workoutPosition
            : null,
          supersedesId: currentClassification?.id ?? null
        })
        .returning();
      if (!inserted) {
        throw new Error("External activity classification insert failed");
      }
      return {
        outcome: currentClassification === null ? "created" : "corrected",
        classification: {
          id: inserted.id,
          programId: inserted.programId,
          programVersionId: inserted.programVersionId,
          classification: inserted.kind === "program_workout"
            ? { kind: "program_workout", workoutPosition: inserted.workoutPosition! }
            : { kind: "not_program_workout" },
          createdAt: inserted.createdAt.toISOString()
        }
      };
    });
  }

  private accessible(
    row: Pick<TrainingExerciseRow, "visibility" | "ownerPersonId">,
    personId: string
  ): boolean {
    return canAccessTrainingExercise(
      row.visibility,
      row.ownerPersonId,
      personId
    );
  }

  private async readExercise(
    transaction: DatabaseTransaction,
    personId: string,
    id: string
  ): Promise<Exercise | null> {
    const rows = await transaction
      .select({ exercise: trainingExercises, version: trainingExerciseVersions })
      .from(trainingExercises)
      .innerJoin(
        trainingExerciseVersions,
        eq(trainingExercises.currentVersionId, trainingExerciseVersions.id)
      )
      .where(eq(trainingExercises.id, id))
      .limit(1);
    const row = rows[0];
    return row && this.accessible(row.exercise, personId)
      ? serializeExercise(row.exercise, row.version)
      : null;
  }

  private async resolveExerciseVersion(
    transaction: DatabaseTransaction,
    personId: string,
    versionId: string
  ): Promise<{
    exercise: TrainingExerciseRow;
    version: TrainingExerciseVersionRow;
  } | null> {
    const rows = await transaction
      .select({ exercise: trainingExercises, version: trainingExerciseVersions })
      .from(trainingExerciseVersions)
      .innerJoin(
        trainingExercises,
        eq(trainingExerciseVersions.exerciseId, trainingExercises.id)
      )
      .where(eq(trainingExerciseVersions.id, versionId))
      .limit(1);
    const row = rows[0];
    return row && this.accessible(row.exercise, personId) ? row : null;
  }

  public async createExercise(
    personId: string,
    input: CreateExercise
  ): Promise<Exercise> {
    return this.database.db.transaction(async (transaction) => {
      const { exercise, version } = await this.insertExercise(
        transaction,
        personId,
        input
      );
      return serializeExercise(exercise, version);
    });
  }

  public async appendExerciseVersion(
    personId: string,
    id: string,
    input: CreateExerciseVersion
  ): Promise<Exercise> {
    return this.database.db.transaction(async (transaction) => {
      await transaction.execute(
        sql`select id from training_exercises where id = ${id} for update`
      );
      const current = await this.readExercise(transaction, personId, id);
      if (!current) {
        throw new NotFoundError("Training Exercise was not found");
      }
      if (current.lockVersion !== input.expectedLockVersion) {
        throw new ConflictError("Training Exercise changed concurrently");
      }
      const [version] = await transaction
        .insert(trainingExerciseVersions)
        .values({
          exerciseId: id,
          version: current.currentVersion.version + 1,
          name: input.name,
          category: input.category,
          movementPattern: input.movementPattern,
          equipment: input.equipment,
          instructions: input.instructions,
          note: input.note
        })
        .returning();
      if (!version) {
        throw new Error("ExerciseVersion insert failed");
      }
      const [updated] = await transaction
        .update(trainingExercises)
        .set({
          currentVersionId: version.id,
          lockVersion: current.lockVersion + 1
        })
        .where(
          and(
            eq(trainingExercises.id, id),
            eq(trainingExercises.lockVersion, current.lockVersion)
          )
        )
        .returning();
      if (!updated) {
        throw new ConflictError("Training Exercise changed concurrently");
      }
      return serializeExercise(updated, version);
    });
  }

  public findExercise(personId: string, id: string): Promise<Exercise | null> {
    return this.database.db.transaction((transaction) =>
      this.readExercise(transaction, personId, id)
    );
  }

  public async upsertExerciseOverlay(
    personId: string,
    id: string,
    input: UpsertExerciseOverlay
  ): Promise<ExerciseOverlay> {
    return this.database.db.transaction(async (transaction) => {
      const exercise = await this.readExercise(transaction, personId, id);
      if (!exercise) {
        throw new NotFoundError("Training Exercise was not found");
      }
      const [row] = await transaction
        .insert(trainingExerciseOverlays)
        .values({ personId, exerciseId: id, ...input })
        .onConflictDoUpdate({
          target: [
            trainingExerciseOverlays.personId,
            trainingExerciseOverlays.exerciseId
          ],
          set: { ...input, updatedAt: new Date() }
        })
        .returning();
      if (!row) {
        throw new Error("Exercise overlay upsert failed");
      }
      return serializeOverlay(row);
    });
  }

  public async stageExerciseSourceRecord(
    input: StageExerciseSourceRecord
  ): Promise<StagedExerciseSourceRecord> {
    return this.database.db.transaction(async (transaction) => {
      const [insertedSource] = await transaction
        .insert(trainingExerciseCatalogSources)
        .values({
          key: input.sourceKey,
          name: input.sourceName,
          licenseName: input.licenseName,
          termsUrl: input.termsUrl
        })
        .onConflictDoNothing()
        .returning();
      const source =
        insertedSource ??
        (
          await transaction
            .select()
            .from(trainingExerciseCatalogSources)
            .where(eq(trainingExerciseCatalogSources.key, input.sourceKey))
            .limit(1)
        )[0];
      if (!source) {
        throw new Error("Exercise catalog source resolution failed");
      }
      const [record] = await transaction
        .insert(trainingExerciseCatalogSourceRecords)
        .values({
          sourceId: source.id,
          externalRecordId: input.externalRecordId,
          fetchedAt: new Date(input.fetchedAt),
          checksum: input.checksum,
          parserVersion: input.parserVersion,
          rawSnapshot: input.rawSnapshot
        })
        .onConflictDoNothing()
        .returning();
      if (record) {
        return { id: record.id, created: true };
      }
      const [existing] = await transaction
        .select()
        .from(trainingExerciseCatalogSourceRecords)
        .where(
          and(
            eq(trainingExerciseCatalogSourceRecords.sourceId, source.id),
            eq(
              trainingExerciseCatalogSourceRecords.externalRecordId,
              input.externalRecordId
            )
          )
        )
        .limit(1);
      if (!existing) {
        throw new Error("Exercise source-record conflict did not resolve");
      }
      return { id: existing.id, created: false };
    });
  }

  private async insertExercise(
    transaction: DatabaseTransaction,
    personId: string,
    input: CreateExercise
  ): Promise<ResolvedExercise> {
    const [exercise] = await transaction
      .insert(trainingExercises)
      .values({
        visibility: input.visibility,
        ownerPersonId: catalogOwner(personId, input.visibility)
      })
      .returning();
    if (!exercise) {
      throw new Error("Exercise insert failed");
    }
    const [version] = await transaction
      .insert(trainingExerciseVersions)
      .values({
        exerciseId: exercise.id,
        version: 1,
        name: input.name,
        category: input.category,
        movementPattern: input.movementPattern,
        equipment: input.equipment,
        instructions: input.instructions,
        note: input.note
      })
      .returning();
    if (!version) {
      throw new Error("ExerciseVersion insert failed");
    }
    await transaction
      .update(trainingExercises)
      .set({ currentVersionId: version.id })
      .where(eq(trainingExercises.id, exercise.id));
    return { exercise, version };
  }

  private async resolveConfirmedProgram(
    transaction: DatabaseTransaction,
    personId: string,
    input: SaveConfirmedTrainingProgram
  ): Promise<
    | { readonly status: "resolved"; readonly snapshot: ResolvedTrainingProgramSnapshot }
    | {
        readonly status: "needs_clarification";
        readonly ambiguities: Extract<
          SaveConfirmedTrainingProgramResult,
          { readonly outcome: "needs_clarification" }
        >["ambiguities"];
      }
  > {
    const catalog = await transaction
      .select({
        exercise: trainingExercises,
        version: trainingExerciseVersions,
        overlay: trainingExerciseOverlays
      })
      .from(trainingExercises)
      .innerJoin(
        trainingExerciseVersions,
        eq(trainingExercises.currentVersionId, trainingExerciseVersions.id)
      )
      .leftJoin(
        trainingExerciseOverlays,
        and(
          eq(trainingExerciseOverlays.exerciseId, trainingExercises.id),
          eq(trainingExerciseOverlays.personId, personId)
        )
      )
      .where(
        or(
          eq(trainingExercises.visibility, "shared"),
          eq(trainingExercises.ownerPersonId, personId)
        )
      );
    const availableCatalog = catalog.filter(
      ({ overlay }) => overlay === null || overlay.available
    );
    const resolvedDescriptors = new Map<string, ResolvedExercise>();
    const missingDescriptors = new Map<string, ConfirmedExerciseDescriptor>();
    const ambiguities = new Map<
      string,
      Extract<
        SaveConfirmedTrainingProgramResult,
        { readonly outcome: "needs_clarification" }
      >["ambiguities"][number]
    >();

    for (const workout of input.workouts) {
      for (const prescription of workout.prescriptions) {
        if (!("exercise" in prescription)) {
          continue;
        }
        const key = descriptorKey(prescription.exercise);
        if (
          resolvedDescriptors.has(key) ||
          missingDescriptors.has(key) ||
          ambiguities.has(key)
        ) {
          continue;
        }
        const candidates = availableCatalog.filter(({ version, overlay }) =>
          descriptorMatches(prescription.exercise, version, overlay?.alias ?? null)
        );
        if (candidates.length === 1) {
          const candidate = candidates[0];
          if (!candidate) {
            throw new Error("Resolved ExerciseVersion was lost");
          }
          resolvedDescriptors.set(key, {
            exercise: candidate.exercise,
            version: candidate.version
          });
        } else if (candidates.length > 1) {
          ambiguities.set(key, {
            requestedName: prescription.exercise.name,
            candidates: candidates.map(({ exercise, version }) => ({
              exerciseId: exercise.id,
              exerciseVersionId: version.id,
              name: version.name,
              category: version.category,
              movementPattern: version.movementPattern,
              equipment: version.equipment
            }))
          });
        } else {
          missingDescriptors.set(key, prescription.exercise);
        }
      }
    }

    const resolvedIds = new Map<string, ResolvedExercise>();
    for (const workout of input.workouts) {
      for (const prescription of workout.prescriptions) {
        if ("exerciseVersionId" in prescription) {
          if (!resolvedIds.has(prescription.exerciseVersionId)) {
            const resolved = await this.resolveExerciseVersion(
              transaction,
              personId,
              prescription.exerciseVersionId
            );
            if (!resolved) {
              throw new NotFoundError("Training ExerciseVersion was not found");
            }
            resolvedIds.set(prescription.exerciseVersionId, resolved);
          }
        }
      }
    }
    if (ambiguities.size > 0) {
      return {
        status: "needs_clarification",
        ambiguities: [...ambiguities.values()]
      };
    }
    for (const [key, descriptor] of missingDescriptors) {
      resolvedDescriptors.set(
        key,
        await this.insertExercise(transaction, personId, {
          visibility: "private",
          ...descriptor
        })
      );
    }

    return {
      status: "resolved",
      snapshot: {
        name: input.name,
        note: input.note,
        cadence: input.cadence ?? null,
        workouts: input.workouts.map((workout) => ({
          name: workout.name,
          prescriptions: workout.prescriptions.map((prescription) => {
            const resolved = "exerciseVersionId" in prescription
              ? resolvedIds.get(prescription.exerciseVersionId)
              : resolvedDescriptors.get(descriptorKey(prescription.exercise));
            if (!resolved) {
              throw new Error("Resolved ExerciseVersion was lost");
            }
            return {
              exerciseVersionId: resolved.version.id,
              loadBasis: prescription.loadBasis,
              targetWeightKg: prescription.targetWeightKg,
              targetSets: prescription.targetSets,
              targetRepsMin: prescription.targetRepsMin,
              targetRepsMax: prescription.targetRepsMax,
              targetRir: prescription.targetRir,
              progressionIncrementKg: prescription.progressionIncrementKg,
              note: prescription.note
            };
          })
        }))
      }
    };
  }

  private async insertProgramVersionContents(
    transaction: DatabaseTransaction,
    personId: string,
    programId: string,
    versionNumber: number,
    input: ProgramVersionInput
  ): Promise<TrainingProgramVersionRow> {
    validateTrainingProgramVersion(input);
    const resolved = new Map<
      string,
      { exercise: TrainingExerciseRow; version: TrainingExerciseVersionRow }
    >();
    for (const workout of input.workouts) {
      for (const prescription of workout.prescriptions) {
        if (!resolved.has(prescription.exerciseVersionId)) {
          const exercise = await this.resolveExerciseVersion(
            transaction,
            personId,
            prescription.exerciseVersionId
          );
          if (!exercise) {
            throw new NotFoundError("Training ExerciseVersion was not found");
          }
          resolved.set(prescription.exerciseVersionId, exercise);
        }
      }
    }

    const [version] = await transaction
      .insert(trainingProgramVersions)
      .values({
        programId,
        personId,
        version: versionNumber,
        name: input.name,
        note: input.note
      })
      .returning();
    if (!version) {
      throw new Error("TrainingProgramVersion insert failed");
    }

    for (const [workoutIndex, workout] of input.workouts.entries()) {
      const [workoutRow] = await transaction
        .insert(trainingProgramWorkouts)
        .values({
          programVersionId: version.id,
          position: workoutIndex + 1,
          name: workout.name
        })
        .returning();
      if (!workoutRow) {
        throw new Error("TrainingProgram workout insert failed");
      }
      await transaction.insert(trainingProgramPrescriptions).values(
        workout.prescriptions.map((prescription, index) => {
          const exercise = resolved.get(prescription.exerciseVersionId);
          if (!exercise) {
            throw new Error("Resolved ExerciseVersion was lost");
          }
          return {
            workoutId: workoutRow.id,
            position: index + 1,
            exerciseId: exercise.exercise.id,
            exerciseVersionId: prescription.exerciseVersionId,
            loadBasis: prescription.loadBasis,
            targetWeightKg:
              prescription.targetWeightKg === null
                ? null
                : prescription.targetWeightKg.toFixed(3),
            targetSets: prescription.targetSets,
            targetRepsMin: prescription.targetRepsMin,
            targetRepsMax: prescription.targetRepsMax,
            targetRir:
              prescription.targetRir === null
                ? null
                : prescription.targetRir.toFixed(1),
            progressionIncrementKg:
              prescription.progressionIncrementKg === null
                ? null
                : prescription.progressionIncrementKg.toFixed(3),
            note: prescription.note
          };
        })
      );
    }
    const cadence = input.cadence ?? null;
    if (cadence !== null) {
      const cardio = cadence.lightCardio;
      await transaction.insert(trainingProgramCadences).values({
        programVersionId: version.id,
        kind: cadence.kind,
        strengthSessionsPerWeek: cadence.strengthSessionsPerWeek,
        cardioSessionsPerWeek: cardio?.sessionsPerWeek ?? null,
        cardioDurationSeconds: cardio?.durationSeconds ?? null,
        cardioHeartRateMin: cardio?.targetAverageHeartRateMin ?? null,
        cardioHeartRateMax: cardio?.targetAverageHeartRateMax ?? null,
        cardioWarmupSeconds: cardio?.warmupSeconds ?? null,
        cardioWorkSeconds: cardio?.workSeconds ?? null,
        cardioCooldownSeconds: cardio?.cooldownSeconds ?? null
      });
      await transaction.insert(trainingProgramCadenceWorkouts).values(
        cadence.workoutSequence.map((workoutPosition, index) => ({
          programVersionId: version.id,
          sequencePosition: index + 1,
          workoutPosition
        }))
      );
    }
    return version;
  }

  private async readProgramVersion(
    transaction: DatabaseTransaction,
    personId: string,
    versionId: string
  ): Promise<TrainingProgramVersion | null> {
    const [version] = await transaction
      .select()
      .from(trainingProgramVersions)
      .where(
        and(
          eq(trainingProgramVersions.id, versionId),
          eq(trainingProgramVersions.personId, personId)
        )
      )
      .limit(1);
    if (!version) {
      return null;
    }
    const [cadenceRow] = await transaction
      .select()
      .from(trainingProgramCadences)
      .where(eq(trainingProgramCadences.programVersionId, version.id))
      .limit(1);
    const cadenceSequence = cadenceRow
      ? await transaction
          .select()
          .from(trainingProgramCadenceWorkouts)
          .where(eq(trainingProgramCadenceWorkouts.programVersionId, version.id))
          .orderBy(asc(trainingProgramCadenceWorkouts.sequencePosition))
      : [];
    const workouts = await transaction
      .select()
      .from(trainingProgramWorkouts)
      .where(eq(trainingProgramWorkouts.programVersionId, version.id))
      .orderBy(asc(trainingProgramWorkouts.position));
    const publicWorkouts = [];
    for (const workout of workouts) {
      const rows = await transaction
        .select({
          prescription: trainingProgramPrescriptions,
          exerciseVersion: trainingExerciseVersions
        })
        .from(trainingProgramPrescriptions)
        .innerJoin(
          trainingExerciseVersions,
          eq(
            trainingProgramPrescriptions.exerciseVersionId,
            trainingExerciseVersions.id
          )
        )
        .where(eq(trainingProgramPrescriptions.workoutId, workout.id))
        .orderBy(asc(trainingProgramPrescriptions.position));
      publicWorkouts.push({
        position: workout.position,
        name: workout.name,
        prescriptions: rows.map(({ prescription, exerciseVersion }) => ({
          position: prescription.position,
          exerciseId: prescription.exerciseId,
          exerciseVersionId: prescription.exerciseVersionId,
          exerciseLabel: exerciseVersion.name,
          loadBasis: prescription.loadBasis,
          targetWeightKg: numberOrNull(prescription.targetWeightKg),
          targetSets: prescription.targetSets,
          targetRepsMin: prescription.targetRepsMin,
          targetRepsMax: prescription.targetRepsMax,
          targetRir: numberOrNull(prescription.targetRir),
          progressionIncrementKg: numberOrNull(
            prescription.progressionIncrementKg
          ),
          note: prescription.note
        }))
      });
    }
    return {
      id: version.id,
      version: version.version,
      name: version.name,
      note: version.note,
      cadence: cadenceRow
        ? {
            kind: "rolling_weekly",
            strengthSessionsPerWeek: cadenceRow.strengthSessionsPerWeek,
            workoutSequence: cadenceSequence.map((entry) => entry.workoutPosition),
            lightCardio: cadenceRow.cardioSessionsPerWeek === null
              ? null
              : {
                  sessionsPerWeek: cadenceRow.cardioSessionsPerWeek,
                  durationSeconds: cadenceRow.cardioDurationSeconds!,
                  targetAverageHeartRateMin: cadenceRow.cardioHeartRateMin!,
                  targetAverageHeartRateMax: cadenceRow.cardioHeartRateMax!,
                  warmupSeconds: cadenceRow.cardioWarmupSeconds!,
                  workSeconds: cadenceRow.cardioWorkSeconds!,
                  cooldownSeconds: cadenceRow.cardioCooldownSeconds!
                }
          }
        : null,
      workouts: publicWorkouts,
      createdAt: version.createdAt.toISOString()
    };
  }

  private async serializeProgram(
    transaction: DatabaseTransaction,
    program: TrainingProgramRow
  ): Promise<TrainingProgram> {
    if (!program.currentVersionId) {
      throw new Error("TrainingProgram has no current version");
    }
    const currentVersion = await this.readProgramVersion(
      transaction,
      program.personId,
      program.currentVersionId
    );
    if (!currentVersion) {
      throw new Error("TrainingProgram current version was not found");
    }
    const activeVersion = program.activeVersionId
      ? await this.readProgramVersion(
          transaction,
          program.personId,
          program.activeVersionId
        )
      : null;
    if (program.activeVersionId && !activeVersion) {
      throw new Error("TrainingProgram active version was not found");
    }
    return {
      id: program.id,
      personId: program.personId,
      lockVersion: program.lockVersion,
      activeVersionId: program.activeVersionId,
      activeVersion,
      createdAt: program.createdAt.toISOString(),
      currentVersion
    };
  }

  private async readProgram(
    transaction: DatabaseTransaction,
    personId: string,
    id: string
  ): Promise<TrainingProgram | null> {
    const [program] = await transaction
      .select()
      .from(trainingPrograms)
      .where(
        and(
          eq(trainingPrograms.id, id),
          eq(trainingPrograms.personId, personId)
        )
      )
      .limit(1);
    return program ? this.serializeProgram(transaction, program) : null;
  }

  public async createProgram(
    personId: string,
    input: CreateTrainingProgram
  ): Promise<TrainingProgram> {
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, personId);
      const [program] = await transaction
        .insert(trainingPrograms)
        .values({ personId })
        .returning();
      if (!program) {
        throw new Error("TrainingProgram insert failed");
      }
      const version = await this.insertProgramVersionContents(
        transaction,
        personId,
        program.id,
        1,
        input
      );
      const [updated] = await transaction
        .update(trainingPrograms)
        .set({ currentVersionId: version.id })
        .where(eq(trainingPrograms.id, program.id))
        .returning();
      if (!updated) {
        throw new Error("TrainingProgram current version update failed");
      }
      return this.serializeProgram(transaction, updated);
    });
  }

  public async appendProgramVersion(
    personId: string,
    id: string,
    input: CreateTrainingProgramVersion
  ): Promise<TrainingProgram> {
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, personId);
      const current = await this.readProgram(transaction, personId, id);
      if (!current) {
        throw new NotFoundError("TrainingProgram was not found");
      }
      if (current.lockVersion !== input.expectedLockVersion) {
        throw new ConflictError("TrainingProgram changed concurrently");
      }
      const version = await this.insertProgramVersionContents(
        transaction,
        personId,
        id,
        current.currentVersion.version + 1,
        input
      );
      const [updated] = await transaction
        .update(trainingPrograms)
        .set({
          currentVersionId: version.id,
          lockVersion: current.lockVersion + 1
        })
        .where(
          and(
            eq(trainingPrograms.id, id),
            eq(trainingPrograms.personId, personId),
            eq(trainingPrograms.lockVersion, current.lockVersion)
          )
        )
        .returning();
      if (!updated) {
        throw new ConflictError("TrainingProgram changed concurrently");
      }
      return this.serializeProgram(transaction, updated);
    });
  }

  public async activateProgramVersion(
    personId: string,
    id: string,
    versionId: string,
    input: ActivateTrainingProgramVersion
  ): Promise<TrainingProgram> {
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, personId);
      const current = await this.readProgram(transaction, personId, id);
      if (!current) {
        throw new NotFoundError("TrainingProgram was not found");
      }
      if (current.lockVersion !== input.expectedLockVersion) {
        throw new ConflictError("TrainingProgram changed concurrently");
      }
      const version = await this.readProgramVersion(
        transaction,
        personId,
        versionId
      );
      if (!version) {
        throw new NotFoundError("TrainingProgramVersion was not found");
      }
      const [belongs] = await transaction
        .select({ id: trainingProgramVersions.id })
        .from(trainingProgramVersions)
        .where(
          and(
            eq(trainingProgramVersions.id, versionId),
            eq(trainingProgramVersions.programId, id),
            eq(trainingProgramVersions.personId, personId)
          )
        )
        .limit(1);
      if (!belongs) {
        throw new NotFoundError("TrainingProgramVersion was not found");
      }
      await transaction
        .update(trainingPrograms)
        .set({
          activeVersionId: null,
          lockVersion: sql`${trainingPrograms.lockVersion} + 1`
        })
        .where(
          and(
            eq(trainingPrograms.personId, personId),
            sql`${trainingPrograms.id} <> ${id}`,
            sql`${trainingPrograms.activeVersionId} IS NOT NULL`
          )
        );
      const [updated] = await transaction
        .update(trainingPrograms)
        .set({
          activeVersionId: versionId,
          lockVersion: current.lockVersion + 1
        })
        .where(
          and(
            eq(trainingPrograms.id, id),
            eq(trainingPrograms.personId, personId),
            eq(trainingPrograms.lockVersion, current.lockVersion)
          )
        )
        .returning();
      if (!updated) {
        throw new ConflictError("TrainingProgram changed concurrently");
      }
      return this.serializeProgram(transaction, updated);
    });
  }

  public async saveConfirmedProgram(
    personId: string,
    input: SaveConfirmedTrainingProgram
  ): Promise<SaveConfirmedTrainingProgramResult> {
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, personId);
      validateTrainingProgramVersion(input);
      const [activeRow] = await transaction
        .select()
        .from(trainingPrograms)
        .where(
          and(
            eq(trainingPrograms.personId, personId),
            sql`${trainingPrograms.activeVersionId} IS NOT NULL`
          )
        )
        .limit(1);
      const active = activeRow
        ? await this.serializeProgram(transaction, activeRow)
        : null;
      const resolution = await this.resolveConfirmedProgram(
        transaction,
        personId,
        input
      );
      if (resolution.status === "needs_clarification") {
        return {
          outcome: "needs_clarification",
          program: null,
          ambiguities: resolution.ambiguities
        };
      }
      const snapshot = resolution.snapshot;

      if (input.newProgramId !== undefined) {
        if (input.expectedActiveVersionId === undefined) {
          throw new ConflictError("New program requires an exact active version expectation");
        }
        const existing = await this.readProgram(transaction, personId, input.newProgramId);
        if (existing) {
          const [first] = await transaction.select().from(trainingProgramVersions).where(and(
            eq(trainingProgramVersions.programId, existing.id), eq(trainingProgramVersions.personId, personId),
            eq(trainingProgramVersions.version, 1)
          ));
          const original = first ? await this.readProgramVersion(transaction, personId, first.id) : null;
          if (!original || !trainingProgramSnapshotMatches(original, snapshot)) {
            throw new ConflictError("New program identity was already used for different contents");
          }
          return { outcome: "unchanged", program: existing };
        }
        if ((active?.id ?? null) !== input.expectedActiveProgramId ||
            (active?.lockVersion ?? null) !== input.expectedLockVersion ||
            (active?.activeVersionId ?? null) !== input.expectedActiveVersionId) {
          throw new ConflictError("Active TrainingProgram changed concurrently");
        }
        // Identity is the durable retry key; it is never reused for another program.
        const [created] = await transaction.insert(trainingPrograms)
          .values({ id: input.newProgramId, personId }).onConflictDoNothing().returning();
        if (!created) throw new ConflictError("New program identity is unavailable");
        const version = await this.insertProgramVersionContents(transaction, personId, created.id, 1, snapshot);
        if (active) await transaction.update(trainingPrograms).set({ activeVersionId: null,
          lockVersion: active.lockVersion + 1 }).where(and(eq(trainingPrograms.id, active.id), eq(trainingPrograms.personId, personId)));
        const [activated] = await transaction.update(trainingPrograms).set({ currentVersionId: version.id,
          activeVersionId: version.id, lockVersion: 1 }).where(and(eq(trainingPrograms.id, created.id), eq(trainingPrograms.personId, personId))).returning();
        if (!activated) throw new Error("TrainingProgram activation failed");
        return { outcome: "created", program: await this.serializeProgram(transaction, activated) };
      }
      if (input.expectedActiveVersionId !== undefined &&
          (active?.activeVersionId ?? null) !== input.expectedActiveVersionId) {
        throw new ConflictError("Active TrainingProgram version changed concurrently");
      }
      if (
        active?.activeVersion &&
        trainingProgramSnapshotMatches(active.activeVersion, snapshot)
      ) {
        return { outcome: "unchanged", program: active };
      }

      if (!active) {
        if (
          input.expectedActiveProgramId !== null ||
          input.expectedLockVersion !== null
        ) {
          throw new ConflictError("Active TrainingProgram changed concurrently");
        }
        const [created] = await transaction
          .insert(trainingPrograms)
          .values({ personId })
          .returning();
        if (!created) {
          throw new Error("TrainingProgram insert failed");
        }
        const version = await this.insertProgramVersionContents(
          transaction,
          personId,
          created.id,
          1,
          snapshot
        );
        const [activated] = await transaction
          .update(trainingPrograms)
          .set({
            currentVersionId: version.id,
            activeVersionId: version.id,
            lockVersion: 1
          })
          .where(
            and(
              eq(trainingPrograms.id, created.id),
              eq(trainingPrograms.personId, personId),
              eq(trainingPrograms.lockVersion, 0)
            )
          )
          .returning();
        if (!activated) {
          throw new ConflictError("TrainingProgram changed concurrently");
        }
        return {
          outcome: "created",
          program: await this.serializeProgram(transaction, activated)
        };
      }

      if (
        input.expectedActiveProgramId !== active.id ||
        input.expectedLockVersion !== active.lockVersion
      ) {
        throw new ConflictError("Active TrainingProgram changed concurrently");
      }
      const version = await this.insertProgramVersionContents(
        transaction,
        personId,
        active.id,
        active.currentVersion.version + 1,
        snapshot
      );
      const [updated] = await transaction
        .update(trainingPrograms)
        .set({
          currentVersionId: version.id,
          activeVersionId: version.id,
          lockVersion: active.lockVersion + 1
        })
        .where(
          and(
            eq(trainingPrograms.id, active.id),
            eq(trainingPrograms.personId, personId),
            eq(trainingPrograms.lockVersion, active.lockVersion)
          )
        )
        .returning();
      if (!updated) {
        throw new ConflictError("TrainingProgram changed concurrently");
      }
      return {
        outcome: "updated",
        program: await this.serializeProgram(transaction, updated)
      };
    });
  }

  public async materializeProgramCadence(
    personId: string,
    input: MaterializeTrainingProgramCadence
  ): Promise<MaterializeTrainingProgramCadenceResult> {
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, personId);
      const [activeRow] = await transaction
        .select()
        .from(trainingPrograms)
        .where(
          and(
            eq(trainingPrograms.personId, personId),
            sql`${trainingPrograms.activeVersionId} IS NOT NULL`
          )
        )
        .limit(1);
      const active = activeRow
        ? await this.serializeProgram(transaction, activeRow)
        : null;
      if (
        !active?.activeVersion ||
        active.id !== input.expectedActiveProgramId ||
        active.activeVersionId !== input.expectedActiveVersionId ||
        active.lockVersion !== input.expectedLockVersion
      ) {
        throw new ConflictError("Active TrainingProgram changed concurrently");
      }

      const snapshot: CreateTrainingProgramVersion = {
        expectedLockVersion: active.lockVersion,
        name: active.activeVersion.name,
        note: active.activeVersion.note,
        cadence: input.cadence,
        workouts: active.activeVersion.workouts.map((workout) => ({
          name: workout.name,
          prescriptions: workout.prescriptions.map((prescription) => ({
            exerciseVersionId: prescription.exerciseVersionId,
            loadBasis: prescription.loadBasis,
            targetWeightKg: prescription.targetWeightKg,
            targetSets: prescription.targetSets,
            targetRepsMin: prescription.targetRepsMin,
            targetRepsMax: prescription.targetRepsMax,
            targetRir: prescription.targetRir,
            progressionIncrementKg: prescription.progressionIncrementKg,
            note: prescription.note
          }))
        }))
      };
      validateTrainingProgramVersion(snapshot);

      if (trainingProgramCadenceMatches(
        active.activeVersion.cadence,
        input.cadence
      )) {
        return { outcome: "unchanged", program: active };
      }

      const version = await this.insertProgramVersionContents(
        transaction,
        personId,
        active.id,
        active.currentVersion.version + 1,
        snapshot
      );
      const [updated] = await transaction
        .update(trainingPrograms)
        .set({
          currentVersionId: version.id,
          activeVersionId: version.id,
          lockVersion: active.lockVersion + 1
        })
        .where(
          and(
            eq(trainingPrograms.id, active.id),
            eq(trainingPrograms.personId, personId),
            eq(trainingPrograms.activeVersionId, input.expectedActiveVersionId),
            eq(trainingPrograms.lockVersion, active.lockVersion)
          )
        )
        .returning();
      if (!updated) {
        throw new ConflictError("TrainingProgram changed concurrently");
      }
      return {
        outcome: "updated",
        program: await this.serializeProgram(transaction, updated)
      };
    });
  }

  /** Completes an exact active snapshot, retaining versions and sessions; exact retries are harmless. */
  public async completeProgram(personId: string, input: CompleteTrainingProgram): Promise<TrainingProgram> {
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, personId);
      const current = await this.readProgram(transaction, personId, input.expectedActiveProgramId);
      if (!current) throw new NotFoundError("TrainingProgram was not found");
      if (current.activeVersionId === null && current.lockVersion === input.expectedLockVersion + 1) {
        const [ownedVersion] = await transaction.select({ id: trainingProgramVersions.id }).from(trainingProgramVersions).where(and(
          eq(trainingProgramVersions.id, input.expectedActiveVersionId), eq(trainingProgramVersions.programId, current.id),
          eq(trainingProgramVersions.personId, personId)
        ));
        // Desired-state replay proves inactivity, not the origin of a historical completion.
        if (ownedVersion) return current;
      }
      if (current.lockVersion !== input.expectedLockVersion || current.activeVersionId !== input.expectedActiveVersionId) {
        throw new ConflictError("Active TrainingProgram changed concurrently");
      }
      const [updated] = await transaction.update(trainingPrograms).set({ activeVersionId: null,
        lockVersion: current.lockVersion + 1 }).where(and(eq(trainingPrograms.id, current.id), eq(trainingPrograms.personId, personId))).returning();
      if (!updated) throw new ConflictError("TrainingProgram changed concurrently");
      return this.serializeProgram(transaction, updated);
    });
  }

  /** Lists Person-owned programs using an exclusive immutable UUID cursor, including inactive history. */
  public async listPrograms(personId: string, query: ListTrainingProgramsQuery): Promise<TrainingProgramList> {
    return this.database.db.transaction(async (transaction) => {
    const limit = query.limit ?? 20;
    const rows = await transaction.select().from(trainingPrograms).where(and(
      eq(trainingPrograms.personId, personId), query.afterId ? gt(trainingPrograms.id, query.afterId) : undefined
    )).orderBy(asc(trainingPrograms.id)).limit(limit + 1);
    const page = rows.slice(0, limit);
    const items: TrainingProgram[] = [];
    for (const row of page) items.push(await this.serializeProgram(transaction, row));
    return { items, nextAfterId: rows.length > limit ? page.at(-1)!.id : null };
    });
  }

  /** Reads one immutable version only when both program and version belong to this Person. */
  public async findProgramVersion(personId: string, programId: string, versionId: string): Promise<TrainingProgramVersion | null> {
    return this.database.db.transaction(async (transaction) => {
    const [row] = await transaction.select().from(trainingProgramVersions).where(and(
      eq(trainingProgramVersions.personId, personId), eq(trainingProgramVersions.programId, programId),
      eq(trainingProgramVersions.id, versionId)
    ));
    return row ? this.readProgramVersion(transaction, personId, row.id) : null;
    });
  }

  public findProgram(
    personId: string,
    id: string
  ): Promise<TrainingProgram | null> {
    return this.database.db.transaction((transaction) =>
      this.readProgram(transaction, personId, id)
    );
  }

  public async findActiveProgram(
    personId: string
  ): Promise<TrainingProgram | null> {
    return this.database.db.transaction(async (transaction) => {
      const [program] = await transaction
        .select()
        .from(trainingPrograms)
        .where(
          and(
            eq(trainingPrograms.personId, personId),
            sql`${trainingPrograms.activeVersionId} IS NOT NULL`
          )
        )
        .limit(1);
      return program ? this.serializeProgram(transaction, program) : null;
    });
  }

  private async resolveSessionExercises(
    transaction: DatabaseTransaction,
    personId: string,
    exercises: (CreateWorkoutSession | CreateWorkoutSessionV2)["exercises"]
  ) {
    const result = [];
    for (const input of exercises) {
      const resolved = input.exerciseVersionId == null ? null : await this.resolveExerciseVersion(
        transaction, personId, input.exerciseVersionId
      );
      if (input.exerciseVersionId != null && !resolved) {
        throw new NotFoundError("Training ExerciseVersion was not found");
      }
      if (resolved && "exerciseLabel" in input &&
          input.exerciseLabel.normalize("NFKC").trim().toLocaleLowerCase() !==
          resolved.version.name.normalize("NFKC").trim().toLocaleLowerCase()) {
        throw new ConflictError("Reported exercise label does not match the supplied ExerciseVersion");
      }
      result.push({ input, exercise: resolved?.exercise ?? null, version: resolved?.version ?? null });
    }
    return result;
  }

  private async insertSession(
    transaction: DatabaseTransaction,
    personId: string,
    input: CreateWorkoutSession | CorrectWorkoutSession | CreateWorkoutSessionV2 | CorrectWorkoutSessionV2,
    supersedesId: string | null,
    correctionReason: string | null
  ): Promise<{ row: WorkoutSessionRow; created: boolean }> {
    await lockPerson(transaction, personId);
    if (input.programWorkoutPosition != null && input.programVersionId == null) {
      throw new NotFoundError("TrainingProgramVersion is required for a program workout position");
    }
    if (input.programVersionId) {
      const [version] = await transaction
        .select({ id: trainingProgramVersions.id })
        .from(trainingProgramVersions)
        .where(
          and(
            eq(trainingProgramVersions.id, input.programVersionId),
            eq(trainingProgramVersions.personId, personId)
          )
        )
        .limit(1);
      if (!version) {
        throw new NotFoundError("TrainingProgramVersion was not found");
      }
      if (input.programWorkoutPosition != null) {
        const [workout] = await transaction
          .select({ id: trainingProgramWorkouts.id })
          .from(trainingProgramWorkouts)
          .where(and(
            eq(trainingProgramWorkouts.programVersionId, input.programVersionId),
            eq(trainingProgramWorkouts.position, input.programWorkoutPosition)
          ))
          .limit(1);
        if (!workout) {
          throw new NotFoundError("TrainingProgram workout was not found");
        }
      }
    }
    if (input.externalActivityId != null) {
      const successor = alias(integrationActivityFacts, "linked_activity_successor");
      const [activity] = await transaction
        .select({ id: integrationActivityFacts.id })
        .from(integrationActivityFacts)
        .where(and(
          eq(integrationActivityFacts.id, input.externalActivityId),
          eq(integrationActivityFacts.personId, personId),
          notExists(transaction.select({ id: successor.id }).from(successor).where(eq(successor.supersedesId, integrationActivityFacts.id)))
        ))
        .limit(1);
      if (!activity) {
        throw new NotFoundError("Current external activity was not found");
      }
      const sessionSuccessor = alias(workoutSessions, "linked_session_successor");
      const [alreadyLinked] = await transaction
        .select({ id: workoutSessions.id })
        .from(workoutSessions)
        .innerJoin(
          trainingWorkoutSessionActivityLinks,
          eq(trainingWorkoutSessionActivityLinks.sessionId, workoutSessions.id)
        )
        .where(and(
          eq(workoutSessions.personId, personId),
          eq(trainingWorkoutSessionActivityLinks.externalActivityId, input.externalActivityId),
          supersedesId === null ? undefined : ne(workoutSessions.id, supersedesId),
          notExists(transaction.select({ id: sessionSuccessor.id }).from(sessionSuccessor).where(eq(sessionSuccessor.supersedesId, workoutSessions.id)))
        ))
        .limit(1);
      if (alreadyLinked) {
        throw new ConflictError("External activity is already linked to a current WorkoutSession");
      }
    }
    const resolvedExercises = await this.resolveSessionExercises(
      transaction,
      personId,
      input.exercises
    );
    const sourceReference = await ensureSourceReference(
      transaction,
      personId,
      input.sourceReference
    );
    const occurredAt = input.occurredAt == null ? null : new Date(input.occurredAt);
    const temporalPrecision = "temporalPrecision" in input ? input.temporalPrecision : "instant";
    const [session] = await transaction
      .insert(workoutSessions)
      .values({
        personId,
        occurredAt,
        temporalPrecision,
        localDate: temporalPrecision === "local_date" && "localDate" in input
          ? input.localDate! : deriveLocalDate(occurredAt!, input.timezone),
        completionState: "completionState" in input ? input.completionState : "completed",
        timezone: input.timezone,
        programVersionId: input.programVersionId ?? null,
        programWorkoutPosition: input.programWorkoutPosition ?? null,
        venueLabel: input.venueLabel ?? null,
        workoutName: input.workoutName,
        feeling: input.feeling ?? null,
        note: input.note ?? null,
        source: input.sourceReference.channel,
        sourceReferenceId: sourceReference.row.id,
        dedupeKey: input.dedupeKey,
        confidence:
          input.confidence == null ? null : input.confidence.toFixed(3),
        supersedesId,
        correctionReason
      })
      .onConflictDoNothing()
      .returning();
    if (!session) {
      await discardUnusedSourceReference(transaction, sourceReference);
      const [existing] = await transaction
        .select()
        .from(workoutSessions)
        .where(
          and(
            eq(workoutSessions.personId, personId),
            eq(workoutSessions.source, input.sourceReference.channel),
            eq(workoutSessions.dedupeKey, input.dedupeKey)
          )
        )
        .limit(1);
      if (!existing) {
        throw new Error("WorkoutSession conflict did not resolve");
      }
      return { row: existing, created: false };
    }
    if (input.externalActivityId != null) {
      await transaction.insert(trainingWorkoutSessionActivityLinks).values({
        sessionId: session.id,
        personId,
        externalActivityId: input.externalActivityId
      });
    }
    for (const [exerciseIndex, resolved] of resolvedExercises.entries()) {
      const [performed] = await transaction
        .insert(performedExercises)
        .values({
          sessionId: session.id,
          position: exerciseIndex + 1,
          exerciseId: resolved.exercise?.id ?? null,
          exerciseVersionId: resolved.version?.id ?? null,
          exerciseLabel: "exerciseLabel" in resolved.input ? resolved.input.exerciseLabel : resolved.version!.name,
          loadBasis: resolved.input.loadBasis ?? null,
          feeling: resolved.input.feeling ?? null,
          note: resolved.input.note ?? null
        })
        .returning();
      if (!performed) {
        throw new Error("PerformedExercise insert failed");
      }
      if (resolved.input.sets.length > 0) await transaction.insert(performedSets).values(
        resolved.input.sets.map((set, index) => ({
          performedExerciseId: performed.id,
          position: index + 1,
          weightKg: set.weightKg == null ? null : set.weightKg.toFixed(3),
          reps: set.reps ?? null,
          durationSeconds: set.durationSeconds ?? null,
          distanceMeters:
            set.distanceMeters == null ? null : set.distanceMeters.toFixed(3),
          rir: set.rir == null ? null : set.rir.toFixed(1)
        }))
      );
    }
    return { row: session, created: true };
  }

  private async currentSessionActivity(transaction: DatabaseTransaction, session: WorkoutSessionRow) {
    const currentLink = await transaction.execute<{
      id: string;
      occurred_at: Date | string;
      source_provider: string;
      garmin_attributed: boolean;
      match_policy_version: string | null;
    }>(sql`
      with recursive linked_activity as (
        select activity.id, activity.occurred_at, activity.source_provider, activity.garmin_attributed,
               link.match_policy_version
          from training_workout_session_activity_links link
          join integration_activity_facts activity on activity.id = link.external_activity_id
         where link.session_id = ${session.id} and link.person_id = ${session.personId}
           and activity.person_id = ${session.personId}
        union all
        select successor.id, successor.occurred_at, successor.source_provider, successor.garmin_attributed,
               parent.match_policy_version
          from integration_activity_facts successor
          join linked_activity parent on successor.supersedes_id = parent.id
         where successor.person_id = ${session.personId}
      )
      select linked_activity.* from linked_activity
       where not exists (
         select 1 from integration_activity_facts successor
          where successor.supersedes_id = linked_activity.id
       )
      limit 1
    `);
    return currentLink.rows[0];
  }

  private async serializeSession(
    transaction: DatabaseTransaction,
    session: WorkoutSessionRow,
    sourceReference?: SourceReferenceRow
  ): Promise<WorkoutSession> {
    const source =
      sourceReference ??
      (
        await transaction
          .select()
          .from(sourceReferences)
          .where(eq(sourceReferences.id, session.sourceReferenceId))
          .limit(1)
      )[0];
    if (!source) {
      throw new Error("WorkoutSession SourceReference was not found");
    }
    const linked = await this.currentSessionActivity(transaction, session);
    const exercises = await transaction
      .select()
      .from(performedExercises)
      .where(eq(performedExercises.sessionId, session.id))
      .orderBy(asc(performedExercises.position));
    const publicExercises = [];
    for (const exercise of exercises) {
      const sets = await transaction
        .select()
        .from(performedSets)
        .where(eq(performedSets.performedExerciseId, exercise.id))
        .orderBy(asc(performedSets.position));
      publicExercises.push({
        id: exercise.id,
        position: exercise.position,
        exerciseId: exercise.exerciseId,
        exerciseVersionId: exercise.exerciseVersionId,
        exerciseLabel: exercise.exerciseLabel,
        loadBasis: exercise.loadBasis,
        feeling: exercise.feeling,
        note: exercise.note,
        sets: sets.map((set) => ({
          id: set.id,
          position: set.position,
          weightKg: numberOrNull(set.weightKg),
          reps: set.reps ?? null,
          durationSeconds: set.durationSeconds,
          distanceMeters: numberOrNull(set.distanceMeters),
          rir: numberOrNull(set.rir)
        }))
      });
    }
    const occurredAt = session.occurredAt?.toISOString() ?? null;
    let effectiveStart: WorkoutSession["effectiveStart"];
    if (linked && (linked.garmin_attributed || linked.source_provider === "garmin_personal")) {
      effectiveStart = { occurredAt: new Date(linked.occurred_at).toISOString(), basis: "garmin" };
    } else if (occurredAt !== null) {
      const estimated = source.externalSystem === "mcp_start_report:v1" && source.occurredAt?.toISOString() === occurredAt;
      effectiveStart = { occurredAt, basis: estimated ? "first_report" : "reported" };
    } else if (source.externalSystem === WORKOUT_FIRST_REPORT_SOURCE && source.occurredAt &&
        deriveLocalDate(source.occurredAt, session.timezone) === session.localDate) {
      effectiveStart = { occurredAt: source.occurredAt.toISOString(), basis: "first_report" };
    }
    return {
      id: session.id,
      personId: session.personId,
      occurredAt,
      temporalPrecision: session.temporalPrecision,
      localDate: session.localDate,
      timezone: session.timezone,
      programVersionId: session.programVersionId,
      programWorkoutPosition: session.programWorkoutPosition,
      venueLabel: session.venueLabel,
      externalActivityId: linked?.id ?? null,
      workoutName: session.workoutName,
      completionState: session.completionState as "in_progress" | "completed",
      ...(effectiveStart ? { effectiveStart } : {}),
      feeling: session.feeling,
      note: session.note,
      exercises: publicExercises,
      sourceReference: toSourceReference(source),
      dedupeKey: session.dedupeKey,
      confidence: numberOrNull(session.confidence),
      supersedesId: session.supersedesId,
      correctionReason: session.correctionReason,
      createdAt: session.createdAt.toISOString()
    };
  }

  public async createWorkoutSession(
    personId: string,
    input: CreateWorkoutSession | CreateWorkoutSessionV2
  ): Promise<CreateWorkoutSessionResult> {
    return this.database.db.transaction(async (transaction) => {
      const result = await this.insertSession(
        transaction,
        personId,
        input,
        null,
        null
      );
      if (result.created) {
        await this.reconcileActivityLinksForDate(transaction, personId, result.row.localDate);
      }
      return {
        created: result.created,
        session: await this.serializeSession(transaction, result.row)
      };
    });
  }

  public async correctWorkoutSession(
    personId: string,
    id: string,
    input: CorrectWorkoutSession | CorrectWorkoutSessionV2
  ): Promise<CreateWorkoutSessionResult> {
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, personId);
      const [original] = await transaction
        .select()
        .from(workoutSessions)
        .where(
          and(
            eq(workoutSessions.id, id),
            eq(workoutSessions.personId, personId)
          )
        )
        .limit(1);
      if (!original) {
        throw new NotFoundError("WorkoutSession was not found");
      }
      const [replacement] = await transaction
        .select({ id: workoutSessions.id })
        .from(workoutSessions)
        .where(eq(workoutSessions.supersedesId, id))
        .limit(1);
      if (replacement) {
        const [deduplicated] = await transaction
          .select()
          .from(workoutSessions)
          .where(
            and(
              eq(workoutSessions.personId, personId),
              eq(workoutSessions.source, input.sourceReference.channel),
              eq(workoutSessions.dedupeKey, input.dedupeKey)
            )
          )
          .limit(1);
        if (deduplicated?.supersedesId === id) {
          return {
            created: false,
            session: await this.serializeSession(transaction, deduplicated)
          };
        }
        throw new ConflictError("WorkoutSession was already superseded");
      }
      if (input.sourceReference.channel === "manual" && input.sourceReference.externalSystem === null &&
          original.source === "manual") {
        const source = await transaction.query.sourceReferences.findFirst({
          where: eq(sourceReferences.id, original.sourceReferenceId)
        });
        if (source && (source.externalSystem === WORKOUT_FIRST_REPORT_SOURCE || source.externalSystem === "mcp_start_report:v1")) {
          input = { ...input, sourceReference: {
            channel: "manual", externalSystem: source.externalSystem, externalRecordId: source.externalRecordId,
            occurredAt: source.occurredAt?.toISOString() ?? null
          } };
        }
      }
      if (input.externalActivityId !== null) {
        const linked = await this.currentSessionActivity(transaction, original);
        if (linked && (input.externalActivityId === undefined || input.externalActivityId === linked.id)) {
          input = { ...input, externalActivityId: linked.match_policy_version === null ? linked.id : null };
        }
      }
      const result = await this.insertSession(
        transaction,
        personId,
        input,
        id,
        input.correctionReason
      );
      if (!result.created && result.row.supersedesId !== id) {
        throw new ConflictError("dedupeKey belongs to another WorkoutSession");
      }
      if (result.created) {
        await transaction.delete(trainingWorkoutSessionActivityLinks).where(and(
          eq(trainingWorkoutSessionActivityLinks.sessionId, id),
          sql`${trainingWorkoutSessionActivityLinks.matchPolicyVersion} IS NOT NULL`
        ));
        await this.reconcileActivityLinksForDate(transaction, personId, original.localDate);
        if (result.row.localDate !== original.localDate) {
          await this.reconcileActivityLinksForDate(transaction, personId, result.row.localDate);
        }
      }
      return {
        created: result.created,
        session: await this.serializeSession(transaction, result.row)
      };
    });
  }

  public async findWorkoutSession(
    personId: string,
    id: string
  ): Promise<WorkoutSession | null> {
    return this.database.db.transaction(async (transaction) => {
      const [row] = await transaction
        .select()
        .from(workoutSessions)
        .where(
          and(
            eq(workoutSessions.id, id),
            eq(workoutSessions.personId, personId)
          )
        )
        .limit(1);
      return row ? this.serializeSession(transaction, row) : null;
    });
  }

  public async listWorkoutSessions(
    personId: string,
    limit: number,
    localDate?: string
  ): Promise<WorkoutSessionList> {
    return this.database.db.transaction(async (transaction) => {
      const conditions = [
        eq(workoutSessions.personId, personId),
        notExists(
          this.database.db
            .select({ id: replacementSession.id })
            .from(replacementSession)
            .where(eq(replacementSession.supersedesId, workoutSessions.id))
        )
      ];
      if (localDate) {
        conditions.push(eq(workoutSessions.localDate, localDate));
      }
      const recentDates = transaction.$with("recent_workout_dates").as(transaction
        .select({ localDate: workoutSessions.localDate })
        .from(workoutSessions)
        .where(and(...conditions))
        .orderBy(desc(workoutSessions.localDate))
        .limit(limit));
      // Include every session on the cutoff day before ordering by the resolved start.
      const rows = await transaction.with(recentDates)
        .select()
        .from(workoutSessions)
        .where(and(...conditions, gte(workoutSessions.localDate, sql`(select min(local_date) from recent_workout_dates)`)));
      const sessions = await Promise.all(rows.map((row) => this.serializeSession(transaction, row)));
      return {
        items: sessions.sort((left, right) =>
          right.localDate.localeCompare(left.localDate) ||
          (right.effectiveStart?.occurredAt ?? "").localeCompare(left.effectiveStart?.occurredAt ?? "") ||
          right.createdAt.localeCompare(left.createdAt) ||
          right.id.localeCompare(left.id)
        ).slice(0, limit)
      };
    });
  }

  public async listProgressionSessions(
    personId: string,
    programVersionId: string,
    workoutPosition: number,
    throughLocalDate: string
  ): Promise<readonly WorkoutSession[]> {
    return this.database.db.transaction(async (transaction) => {
      const successor = alias(workoutSessions, "progression_session_successor");
      const rows = await transaction.select().from(workoutSessions).where(and(
        eq(workoutSessions.personId, personId),
        eq(workoutSessions.programVersionId, programVersionId),
        eq(workoutSessions.completionState, "completed"),
        eq(workoutSessions.programWorkoutPosition, workoutPosition),
        lte(workoutSessions.localDate, throughLocalDate),
        or(isNull(workoutSessions.occurredAt), lte(workoutSessions.occurredAt, new Date())),
        notExists(transaction.select({ id: successor.id }).from(successor)
          .where(eq(successor.supersedesId, workoutSessions.id)))
      )).orderBy(desc(workoutSessions.localDate), desc(workoutSessions.occurredAt), desc(workoutSessions.id)).limit(2);
      return Promise.all(rows.map((row) => this.serializeSession(transaction, row)));
    });
  }

  /** {@inheritDoc TrainingStore.listWorkoutSessionsForLocalDate} */
  public async listWorkoutSessionsForLocalDate(personId: string, localDate: string): Promise<readonly WorkoutSession[]> {
    return this.database.db.transaction(async (transaction) => {
      const successor = alias(workoutSessions, "daily_workout_successor");
      const rows = await transaction.select().from(workoutSessions).where(and(
        eq(workoutSessions.personId, personId),
        eq(workoutSessions.localDate, localDate),
        notExists(transaction.select({ id: successor.id }).from(successor).where(eq(successor.supersedesId, workoutSessions.id)))
      )).orderBy(desc(workoutSessions.occurredAt), desc(workoutSessions.id));
      return Promise.all(rows.map((row) => this.serializeSession(transaction, row)));
    });
  }

  /** {@inheritDoc TrainingStore.readStrengthEvidence} */
  public async readStrengthEvidence(
    personId: string, programVersionIds: readonly string[], exerciseVersionIds: readonly string[]
  ): Promise<WorkoutStrengthEvidence> {
    const [positions, exercises] = await Promise.all([
      programVersionIds.length === 0 ? [] : this.database.db.selectDistinct({
        versionId: trainingProgramWorkouts.programVersionId,
        position: trainingProgramWorkouts.position
      }).from(trainingProgramWorkouts)
        .innerJoin(trainingProgramVersions, eq(trainingProgramVersions.id, trainingProgramWorkouts.programVersionId))
        .innerJoin(trainingProgramPrescriptions, eq(trainingProgramPrescriptions.workoutId, trainingProgramWorkouts.id))
        .innerJoin(trainingExerciseVersions, eq(trainingExerciseVersions.id, trainingProgramPrescriptions.exerciseVersionId))
        .where(and(eq(trainingProgramVersions.personId, personId),
          inArray(trainingProgramWorkouts.programVersionId, programVersionIds), eq(trainingExerciseVersions.category, "strength"))),
      exerciseVersionIds.length === 0 ? [] : this.database.db.select({
        id: trainingExerciseVersions.id, category: trainingExerciseVersions.category
      })
        .from(trainingExerciseVersions)
        .innerJoin(trainingExercises, eq(trainingExercises.id, trainingExerciseVersions.exerciseId))
        .where(and(inArray(trainingExerciseVersions.id, exerciseVersionIds),
          or(eq(trainingExercises.visibility, "shared"), eq(trainingExercises.ownerPersonId, personId))))
    ]);
    return {
      workoutPositions: new Set(positions.map(({ versionId, position }) => `${versionId}/${position}`)),
      exerciseVersionIds: new Set(exercises.filter(({ category }) => category === "strength").map(({ id }) => id)),
      nonStrengthExerciseVersionIds: new Set(exercises.filter(({ category }) => category !== null && category !== "strength").map(({ id }) => id))
    };
  }

  /** {@inheritDoc TrainingStore.listWorkoutSessionsForLocalDateRange} */
  public async listWorkoutSessionsForLocalDateRange(personId: string, from: string, to: string): Promise<readonly WorkoutSession[]> {
    return this.database.db.transaction(async (transaction) => {
      const successor = alias(workoutSessions, "range_workout_successor");
      const rows = await transaction.select({ session: workoutSessions }).from(workoutSessions)
        .innerJoin(sourceReferences, and(eq(workoutSessions.sourceReferenceId, sourceReferences.id), eq(workoutSessions.personId, sourceReferences.personId)))
        .where(and(
        eq(workoutSessions.personId, personId),
        gte(workoutSessions.localDate, from),
        lte(workoutSessions.localDate, to),
        isPersonContextEvidence(),
        notExists(transaction.select({ id: successor.id }).from(successor).where(eq(successor.supersedesId, workoutSessions.id)))
      )).orderBy(desc(workoutSessions.localDate), desc(workoutSessions.occurredAt), desc(workoutSessions.id));
      return Promise.all(rows.map((row) => this.serializeSession(transaction, row.session)));
    });
  }

  /** {@inheritDoc TrainingStore.getDataCoverage} */
  public async getDataCoverage(personId: string, from: string, to: string, asOf: string): Promise<DataCoverageEvidence> {
    const sessionSuccessor = alias(workoutSessions, "coverage_workout_successor");
    const activitySuccessor = alias(integrationActivityFacts, "coverage_activity_successor");
    const currentSessions = and(
      eq(workoutSessions.personId, personId),
      eq(workoutSessions.completionState, "completed"),
      isPersonContextEvidence(),
      lte(workoutSessions.localDate, asOf),
      notExists(this.database.db.select({ id: sessionSuccessor.id }).from(sessionSuccessor).where(eq(sessionSuccessor.supersedesId, workoutSessions.id)))
    );
    const currentActivities = and(
      eq(integrationActivityFacts.personId, personId),
      lte(integrationActivityFacts.localDate, asOf),
      notExists(this.database.db.select({ id: activitySuccessor.id }).from(activitySuccessor).where(eq(activitySuccessor.supersedesId, integrationActivityFacts.id)))
    );
    const [sessionBounds, activityBounds, sessionDays, activityDays] = await Promise.all([
      this.database.db.select({ firstDataDate: sql<string | null>`min(${workoutSessions.localDate})`, lastDataDate: sql<string | null>`max(${workoutSessions.localDate})` }).from(workoutSessions).innerJoin(sourceReferences, and(eq(workoutSessions.sourceReferenceId, sourceReferences.id), eq(workoutSessions.personId, sourceReferences.personId))).where(currentSessions),
      this.database.db.select({ firstDataDate: sql<string | null>`min(${integrationActivityFacts.localDate})`, lastDataDate: sql<string | null>`max(${integrationActivityFacts.localDate})` }).from(integrationActivityFacts).where(currentActivities),
      this.database.db.selectDistinct({ localDate: workoutSessions.localDate }).from(workoutSessions).innerJoin(sourceReferences, and(eq(workoutSessions.sourceReferenceId, sourceReferences.id), eq(workoutSessions.personId, sourceReferences.personId))).where(and(currentSessions, gte(workoutSessions.localDate, from), lte(workoutSessions.localDate, to))),
      this.database.db.selectDistinct({ localDate: integrationActivityFacts.localDate }).from(integrationActivityFacts).where(and(currentActivities, gte(integrationActivityFacts.localDate, from), lte(integrationActivityFacts.localDate, to)))
    ]);
    const firstDates = [sessionBounds[0]?.firstDataDate, activityBounds[0]?.firstDataDate].filter((value): value is string => value !== null && value !== undefined).sort();
    const lastDates = [sessionBounds[0]?.lastDataDate, activityBounds[0]?.lastDataDate].filter((value): value is string => value !== null && value !== undefined).sort();
    const dates = new Set([...sessionDays, ...activityDays].map((day) => day.localDate));
    return {
      firstDataDate: firstDates[0] ?? null,
      lastDataDate: lastDates.at(-1) ?? null,
      days: [...dates].map((localDate) => ({ localDate, usable: true }))
    };
  }

  public async workoutSessionHistory(
    personId: string,
    id: string
  ): Promise<WorkoutSessionHistory | null> {
    return this.database.db.transaction(async (transaction) => {
      const rows = await transaction
        .select()
        .from(workoutSessions)
        .where(eq(workoutSessions.personId, personId));
      const byId = new Map(rows.map((row) => [row.id, row]));
      let current = byId.get(id);
      if (!current) {
        return null;
      }
      while (current.supersedesId) {
        const parent = byId.get(current.supersedesId);
        if (!parent) {
          throw new Error("WorkoutSession correction chain is broken");
        }
        current = parent;
      }
      const chain: WorkoutSessionRow[] = [current];
      while (true) {
        const child = rows.find((row) => row.supersedesId === current?.id);
        if (!child) {
          break;
        }
        chain.push(child);
        current = child;
      }
      return {
        items: await Promise.all(
          chain.map((row) => this.serializeSession(transaction, row))
        )
      };
    });
  }

  public async personalRecords(personId: string): Promise<PersonalRecordList> {
    const result = await this.database.pool.query<{
      exercise_id: string;
      exercise_version_id: string;
      exercise_label: string;
      session_id: string;
      set_id: string;
      weight_kg: string;
      reps: number;
      occurred_at: Date | null;
      local_date: string;
      temporal_precision: "instant" | "local_date";
    }>(
      `select distinct on (pe.exercise_id)
         pe.exercise_id,
         pe.exercise_version_id,
         pe.exercise_label,
         ws.id as session_id,
         ps.id as set_id,
         ps.weight_kg,
         ps.reps,
         ws.occurred_at, ws.local_date::text as local_date, ws.temporal_precision
       from workout_sessions ws
       join performed_exercises pe on pe.session_id = ws.id
       join performed_sets ps on ps.performed_exercise_id = pe.id
      where ws.person_id = $1
        and ws.completion_state = 'completed'
        and pe.exercise_id is not null and pe.load_basis = 'external_weight'
        and ps.weight_kg is not null and ps.reps is not null
        and not exists (
          select 1 from workout_sessions replacement
           where replacement.supersedes_id = ws.id
        )
      order by pe.exercise_id,
               ps.weight_kg desc,
               ps.reps desc,
               ws.local_date desc, ws.occurred_at desc nulls last,
               ps.id desc`,
      [personId]
    );
    return {
      items: result.rows.map((row) => ({
        exerciseId: row.exercise_id,
        exerciseVersionId: row.exercise_version_id,
        exerciseLabel: row.exercise_label,
        sessionId: row.session_id,
        performedSetId: row.set_id,
        weightKg: Number(row.weight_kg),
        reps: row.reps,
        occurredAt: row.occurred_at?.toISOString() ?? null,
        localDate: row.local_date, temporalPrecision: row.temporal_precision
      }))
    };
  }

  private async progressionCandidatesInTransaction(
    transaction: DatabaseTransaction,
    personId: string
  ): Promise<ProgressionCandidateList> {
    const [program] = await transaction
      .select()
      .from(trainingPrograms)
      .where(
        and(
          eq(trainingPrograms.personId, personId),
          sql`${trainingPrograms.activeVersionId} IS NOT NULL`
        )
      )
      .limit(1);
    if (!program?.activeVersionId) {
      return { items: [] };
    }
    if (program.currentVersionId !== program.activeVersionId) {
      return { items: [] };
    }
    const version = await this.readProgramVersion(
      transaction,
      personId,
      program.activeVersionId
    );
    if (!version) {
      throw new Error("Active TrainingProgramVersion was not found");
    }
    const [person] = await transaction.select({ timezone: persons.timezone })
      .from(persons).where(eq(persons.id, personId)).limit(1);
    if (!person?.timezone) return { items: [] };
    const throughDate = deriveLocalDate(new Date(), person.timezone);
    const items: ProgressionCandidateList["items"] = [];
    for (const workout of version.workouts) {
      for (const prescription of workout.prescriptions) {
        if (
          prescription.targetWeightKg === null ||
          prescription.progressionIncrementKg === null
        ) {
          continue;
        }
        const evidenceRows = await transaction
          .select()
          .from(workoutSessions)
          .where(
            and(
              eq(workoutSessions.personId, personId),
              eq(workoutSessions.completionState, "completed"),
              eq(workoutSessions.programVersionId, version.id),
              eq(workoutSessions.programWorkoutPosition, workout.position),
              lte(workoutSessions.localDate, throughDate),
              or(isNull(workoutSessions.occurredAt), lte(workoutSessions.occurredAt, new Date())),
              notExists(
                transaction
                  .select({ id: replacementSession.id })
                  .from(replacementSession)
                  .where(
                    eq(replacementSession.supersedesId, workoutSessions.id)
                  )
              )
            )
          )
          .orderBy(
            desc(workoutSessions.localDate),
            desc(workoutSessions.occurredAt),
            desc(workoutSessions.id)
          )
          .limit(2);
        const evidence = await Promise.all(evidenceRows.map((row) =>
          this.serializeSession(transaction, row)
        ));
        const decision = evaluateTrainingProgression(
          version.id, workout.position, prescription, evidence,
          throughDate,
          workout.prescriptions.filter((item) =>
            item.exerciseVersionId === prescription.exerciseVersionId &&
            item.loadBasis === prescription.loadBasis
          ).length !== 1
        );
        if (decision.action === "add_weight" && decision.suggestedTargetWeightKg !== null) {
          items.push({
            programId: program.id,
            programLockVersion: program.lockVersion,
            programVersionId: version.id,
            workoutPosition: workout.position,
            prescriptionPosition: prescription.position,
            exerciseId: prescription.exerciseId,
            exerciseVersionId: prescription.exerciseVersionId,
            exerciseLabel: prescription.exerciseLabel,
            currentTargetWeightKg: prescription.targetWeightKg,
            suggestedTargetWeightKg: decision.suggestedTargetWeightKg,
            evidenceSessionId: evidence[0]!.id
          });
        }
      }
    }
    return { items };
  }

  public progressionCandidates(
    personId: string
  ): Promise<ProgressionCandidateList> {
    return this.database.db.transaction((transaction) =>
      this.progressionCandidatesInTransaction(transaction, personId)
    );
  }

  public async acceptProgressionCandidate(
    personId: string,
    programId: string,
    input: AcceptProgressionCandidate
  ): Promise<TrainingProgram> {
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, personId);
      const current = await this.readProgram(
        transaction,
        personId,
        programId
      );
      if (!current) {
        throw new NotFoundError("TrainingProgram was not found");
      }
      if (current.lockVersion !== input.expectedLockVersion) {
        throw new ConflictError("TrainingProgram changed concurrently");
      }
      if (
        current.activeVersionId !== input.programVersionId ||
        current.currentVersion.id !== input.programVersionId
      ) {
        throw new ConflictError(
          "TrainingProgram has changed or already has an inactive draft"
        );
      }
      const candidates = await this.progressionCandidatesInTransaction(
        transaction,
        personId
      );
      const candidate = candidates.items.find(
        (item) =>
          item.programId === programId &&
          item.programVersionId === input.programVersionId &&
          item.workoutPosition === input.workoutPosition &&
          item.prescriptionPosition === input.prescriptionPosition &&
          item.evidenceSessionId === input.evidenceSessionId
      );
      if (!candidate) {
        throw new ConflictError("Progression candidate is no longer valid");
      }
      const activeVersion = await this.readProgramVersion(
        transaction,
        personId,
        input.programVersionId
      );
      if (!activeVersion) {
        throw new ConflictError("Active TrainingProgramVersion changed");
      }
      const nextInput: CreateTrainingProgramVersion = {
        expectedLockVersion: input.expectedLockVersion,
        name: activeVersion.name,
        note: activeVersion.note,
        ...(activeVersion.cadence === null ? {} : { cadence: activeVersion.cadence }),
        workouts: activeVersion.workouts.map((workout) => ({
          name: workout.name,
          prescriptions: workout.prescriptions.map((prescription) => ({
            exerciseVersionId: prescription.exerciseVersionId,
            loadBasis: prescription.loadBasis,
            targetWeightKg:
              workout.position === input.workoutPosition &&
              prescription.position === input.prescriptionPosition
                ? candidate.suggestedTargetWeightKg
                : prescription.targetWeightKg,
            targetSets: prescription.targetSets,
            targetRepsMin: prescription.targetRepsMin,
            targetRepsMax: prescription.targetRepsMax,
            targetRir: prescription.targetRir,
            progressionIncrementKg: prescription.progressionIncrementKg,
            note: prescription.note
          }))
        }))
      };
      const version = await this.insertProgramVersionContents(
        transaction,
        personId,
        programId,
        current.currentVersion.version + 1,
        nextInput
      );
      const [updated] = await transaction
        .update(trainingPrograms)
        .set({
          currentVersionId: version.id,
          lockVersion: current.lockVersion + 1
        })
        .where(
          and(
            eq(trainingPrograms.id, programId),
            eq(trainingPrograms.personId, personId),
            eq(trainingPrograms.lockVersion, current.lockVersion)
          )
        )
        .returning();
      if (!updated) {
        throw new ConflictError("TrainingProgram changed concurrently");
      }
      return this.serializeProgram(transaction, updated);
    });
  }

  /** Applies one fresh confirmed proposal and its audit row under the Person evidence lock. */
  public async applyConfirmedWorkingWeight(
    personId: string,
    input: ApplyConfirmedWorkingWeight
  ): Promise<AppliedWorkingWeight> {
    if (input.confirmed !== true) throw new ConflictError("Explicit confirmation is required");
    const proposal = input.proposal;
    const payloadHash = createHash("sha256").update(JSON.stringify({ confirmed: input.confirmed, proposal })).digest("hex");
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, personId);
      const [existing] = await transaction.select().from(trainingProgramWeightChanges).where(and(
        eq(trainingProgramWeightChanges.personId, personId),
        eq(trainingProgramWeightChanges.requestId, input.requestId)
      )).limit(1);
      if (existing) {
        if (existing.payloadHash !== payloadHash) throw new ConflictError("Confirmation request was reused for a different proposal");
        return { status: "already_applied", changeId: existing.id,
          programId: existing.programId, appliedVersionId: existing.newVersionId };
      }
      const [person] = await transaction.select({ timezone: persons.timezone })
        .from(persons).where(eq(persons.id, personId)).limit(1);
      if (!person?.timezone || deriveLocalDate(new Date(), person.timezone) !== proposal.localDate) {
        throw new ConflictError("Working-weight proposal is not for the current local date");
      }
      const revision = await readEvidenceRevision(
        transaction, personId, shiftLocalDate(proposal.localDate, -90), proposal.localDate
      );
      if (revision !== proposal.evidenceRevision) {
        throw new ConflictError("Training or recovery evidence changed after confirmation");
      }
      const current = await this.readProgram(transaction, personId, proposal.programId);
      if (!current || current.lockVersion !== proposal.programLockVersion ||
          current.activeVersionId !== proposal.programVersionId ||
          current.currentVersion.id !== proposal.programVersionId) {
        throw new ConflictError("Active TrainingProgram changed after proposal");
      }
      const candidates = await this.progressionCandidatesInTransaction(transaction, personId);
      const candidate = candidates.items.find((item) =>
        item.programId === proposal.programId &&
        item.programLockVersion === proposal.programLockVersion &&
        item.programVersionId === proposal.programVersionId &&
        item.workoutPosition === proposal.workoutPosition &&
        item.prescriptionPosition === proposal.prescriptionPosition &&
        item.exerciseId === proposal.exerciseId &&
        item.exerciseVersionId === proposal.exerciseVersionId &&
        item.currentTargetWeightKg === proposal.currentTargetWeightKg &&
        item.suggestedTargetWeightKg === proposal.suggestedTargetWeightKg &&
        item.evidenceSessionId === proposal.evidenceSessionId
      );
      if (!candidate) throw new ConflictError("Working-weight proposal is no longer valid");
      const replacement = alias(workoutSessions, "weight_change_replacement");
      const evidence = await transaction.select().from(workoutSessions)
        .where(and(
          eq(workoutSessions.personId, personId),
          eq(workoutSessions.completionState, "completed"),
          eq(workoutSessions.programVersionId, proposal.programVersionId),
          eq(workoutSessions.programWorkoutPosition, proposal.workoutPosition),
          lte(workoutSessions.localDate, proposal.localDate),
          or(isNull(workoutSessions.occurredAt), lte(workoutSessions.occurredAt, new Date())),
          notExists(transaction.select({ id: replacement.id }).from(replacement)
            .where(eq(replacement.supersedesId, workoutSessions.id)))
        ))
        .orderBy(desc(workoutSessions.localDate), desc(workoutSessions.occurredAt), desc(workoutSessions.id))
        .limit(2);
      const active = current.activeVersion;
      if (!active) throw new ConflictError("Active TrainingProgramVersion is unavailable");
      const prescribed = active.workouts.find((workout) => workout.position === proposal.workoutPosition)
        ?.prescriptions.find((item) => item.position === proposal.prescriptionPosition);
      if (!prescribed || prescribed.exerciseVersionId !== proposal.exerciseVersionId ||
          prescribed.targetWeightKg !== proposal.currentTargetWeightKg) {
        throw new ConflictError("Program prescription changed after proposal");
      }
      const currentSessions = await Promise.all(evidence.map((row) => this.serializeSession(transaction, row)));
      const decision = evaluateTrainingProgression(proposal.programVersionId, proposal.workoutPosition,
        prescribed, currentSessions, proposal.localDate,
        active.workouts.find((workout) => workout.position === proposal.workoutPosition)!.prescriptions
          .filter((item) => item.exerciseVersionId === prescribed.exerciseVersionId &&
            item.loadBasis === prescribed.loadBasis).length !== 1);
      if (decision.action !== "add_weight" || decision.suggestedTargetWeightKg !== proposal.suggestedTargetWeightKg ||
          decision.evidenceSessionIds.length !== proposal.evidenceSessionIds.length ||
          decision.evidenceSessionIds.some((id, index) => id !== proposal.evidenceSessionIds[index])) {
        throw new ConflictError("Progression sessions changed after proposal");
      }
      const versionInput: CreateTrainingProgramVersion = {
        expectedLockVersion: current.lockVersion,
        name: active.name,
        note: active.note,
        ...(active.cadence === null ? {} : { cadence: active.cadence }),
        workouts: active.workouts.map((workout) => ({
          name: workout.name,
          prescriptions: workout.prescriptions.map((item) => ({
            exerciseVersionId: item.exerciseVersionId,
            loadBasis: item.loadBasis,
            targetWeightKg: workout.position === proposal.workoutPosition &&
              item.position === proposal.prescriptionPosition
              ? proposal.suggestedTargetWeightKg : item.targetWeightKg,
            targetSets: item.targetSets,
            targetRepsMin: item.targetRepsMin,
            targetRepsMax: item.targetRepsMax,
            targetRir: item.targetRir,
            progressionIncrementKg: item.progressionIncrementKg,
            note: item.note
          }))
        }))
      };
      const version = await this.insertProgramVersionContents(
        transaction, personId, proposal.programId, active.version + 1, versionInput
      );
      const [updated] = await transaction.update(trainingPrograms).set({
        currentVersionId: version.id,
        activeVersionId: version.id,
        lockVersion: current.lockVersion + 1
      }).where(and(
        eq(trainingPrograms.id, proposal.programId),
        eq(trainingPrograms.personId, personId),
        eq(trainingPrograms.lockVersion, current.lockVersion),
        eq(trainingPrograms.activeVersionId, proposal.programVersionId)
      )).returning();
      if (!updated) throw new ConflictError("TrainingProgram changed concurrently");
      const [change] = await transaction.insert(trainingProgramWeightChanges).values({
        personId, requestId: input.requestId, payloadHash,
        programId: proposal.programId,
        baseVersionId: proposal.programVersionId,
        newVersionId: version.id,
        workoutPosition: proposal.workoutPosition,
        prescriptionPosition: proposal.prescriptionPosition,
        exerciseVersionId: proposal.exerciseVersionId,
        oldWeightKg: proposal.currentTargetWeightKg.toFixed(3),
        newWeightKg: proposal.suggestedTargetWeightKg.toFixed(3),
        evidenceSessionOneId: proposal.evidenceSessionIds[0]!,
        evidenceSessionTwoId: proposal.evidenceSessionIds[1] ?? null,
        localDate: proposal.localDate,
        assessmentChecksum: proposal.assessmentEvidenceChecksum,
        evidenceRevision: proposal.evidenceRevision,
        confirmationSource: "coach_explicit_confirmation"
      }).returning({ id: trainingProgramWeightChanges.id });
      if (!change) throw new Error("TrainingProgramWeightChange insert failed");
      return { status: "applied", changeId: change.id,
        programId: proposal.programId, appliedVersionId: version.id };
    });
  }

  /** Resolves an exact idempotent retry before a now-stale proposal is rechecked. */
  public async findAppliedWorkingWeight(
    personId: string,
    input: ApplyConfirmedWorkingWeight
  ): Promise<AppliedWorkingWeight | null> {
    const payloadHash = createHash("sha256").update(JSON.stringify({ confirmed: input.confirmed, proposal: input.proposal })).digest("hex");
    const [existing] = await this.database.db.select().from(trainingProgramWeightChanges).where(and(
      eq(trainingProgramWeightChanges.personId, personId),
      eq(trainingProgramWeightChanges.requestId, input.requestId)
    )).limit(1);
    if (!existing) return null;
    if (existing.payloadHash !== payloadHash) throw new ConflictError("Confirmation request was reused for a different proposal");
    return { status: "already_applied", changeId: existing.id,
      programId: existing.programId, appliedVersionId: existing.newVersionId };
  }
}
