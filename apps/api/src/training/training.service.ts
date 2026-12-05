import { ConnectedProviderDataService } from "../connected-provider-data/connected-provider-data.service.js";
import { Inject, Injectable, Optional } from "@nestjs/common";

import type {
  CompleteTrainingProgram,
  ListTrainingProgramsQuery,
  TrainingProgramList,
  TrainingProgramVersion,
  GetExternalActivityDetails,
  ExternalActivityDetailsResult,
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
  DailyRecentTrainingActivity,
  Exercise,
  ExerciseOverlay,
  ExternalActivitySummary,
  ListWorkoutSessionsQuery,
  MaterializeTrainingProgramCadence,
  MaterializeTrainingProgramCadenceResult,
  PersonalRecordList,
  PendingActivityLinkQuestion,
  ProgressionCandidateList,
  SaveConfirmedTrainingProgram,
  SaveConfirmedTrainingProgramResult,
  SetActivityRecordingMode,
  SetActivityRecordingModeResult,
  SetTrustedExternalActivityTitle,
  SetTrustedExternalActivityTitleResult,
  TrainingContext,
  TrainingContextQuery,
  TrainingProgram,
  TrustedExternalActivityTitle,
  UpsertExerciseOverlay,
  WorkoutSession,
  WorkoutSessionHistory,
  WorkoutSessionList
} from "@shape-of-you/contracts";
import { summarizeRecentTrainingActivity } from "../domain/training.js";

import type { PersonContext } from "../application/person-context.js";
import type { DataCoverageEvidence } from "../domain/data-coverage.js";
import { PERSON_CONTEXT, TRAINING_STORE } from "../application/tokens.js";
import { NotFoundError } from "../domain/errors.js";
import { evaluateNextTrainingStep, trainingPolicyWindowStart } from "../domain/training.js";
import { findActivityLinkCandidates, isGarminStrengthRecording } from "../domain/automatic-activity-link.js";
import type {
  ActivityLinkProgramContext,
  CreateWorkoutSessionResult,
  ExternalActivityFact,
  TrainingStore
} from "../storage/training-repository.js";
import type { TrainingBaselineDay } from "./personal-baseline-history.js";
import { projectActivityDetails } from "./activity-details.js";

function toExternalActivitySummary(
  activity: ExternalActivityFact
): ExternalActivitySummary {
  return {
    id: activity.id,
    occurredAt: activity.occurredAt,
    localDate: activity.localDate,
    timezone: activity.timezone,
    name: activity.name,
    durationSeconds: activity.durationSeconds,
    distanceMeters: activity.distanceMeters,
    trainingLoad: activity.trainingLoad,
    ...Object.fromEntries(["trainingStressScore", "providerExerciseLoad", "providerExerciseLoadBasis", "aerobicTrainingEffect", "anaerobicTrainingEffect", "caloriesKcal", "averagePowerWatts", "normalizedPowerWatts", "maximumPowerWatts", "intensityFactor", "bodyBatteryDelta"].flatMap(key => { const value = activity[key as keyof ExternalActivityFact]; return value === null || value === undefined ? [] : [[key, value]]; })),
    averageHeartRate: activity.averageHeartRate,
    maximumHeartRate: activity.maximumHeartRate,
    deviceName: activity.deviceName,
    garminAttributed: activity.garminAttributed,
    classification: activity.classification ?? null
  };
}

function pendingActivityLinkQuestion(
  sessions: WorkoutSessionList,
  activities: readonly ExternalActivityFact[],
  programContext: readonly ActivityLinkProgramContext[],
  recordingModeTitle: string | null,
  localDate: string | null
): PendingActivityLinkQuestion | null {
  if (recordingModeTitle === null || localDate === null) return null;
  const contextBySessionId = new Map(programContext.map((context) => [context.sessionId, context]));
  const candidates = findActivityLinkCandidates(
    sessions.items.filter((session) => session.completionState !== "in_progress" && session.localDate === localDate &&
      session.externalActivityId === null).map((session) => ({
      id: session.id,
      localDate: session.localDate,
      occurredAt: session.occurredAt,
      workoutName: session.workoutName,
      programVersionId: session.programVersionId,
      programWorkoutPosition: session.programWorkoutPosition,
      programWorkoutName: contextBySessionId.get(session.id)?.programWorkoutName ?? null,
      trustedExternalTitle: contextBySessionId.get(session.id)?.trustedExternalTitle ?? null,
      hasStrengthProgram: contextBySessionId.get(session.id)?.hasStrengthProgram ?? false,
      hasStrengthSets: session.exercises.some((exercise) => exercise.sets.some((set) =>
        set.reps !== null || (set.weightKg ?? 0) > 0)),
      sourceChannel: session.sourceReference.channel,
      sourceExternalSystem: session.sourceReference.externalSystem,
      sourceExternalRecordId: session.sourceReference.externalRecordId
    })),
    activities.filter((activity) => activity.localDate === localDate &&
      !activity.sessionCovered).map((activity) => ({
      id: activity.id,
      localDate: activity.localDate,
      occurredAt: activity.occurredAt,
      name: activity.name,
      durationSeconds: activity.durationSeconds,
      distanceMeters: activity.distanceMeters,
      garminAttributed: activity.garminAttributed,
      sourceProvider: activity.sourceProvider,
      providerIdentity: activity.providerIdentity,
      classification: activity.classification === null ? null : {
        kind: activity.classification.classification.kind,
        programVersionId: activity.classification.programVersionId,
        workoutPosition: activity.classification.classification.kind === "program_workout"
          ? activity.classification.classification.workoutPosition : null
      }
    })),
    recordingModeTitle
  );
  const sessionCounts = new Map<string, number>();
  const activityCounts = new Map<string, number>();
  for (const candidate of candidates) {
    sessionCounts.set(candidate.sessionId, (sessionCounts.get(candidate.sessionId) ?? 0) + 1);
    activityCounts.set(candidate.externalActivityId,
      (activityCounts.get(candidate.externalActivityId) ?? 0) + 1);
  }
  const ambiguous = candidates.filter((candidate) =>
    (sessionCounts.get(candidate.sessionId) ?? 0) > 1 ||
    (activityCounts.get(candidate.externalActivityId) ?? 0) > 1);
  const dateOnlyPairs = sessions.items.filter((session) =>
    session.completionState !== "in_progress" && session.localDate === localDate && session.occurredAt === null &&
    session.externalActivityId === null &&
    session.exercises.some((exercise) => exercise.sets.some((set) =>
      set.reps !== null || (set.weightKg ?? 0) > 0))
  ).flatMap((session) => activities.filter((activity) =>
    activity.localDate === localDate && !activity.sessionCovered &&
    activity.classification === null && isGarminStrengthRecording(activity, recordingModeTitle)
  ).map((activity) => ({ sessionId: session.id, externalActivityId: activity.id })));
  const unresolvedDayPairs = candidates.filter((candidate) => candidate.basis === "reported_strength_day");
  const questionPairs = ambiguous.length >= 2 ? ambiguous : unresolvedDayPairs.length > 0 ? unresolvedDayPairs : dateOnlyPairs;
  if (questionPairs.length === 0) return null;
  const displayedPairs = questionPairs.slice(0, 20);
  return {
    localDate,
    question: questionPairs.length > displayedPairs.length
      ? `На эту дату найдено ${questionPairs.length} возможных пар. Показаны первые 20; назовите точную пару или уточните время тренировки.`
      : ambiguous.length >= 2
        ? "Какая из этих пар описывает одну и ту же тренировку?"
        : "Это подробная тренировка и запись Garmin одного занятия?",
    options: displayedPairs.map((candidate) => {
      const session = sessions.items.find((item) => item.id === candidate.sessionId)!;
      const activity = activities.find((item) => item.id === candidate.externalActivityId)!;
      return {
        sessionId: session.id,
        workoutName: session.workoutName,
        sessionOccurredAt: session.occurredAt,
        venueLabel: session.venueLabel ?? null,
        externalActivityId: activity.id,
        activityName: activity.name,
        activityOccurredAt: activity.occurredAt
      };
    })
  };
}

/** Application boundary for Training reference data, plans, facts, and projections. */
@Injectable()
export class TrainingService {
  /** Reads locally imported activity details for the authenticated Person without provider calls or writes. */
  public async getExternalActivityDetails(input: GetExternalActivityDetails): Promise<ExternalActivityDetailsResult> {
    const read = await this.store.readExternalActivityDetails(this.personContext.getPersonId(), input.activityId);
    return projectActivityDetails(input, read.details, read.latestImportIssue);
  }
  public constructor(
    @Inject(TRAINING_STORE)
    private readonly store: TrainingStore,
    @Inject(PERSON_CONTEXT)
    private readonly personContext: PersonContext,
    @Optional() @Inject(ConnectedProviderDataService) private readonly connectedData: ConnectedProviderDataService | null = null
  ) {}

  /** Reads bounded owner-consolidated Training history for Coaching. */
  public listPersonalBaselineDays(from: string, to: string, includeGarminExerciseLoad = false): Promise<readonly TrainingBaselineDay[]> {
    return this.store.listPersonalBaselineDays(this.personContext.getPersonId(), from, to, includeGarminExerciseLoad);
  }

  /** Creates a shared or Person-private Exercise with its first revision. */
  public createExercise(input: CreateExercise): Promise<Exercise> {
    return this.store.createExercise(this.personContext.getPersonId(), input);
  }

  /** Appends and selects one immutable Exercise revision. */
  public addExerciseVersion(
    id: string,
    input: CreateExerciseVersion
  ): Promise<Exercise> {
    return this.store.appendExerciseVersion(
      this.personContext.getPersonId(),
      id,
      input
    );
  }

  /** Reads one accessible Exercise. */
  public async findExercise(id: string): Promise<Exercise> {
    const exercise = await this.store.findExercise(
      this.personContext.getPersonId(),
      id
    );
    if (!exercise) {
      throw new NotFoundError("Training Exercise was not found");
    }
    return exercise;
  }

  /** Replaces the active Person's overlay for one Exercise. */
  public upsertExerciseOverlay(
    id: string,
    input: UpsertExerciseOverlay
  ): Promise<ExerciseOverlay> {
    return this.store.upsertExerciseOverlay(
      this.personContext.getPersonId(),
      id,
      input
    );
  }

  /** Creates a Person-owned program with its first immutable draft version. */
  public createProgram(input: CreateTrainingProgram): Promise<TrainingProgram> {
    return this.store.createProgram(this.personContext.getPersonId(), input);
  }

  /** Appends one immutable draft version without activating it. */
  public addProgramVersion(
    id: string,
    input: CreateTrainingProgramVersion
  ): Promise<TrainingProgram> {
    return this.store.appendProgramVersion(
      this.personContext.getPersonId(),
      id,
      input
    );
  }

  /** Explicitly activates one version and deactivates any previous program. */
  public activateProgramVersion(
    id: string,
    versionId: string,
    input: ActivateTrainingProgramVersion
  ): Promise<TrainingProgram> {
    return this.store.activateProgramVersion(
      this.personContext.getPersonId(),
      id,
      versionId,
      input
    );
  }

  /** Reads one Person-owned training program. */
  public async findProgram(id: string): Promise<TrainingProgram> {
    const program = await this.store.findProgram(
      this.personContext.getPersonId(),
      id
    );
    if (!program) {
      throw new NotFoundError("TrainingProgram was not found");
    }
    return program;
  }

  /** Reads the active Person's single explicitly activated program. */
  public async findActiveProgram(): Promise<TrainingProgram> {
    const program = await this.store.findActiveProgram(
      this.personContext.getPersonId()
    );
    if (!program) {
      throw new NotFoundError("Active TrainingProgram was not found");
    }
    return program;
  }

  /** Removes activity from an exact Person-owned program without deleting history. */
  public completeProgram(input: CompleteTrainingProgram): Promise<TrainingProgram> {
    return this.store.completeProgram(this.personContext.getPersonId(), input);
  }

  /** Lists bounded current snapshots, including inactive programs. */
  public listPrograms(query: ListTrainingProgramsQuery): Promise<TrainingProgramList> {
    return this.store.listPrograms(this.personContext.getPersonId(), query);
  }

  /** Reads an exact historical snapshot; throws NotFoundError for inaccessible versions. */
  public async findProgramVersion(programId: string, versionId: string): Promise<TrainingProgramVersion> {
    const version = await this.store.findProgramVersion(this.personContext.getPersonId(), programId, versionId);
    if (!version) throw new NotFoundError("TrainingProgramVersion was not found");
    return version;
  }

  /** Atomically persists one explicitly confirmed active program snapshot. */
  public saveConfirmedProgram(
    input: SaveConfirmedTrainingProgram
  ): Promise<SaveConfirmedTrainingProgramResult> {
    return this.store.saveConfirmedProgram(
      this.personContext.getPersonId(),
      input
    );
  }

  /** Atomically appends accepted cadence to one exact active immutable version. */
  public materializeProgramCadence(
    input: MaterializeTrainingProgramCadence
  ): Promise<MaterializeTrainingProgramCadenceResult> {
    return this.store.materializeProgramCadence(
      this.personContext.getPersonId(),
      input
    );
  }

  /** Reads explicit external-title trust for one exact program version. */
  public listTrustedExternalActivityTitles(programId: string, versionId: string): Promise<readonly TrustedExternalActivityTitle[]> {
    return this.store.listTrustedExternalActivityTitles(this.personContext.getPersonId(), programId, versionId);
  }

  /** Confirms, replaces, or revokes one program workout external title. */
  public setTrustedExternalActivityTitle(
    input: SetTrustedExternalActivityTitle
  ): Promise<SetTrustedExternalActivityTitleResult> {
    return this.store.setTrustedExternalActivityTitle(this.personContext.getPersonId(), input);
  }

  /** Reads Person-wide authority for a generic Garmin strength recording mode. */
  public readActivityRecordingMode(): Promise<ActivityRecordingMode> {
    return this.store.readActivityRecordingMode(this.personContext.getPersonId());
  }

  /** Applies one explicit mode confirmation, replacement, or revocation. */
  public setActivityRecordingMode(input: SetActivityRecordingMode): Promise<SetActivityRecordingModeResult> {
    return this.store.setActivityRecordingMode(this.personContext.getPersonId(), input);
  }

  /** Associates one exact current session and activity after a direct Person answer. */
  public confirmWorkoutActivityLink(input: ConfirmWorkoutActivityLink): Promise<ConfirmWorkoutActivityLinkResult> {
    return this.store.confirmWorkoutActivityLink(this.personContext.getPersonId(), input);
  }

  /** Appends or reuses explicit classification for one imported activity. */
  public classifyExternalActivity(
    input: ClassifyExternalActivity
  ): Promise<ClassifyExternalActivityResult> {
    return this.store.classifyExternalActivity(
      this.personContext.getPersonId(),
      input
    );
  }

  /** Reads active plan authority with separate bounded manual and connected evidence. */
  public async getTrainingContext(
    query: TrainingContextQuery
  ): Promise<TrainingContext> {
    const personId = this.personContext.getPersonId();
    const historyLimit = query.historyLimit ?? 20;
    const localDate = query.localDate ?? null;
    const [program, recentSessions, externalActivities, nextStep, activityRecordingMode,
      dateSessions, dateActivities, dateProgramContext] = await Promise.all([
      this.store.findActiveProgram(personId),
      this.store.listWorkoutSessions(personId, historyLimit),
      this.store.listExternalActivities(personId, historyLimit),
      localDate === null
        ? Promise.resolve(null)
        : this.store.readNextTrainingStep(personId, localDate),
      this.store.readActivityRecordingMode(personId),
      localDate === null ? Promise.resolve([]) : this.store.listWorkoutSessionsForLocalDate(personId, localDate),
      localDate === null ? Promise.resolve([]) : this.store.listExternalActivitiesForLocalDate(personId, localDate),
      localDate === null ? Promise.resolve([]) : this.store.listActivityLinkProgramContextForLocalDate(personId, localDate)
    ]);
    const connectedDailyFitness = localDate !== null && this.connectedData?.isConfigured()
      ? (await this.connectedData.fitness({ fromDate: localDate, toDate: localDate })).items : [];
    const trustedExternalTitles = program?.activeVersionId
      ? await this.store.listTrustedExternalActivityTitles(personId, program.id, program.activeVersionId)
      : [];
    const recentExternalActivities = externalActivities.map(
      toExternalActivitySummary
    );
    let pendingQuestion = pendingActivityLinkQuestion(
      { items: [...dateSessions] }, dateActivities, dateProgramContext,
      activityRecordingMode.title, localDate
    );
    if (localDate !== null && nextStep?.state === "needs_classification") {
      const blockingActivity = dateActivities.find((activity) => activity.id === nextStep.externalActivityId) ??
        (await this.store.listExternalActivitiesForLocalDateRange(
          personId, trainingPolicyWindowStart(localDate), localDate
        )).find((activity) => activity.id === nextStep.externalActivityId);
      if (blockingActivity && blockingActivity.localDate !== localDate) {
        const [blockingDateSessions, blockingDateContext] = await Promise.all([
          this.store.listWorkoutSessionsForLocalDate(personId, blockingActivity.localDate),
          this.store.listActivityLinkProgramContextForLocalDate(personId, blockingActivity.localDate)
        ]);
        pendingQuestion = pendingActivityLinkQuestion(
          { items: [...blockingDateSessions] }, [blockingActivity], blockingDateContext,
          activityRecordingMode.title, blockingActivity.localDate
        ) ?? pendingQuestion;
      }
    }
    const resolvedNextStep = nextStep ?? evaluateNextTrainingStep({
      program,
      localDate: null,
      sessions: recentSessions.items,
      externalActivities: []
    });
    return program
      ? {
          status: "active",
          program,
          recentSessions,
          recentExternalActivities,
          ...(connectedDailyFitness.length ? { connectedDailyFitness } : {}),
          trustedExternalTitles: [...trustedExternalTitles],
          activityRecordingMode,
          ...(pendingQuestion === null ? {} : { pendingActivityLinkQuestion: pendingQuestion }),
          nextStep: resolvedNextStep
        }
      : {
          status: "absent",
          program: null,
          recentSessions,
          recentExternalActivities,
          ...(connectedDailyFitness.length ? { connectedDailyFitness } : {}),
          trustedExternalTitles: [...trustedExternalTitles],
          activityRecordingMode,
          ...(pendingQuestion === null ? {} : { pendingActivityLinkQuestion: pendingQuestion }),
          nextStep: resolvedNextStep
        };
  }

  /** Reads every current connected activity on one Person-local date for exact completion checks. */
  public listExternalActivitiesForLocalDate(localDate: string): Promise<readonly ExternalActivityFact[]> {
    return this.store.listExternalActivitiesForLocalDate(this.personContext.getPersonId(), localDate);
  }

  /** Creates one idempotent immutable WorkoutSession fact. */
  public createWorkoutSession(
    input: CreateWorkoutSession | CreateWorkoutSessionV2
  ): Promise<CreateWorkoutSessionResult> {
    return this.store.createWorkoutSession(
      this.personContext.getPersonId(),
      input
    );
  }

  /** Appends an idempotent full replacement for one WorkoutSession. */
  public correctWorkoutSession(
    id: string,
    input: CorrectWorkoutSession | CorrectWorkoutSessionV2
  ): Promise<CreateWorkoutSessionResult> {
    return this.store.correctWorkoutSession(
      this.personContext.getPersonId(),
      id,
      input
    );
  }

  /** Reads one immutable WorkoutSession by UUID. */
  public async findWorkoutSession(id: string): Promise<WorkoutSession> {
    const session = await this.store.findWorkoutSession(
      this.personContext.getPersonId(),
      id
    );
    if (!session) {
      throw new NotFoundError("WorkoutSession was not found");
    }
    return session;
  }

  /** Lists bounded current WorkoutSession facts. */
  public listWorkoutSessions(
    query: ListWorkoutSessionsQuery
  ): Promise<WorkoutSessionList> {
    return this.store.listWorkoutSessions(
      this.personContext.getPersonId(),
      query.limit ?? 50,
      query.localDate
    );
  }

  /** Reads exact current detailed progression evidence through the requested Person-local date. */
  public listProgressionSessions(programVersionId: string, workoutPosition: number, throughLocalDate: string): Promise<readonly WorkoutSession[]> {
    return this.store.listProgressionSessions(this.personContext.getPersonId(), programVersionId, workoutPosition, throughLocalDate);
  }

  /** Reads all current workout sessions for a single local date for a coordinating projection. */
  public listWorkoutSessionsForLocalDate(localDate: string): Promise<readonly WorkoutSession[]> {
    return this.store.listWorkoutSessionsForLocalDate(this.personContext.getPersonId(), localDate);
  }

  /** Reads current workout-session facts across an inclusive Person-local date range. */
  public listWorkoutSessionsForLocalDateRange(from: string, to: string): Promise<readonly WorkoutSession[]> {
    return this.store.listWorkoutSessionsForLocalDateRange(this.personContext.getPersonId(), from, to);
  }

  /** Reads current manual and connected facts for up to 32 dates, optionally including consent-scoped FIT sports. */
  public async listTrainingFactsForLocalDateRange(from: string, to: string, includeFitSports = false): Promise<{
    readonly sessions: readonly WorkoutSession[];
    readonly externalActivities: readonly (ExternalActivitySummary & {
      readonly sessionCovered: boolean;
      readonly supersedesId: string | null;
      readonly sourceProvider: string;
      readonly fitSports?: readonly string[];
    })[];
  }> {
    const cursor = new Date(`${from}T00:00:00.000Z`);
    const end = new Date(`${to}T00:00:00.000Z`);
    if (Number.isNaN(cursor.valueOf()) || Number.isNaN(end.valueOf()) ||
        cursor > end || (end.valueOf() - cursor.valueOf()) / 86_400_000 > 31) {
      throw new Error("Training fact date range must cover at most 32 local days");
    }
    const personId = this.personContext.getPersonId();
    const [sessions, activities] = await Promise.all([
      this.store.listWorkoutSessionsForLocalDateRange(personId, from, to),
      this.store.listExternalActivitiesForLocalDateRange(personId, from, to, includeFitSports)
    ]);
    return {
      sessions,
      externalActivities: activities.map((activity) => ({
        ...toExternalActivitySummary(activity),
        sessionCovered: activity.sessionCovered,
        supersedesId: activity.supersedesId,
        sourceProvider: activity.sourceProvider,
        ...(activity.fitSports === undefined ? {} : { fitSports: activity.fitSports })
      }))
    };
  }

  /** Projects confirmed strength from current facts and immutable owner-domain categories. */
  public async summarizeRecentTrainingActivity(
    from: string,
    to: string,
    facts: Awaited<ReturnType<TrainingService["listTrainingFactsForLocalDateRange"]>>
  ): Promise<DailyRecentTrainingActivity> {
    const programVersionIds = new Set([
      ...facts.sessions.flatMap(session => session.programVersionId === null ? [] : [session.programVersionId]),
      ...facts.externalActivities.flatMap(({ classification }) =>
        classification?.classification.kind === "program_workout" ? [classification.programVersionId] : [])
    ]);
    const exerciseVersionIds = new Set(facts.sessions.flatMap(session =>
      session.exercises.flatMap(exercise => exercise.exerciseVersionId === null ? [] : [exercise.exerciseVersionId])));
    const evidence = await this.store.readStrengthEvidence(this.personContext.getPersonId(), [...programVersionIds], [...exerciseVersionIds]);
    return summarizeRecentTrainingActivity(from, to, facts.sessions, facts.externalActivities, evidence);
  }

  /** Reads unioned manual and connected training evidence dates for Progress. */
  public getDataCoverage(from: string, to: string, asOf: string): Promise<DataCoverageEvidence> {
    return this.store.getDataCoverage(this.personContext.getPersonId(), from, to, asOf);
  }

  /** Indicates whether connected activity history can support a completed-day comparison. */
  public hasCompleteConnectedActivityHistory(localDate: string, timezone: string): Promise<boolean> {
    return this.store.hasCompleteConnectedActivityHistory(this.personContext.getPersonId(), localDate, timezone);
  }

  /** Reads the complete append-only correction chain for one session. */
  public async workoutSessionHistory(
    id: string
  ): Promise<WorkoutSessionHistory> {
    const history = await this.store.workoutSessionHistory(
      this.personContext.getPersonId(),
      id
    );
    if (!history) {
      throw new NotFoundError("WorkoutSession was not found");
    }
    return history;
  }

  /** Calculates one current strength record per Exercise identity. */
  public personalRecords(): Promise<PersonalRecordList> {
    return this.store.personalRecords(this.personContext.getPersonId());
  }

  /** Calculates eligible progression suggestions without mutating a program. */
  public progressionCandidates(): Promise<ProgressionCandidateList> {
    return this.store.progressionCandidates(
      this.personContext.getPersonId()
    );
  }

  /** Accepts a still-valid candidate as a new inactive program draft. */
  public acceptProgressionCandidate(
    programId: string,
    input: AcceptProgressionCandidate
  ): Promise<TrainingProgram> {
    return this.store.acceptProgressionCandidate(
      this.personContext.getPersonId(),
      programId,
      input
    );
  }

  /** Applies one server-validated confirmation without exposing a generic version write to Coach. */
  public applyConfirmedWorkingWeight(input: ApplyConfirmedWorkingWeight): Promise<AppliedWorkingWeight> {
    return this.store.applyConfirmedWorkingWeight(this.personContext.getPersonId(), input);
  }

  /** Returns a completed exact retry before the original proposal becomes stale. */
  public findAppliedWorkingWeight(input: ApplyConfirmedWorkingWeight): Promise<AppliedWorkingWeight | null> {
    return this.store.findAppliedWorkingWeight(this.personContext.getPersonId(), input);
  }
}
