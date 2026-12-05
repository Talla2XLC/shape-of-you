import type {
  CreateTrainingProgram,
  CreateTrainingProgramVersion,
  DailyGarminActivity,
  DailyRecentTrainingActivity,
  ExternalActivitySummary,
  NextTrainingStep,
  SaveConfirmedTrainingProgram,
  TrainingProgram,
  TrainingProgramCadence,
  WorkoutSession,
  TrainingProgramVersion
} from "@shape-of-you/contracts";

import { DomainValidationError } from "./errors.js";

/** Provenance for the first manual report of a workout with no stated start time. */
export const WORKOUT_FIRST_REPORT_SOURCE = "mcp_workout_report:v1";

/** Resolved program snapshot whose prescriptions pin immutable ExerciseVersions. */
export interface ResolvedTrainingProgramSnapshot {
  readonly name: string;
  readonly note: string | null;
  readonly cadence: TrainingProgramCadence | null;
  readonly workouts: readonly {
    readonly name: string;
    readonly prescriptions: readonly {
      readonly exerciseVersionId: string;
      readonly loadBasis: "external_weight" | "body_weight" | "assisted";
      readonly targetWeightKg: number | null;
      readonly targetSets: number;
      readonly targetRepsMin: number;
      readonly targetRepsMax: number;
      readonly targetRir: number | null;
      readonly progressionIncrementKg: number | null;
      readonly note: string | null;
    }[];
  }[];
}

/** Tests access to a shared or Person-private exercise identity. */
export function canAccessTrainingExercise(
  visibility: "shared" | "private",
  ownerPersonId: string | null,
  personId: string
): boolean {
  return visibility === "shared" || ownerPersonId === personId;
}

/**
 * Validates cross-field invariants for one program version command.
 *
 * @throws DomainValidationError when a repetition range or increment is invalid.
 */
export function validateTrainingProgramVersion(
  input:
    | CreateTrainingProgram
    | CreateTrainingProgramVersion
    | SaveConfirmedTrainingProgram
    | ResolvedTrainingProgramSnapshot
): void {
  for (const workout of input.workouts) {
    for (const prescription of workout.prescriptions) {
      if (prescription.targetRepsMin > prescription.targetRepsMax) {
        throw new DomainValidationError(
          "targetRepsMin cannot exceed targetRepsMax"
        );
      }
      if (
        prescription.progressionIncrementKg !== null &&
        prescription.progressionIncrementKg <= 0
      ) {
        throw new DomainValidationError(
          "progressionIncrementKg must be positive when supplied"
        );
      }
    }
  }
  const cadence = input.cadence ?? null;
  if (cadence !== null) {
    const positions = new Set(input.workouts.map((_workout, index) => index + 1));
    if (cadence.workoutSequence.some((position) => !positions.has(position))) {
      throw new DomainValidationError("cadence workoutSequence must reference an existing workout position");
    }
    if (cadence.lightCardio !== null) {
      if (cadence.lightCardio.targetAverageHeartRateMin > cadence.lightCardio.targetAverageHeartRateMax) {
        throw new DomainValidationError("light-cardio minimum heart rate cannot exceed maximum heart rate");
      }
      if (
        cadence.lightCardio.warmupSeconds + cadence.lightCardio.workSeconds +
          cadence.lightCardio.cooldownSeconds !== cadence.lightCardio.durationSeconds
      ) {
        throw new DomainValidationError("light-cardio phases must add up to durationSeconds");
      }
    }
  }
}

/**
 * Compares an active immutable version with a confirmed snapshot by domain
 * meaning, excluding generated identifiers, labels, positions, and timestamps.
 */
export function trainingProgramSnapshotMatches(
  active: TrainingProgramVersion,
  confirmed: ResolvedTrainingProgramSnapshot
): boolean {
  if (
    active.name !== confirmed.name ||
    active.note !== confirmed.note ||
    JSON.stringify(active.cadence) !== JSON.stringify(confirmed.cadence) ||
    active.workouts.length !== confirmed.workouts.length
  ) {
    return false;
  }

  return active.workouts.every((activeWorkout, workoutIndex) => {
    const confirmedWorkout = confirmed.workouts[workoutIndex];
    if (
      !confirmedWorkout ||
      activeWorkout.name !== confirmedWorkout.name ||
      activeWorkout.prescriptions.length !==
        confirmedWorkout.prescriptions.length
    ) {
      return false;
    }

    return activeWorkout.prescriptions.every(
      (activePrescription, prescriptionIndex) => {
        const confirmedPrescription =
          confirmedWorkout.prescriptions[prescriptionIndex];
        return Boolean(
          confirmedPrescription &&
            activePrescription.exerciseVersionId ===
              confirmedPrescription.exerciseVersionId &&
            activePrescription.loadBasis === confirmedPrescription.loadBasis &&
            activePrescription.targetWeightKg ===
              confirmedPrescription.targetWeightKg &&
            activePrescription.targetSets === confirmedPrescription.targetSets &&
            activePrescription.targetRepsMin ===
              confirmedPrescription.targetRepsMin &&
            activePrescription.targetRepsMax ===
              confirmedPrescription.targetRepsMax &&
            activePrescription.targetRir === confirmedPrescription.targetRir &&
            activePrescription.progressionIncrementKg ===
              confirmedPrescription.progressionIncrementKg &&
            activePrescription.note === confirmedPrescription.note
        );
      }
    );
  });
}

export const TRAINING_NEXT_STEP_POLICY_VERSION = "training-next-step-v5" as const;

/** Whether a previous immutable version preserves the active A/B positions. */
export function hasCompatibleWorkoutSequence(
  active: TrainingProgramVersion,
  previous: TrainingProgramVersion
): boolean {
  if (active.cadence === null || previous.cadence === null ||
      active.cadence.strengthSessionsPerWeek !== previous.cadence.strengthSessionsPerWeek ||
      JSON.stringify(active.cadence.workoutSequence) !== JSON.stringify(previous.cadence.workoutSequence) ||
      active.workouts.length !== previous.workouts.length) return false;
  return active.workouts.every((workout) => {
    const prior = previous.workouts.find((item) => item.position === workout.position);
    return prior !== undefined && prior.prescriptions.length === workout.prescriptions.length &&
      workout.prescriptions.every((prescription, index) =>
        prescription.exerciseVersionId === prior.prescriptions[index]?.exerciseVersionId &&
        prescription.loadBasis === prior.prescriptions[index]?.loadBasis
      );
  });
}

/** Returns the Monday boundary used by the legacy calendar-week policy. */
export function trainingPolicyWeekStart(localDate: string): string {
  const date = new Date(`${localDate}T00:00:00.000Z`);
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() - day + 1);
  return date.toISOString().slice(0, 10);
}

/** Returns the inclusive start of seven Person-local dates ending on localDate. */
export function trainingPolicyWindowStart(localDate: string): string {
  const date = new Date(`${localDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 6);
  return date.toISOString().slice(0, 10);
}

/** Tests a connected activity against the active typed light-cardio prescription. */
export function qualifiesAsLightCardio(
  activity: ExternalActivitySummary,
  cardio: Pick<NonNullable<TrainingProgramCadence["lightCardio"]>,
    "durationSeconds" | "targetAverageHeartRateMin" | "targetAverageHeartRateMax">
): boolean {
  const durationFloor = Math.round(cardio.durationSeconds * 0.9);
  const durationCeiling = Math.round(cardio.durationSeconds * 1.1);
  return activity.distanceMeters !== null && activity.distanceMeters > 0 &&
    activity.averageHeartRate !== null &&
    activity.durationSeconds >= durationFloor &&
    activity.durationSeconds <= durationCeiling &&
    activity.averageHeartRate >= cardio.targetAverageHeartRateMin - 5 &&
    activity.averageHeartRate <= cardio.targetAverageHeartRateMax + 5;
}

/** Counts connected activities without a corresponding detailed session in the same evidence window. */
export function countUncoveredExternalActivities(
  sessions: readonly Pick<WorkoutSession, "externalActivityId">[],
  activities: readonly Pick<ExternalActivitySummary, "id">[]
): number {
  const linked = new Set(sessions.flatMap((session) =>
    session.externalActivityId === null ? [] : [session.externalActivityId]
  ));
  return activities.filter((activity) => !linked.has(activity.id)).length;
}

/** Projects current Garmin episodes, flagging shared evidence without counting activity durations. */
export function projectRecentGarminActivities(
  sessions: readonly Pick<WorkoutSession, "completionState" | "externalActivityId" | "localDate" | "occurredAt">[],
  activities: readonly (Pick<DailyGarminActivity, "id" | "name" | "localDate" | "occurredAt" | "durationSeconds"> & {
    readonly sourceProvider: string;
    readonly garminAttributed: boolean;
    readonly sessionCovered: boolean;
    readonly fitSports?: readonly string[];
  })[]
): readonly DailyGarminActivity[] {
  const completed = sessions.filter(session => session.completionState === "completed");
  const linked = new Set(sessions.map(session => session.externalActivityId));
  const garmin = activities.filter(activity => activity.garminAttributed || activity.sourceProvider === "garmin_personal");
  const timings = garmin.map(activity => {
    const start = Date.parse(activity.occurredAt);
    return { activity, start, end: start + activity.durationSeconds * 1000 };
  });
  return timings.map(({ activity, start, end }) => {
    const { id, name, localDate, occurredAt, durationSeconds, fitSports = [] } = activity;
    const sessionOverlap = completed.some(session => {
      if (session.externalActivityId !== null || session.localDate !== localDate || session.occurredAt === null) return false;
      const sessionStart = Date.parse(session.occurredAt);
      return sessionStart >= start && sessionStart < end;
    });
    const activityOverlap = timings.some(other => other.activity.id !== id && start < other.end && other.start < end);
    return {
      id, name, localDate, occurredAt, durationSeconds, fitSports,
      sessionEvidence: activity.sessionCovered || linked.has(id) ? "linked_session" :
        sessionOverlap || activityOverlap ? "possible_overlap" : "unlinked"
    };
  });
}

// FIT sports that cannot establish a strength workout. Generic and mixed sports keep legacy behavior.
const knownNonStrengthFitSports = new Set(["running", "cycling", "walking", "swimming", "rowing", "hiking", "paddling", "elliptical"]);

/** Counts confirmed Person-wide strength episodes, keeping ambiguous connected occurrences visible. */
export function summarizeRecentTrainingActivity(
  from: string,
  to: string,
  sessions: readonly WorkoutSession[],
  activities: readonly (ExternalActivitySummary & { readonly sessionCovered: boolean })[],
  strengthEvidence: {
    readonly workoutPositions: ReadonlySet<string>;
    readonly exerciseVersionIds: ReadonlySet<string>;
    readonly nonStrengthExerciseVersionIds: ReadonlySet<string>;
  }
): DailyRecentTrainingActivity {
  const completed = sessions.filter(session => session.localDate >= from && session.localDate <= to &&
    session.completionState === "completed");
  const detailed = completed.filter(session =>
    strengthEvidence.workoutPositions.has(`${session.programVersionId}/${session.programWorkoutPosition}`) ||
    session.exercises.some(exercise => {
      const versionId = exercise.exerciseVersionId;
      const unclassified = versionId === null || !strengthEvidence.nonStrengthExerciseVersionIds.has(versionId);
      const provenStrength = versionId !== null && strengthEvidence.exerciseVersionIds.has(versionId);
      const strengthExercise = provenStrength || (unclassified && session.programVersionId === null && exercise.loadBasis !== null);
      return strengthExercise && exercise.sets.some(set => (set.reps ?? 0) > 0 || (set.weightKg ?? 0) > 0);
    }));
  const strengthDates = new Set(detailed.map(session => session.localDate));
  const linked = new Set(sessions.flatMap(session => session.externalActivityId === null ? [] : [session.externalActivityId]));
  const uncovered = activities.filter(activity => activity.localDate >= from && activity.localDate <= to &&
    !activity.sessionCovered && !linked.has(activity.id));
  const classifiedStrength = uncovered.filter(({ classification }) =>
    classification?.classification.kind === "program_workout" &&
    strengthEvidence.workoutPositions.has(`${classification.programVersionId}/${classification.classification.workoutPosition}`));
  const unresolvedStrengthActivities = classifiedStrength.filter(activity => strengthDates.has(activity.localDate)).length;
  return {
    from, to,
    confirmedStrengthSessions: detailed.length + classifiedStrength.length - unresolvedStrengthActivities,
    unclassifiedExternalActivities: uncovered.filter(activity => activity.classification === null).length,
    unresolvedStrengthActivities
  };
}

/**
 * Computes the next rolling program step from immutable plan and current facts.
 * It never parses labels and only merges detailed/external evidence by exact id.
 */
export function evaluateNextTrainingStep(input: {
  readonly program: TrainingProgram | null;
  readonly localDate: string | null;
  readonly sessions: readonly WorkoutSession[];
  readonly externalActivities: readonly (ExternalActivitySummary & {
    readonly sessionCovered?: boolean;
    readonly fitSports?: readonly string[];
  })[];
  readonly priorVersions?: readonly {
    readonly programId: string;
    readonly version: TrainingProgramVersion;
  }[];
  readonly priorClassified?: readonly {
    readonly id: string;
    readonly localDate: string;
    readonly occurredAt: string;
    readonly programVersionId: string;
    readonly workoutPosition: number;
  }[];
}): NextTrainingStep {
  const policyVersion = TRAINING_NEXT_STEP_POLICY_VERSION;
  if (input.program === null || input.program.activeVersion === null) {
    return { state: "no_active_program", policyVersion };
  }
  if (input.localDate === null) {
    return { state: "local_date_required", policyVersion };
  }
  const localDate = input.localDate;
  const active = input.program.activeVersion;
  const cadence = active.cadence;
  if (cadence === null) {
    return { state: "schedule_unavailable", policyVersion };
  }

  const weekStart = trainingPolicyWindowStart(localDate);
  const priorVersions = new Map(input.priorVersions?.map((item) => [item.version.id, item]) ?? []);
  const versionBelongsToProgram = (versionId: string): boolean =>
    versionId === active.id || priorVersions.get(versionId)?.programId === input.program!.id;
  const versionIsCompatible = (versionId: string): boolean =>
    versionId === active.id ||
    (priorVersions.get(versionId)?.programId === input.program!.id &&
      hasCompatibleWorkoutSequence(active, priorVersions.get(versionId)!.version));
  let unknownVersionEvidence = false;
  let incompatibleSequenceEvidence = false;
  for (const session of input.sessions) {
    if (session.completionState === "in_progress" || session.localDate < weekStart || session.localDate > localDate ||
        session.programWorkoutPosition === null || session.programVersionId === null) continue;
    if (!priorVersions.has(session.programVersionId) && session.programVersionId !== active.id) {
      unknownVersionEvidence = true;
    } else if (versionBelongsToProgram(session.programVersionId) &&
      !versionIsCompatible(session.programVersionId)) {
      incompatibleSequenceEvidence = true;
    }
  }
  const directlyLinkedActivityIds = new Set(
    input.sessions.flatMap((session) =>
      session.externalActivityId === null ? [] : [session.externalActivityId]
    )
  );
  const classifiedSessions = input.sessions
    .filter((session) =>
      session.completionState !== "in_progress" &&
      session.programVersionId !== null && versionBelongsToProgram(session.programVersionId) &&
      session.programWorkoutPosition !== null &&
      session.localDate >= weekStart && session.localDate <= localDate
    )
    .map((session) => ({
      id: session.id,
      localDate: session.localDate,
      occurredAt: session.occurredAt ?? `${session.localDate}T23:59:59.999Z`,
      programVersionId: session.programVersionId!,
      workoutPosition: session.programWorkoutPosition!
    }));
  const classifiedExternal = input.externalActivities
    .filter((activity) =>
      !activity.sessionCovered && !directlyLinkedActivityIds.has(activity.id) &&
      activity.classification?.programId === input.program!.id &&
      versionBelongsToProgram(activity.classification.programVersionId) &&
      activity.classification.classification.kind === "program_workout" &&
      activity.localDate >= weekStart && activity.localDate <= localDate
    )
    .map((activity) => ({
      id: activity.id,
      localDate: activity.localDate,
      occurredAt: activity.occurredAt,
      programVersionId: activity.classification!.programVersionId,
      workoutPosition: activity.classification!.classification.kind === "program_workout"
        ? activity.classification!.classification.workoutPosition
        : 0
    }));
  const classified = [...classifiedSessions, ...classifiedExternal]
    .sort((left, right) =>
      left.localDate.localeCompare(right.localDate) ||
      left.occurredAt.localeCompare(right.occurredAt) || left.id.localeCompare(right.id)
    );
  if (input.externalActivities.some((activity) =>
    activity.localDate >= weekStart && activity.localDate <= localDate &&
    activity.classification?.programId === input.program!.id &&
    activity.classification.classification.kind === "program_workout" &&
    !versionIsCompatible(activity.classification.programVersionId)
  )) incompatibleSequenceEvidence = true;
  const cardio = cadence.lightCardio;
  const qualifyingCardio = cardio === null ? [] : input.externalActivities
    .filter((activity) =>
      !activity.sessionCovered && !directlyLinkedActivityIds.has(activity.id) &&
      activity.classification?.classification.kind !== "program_workout" &&
      activity.localDate >= weekStart && activity.localDate <= localDate &&
      qualifiesAsLightCardio(activity, cardio)
    )
    .sort((left, right) =>
      left.localDate.localeCompare(right.localDate) ||
      left.occurredAt.localeCompare(right.occurredAt) || left.id.localeCompare(right.id)
    );
  const todayEvidenceIds = [
    ...classified.filter((session) => session.localDate === localDate).map((session) => session.id),
    ...qualifyingCardio.filter((activity) => activity.localDate === localDate).map((activity) => activity.id)
  ];
  if (todayEvidenceIds.length > 0) {
    return {
      state: "complete_today",
      policyVersion,
      localDate,
      reason: "training_already_completed_today",
      evidenceIds: [...new Set(todayEvidenceIds)]
    };
  }

  const unclassified = input.externalActivities
    .filter((activity) =>
      !activity.sessionCovered && !directlyLinkedActivityIds.has(activity.id) &&
      activity.distanceMeters === null && activity.classification == null &&
      !(activity.fitSports?.length && activity.fitSports.every(sport => knownNonStrengthFitSports.has(sport))) &&
      activity.localDate >= weekStart && activity.localDate <= localDate &&
      activity.durationSeconds >= 1200
    )
    .sort((left, right) =>
      right.localDate.localeCompare(left.localDate) ||
      right.occurredAt.localeCompare(left.occurredAt) || right.id.localeCompare(left.id)
    )[0];
  if (unclassified) {
    const options = active.workouts.map((workout) => ({
      workoutPosition: workout.position,
      workoutName: workout.name
    }));
    const named = `Активность ${unclassified.localDate} — это силовая ${options
      .map((option) => `${option.workoutPosition} — ${option.workoutName}`)
      .join(", ")} или не по этой программе?`;
    return {
      state: "needs_classification",
      policyVersion,
      localDate,
      externalActivityId: unclassified.id,
      options,
      question: named.length <= 256
        ? named
        : `Активность ${unclassified.localDate} — какая тренировка активной программы или другое занятие?`
    };
  }

  const cardioCount = qualifyingCardio.length;
  const strengthCount = classified.length;
  const cardioTarget = cardio?.sessionsPerWeek ?? 0;

  if (unknownVersionEvidence || incompatibleSequenceEvidence) {
    return { state: "schedule_unavailable", policyVersion };
  }

  const sequenceHistory = [
    ...(input.priorClassified ?? []).filter((item) => item.localDate < weekStart),
    ...classified
  ].sort((left, right) =>
    left.localDate.localeCompare(right.localDate) ||
      left.occurredAt.localeCompare(right.occurredAt) || left.id.localeCompare(right.id)
  );
  const lastClassified = sequenceHistory.at(-1) ?? null;
  if (lastClassified !== null && !versionIsCompatible(lastClassified.programVersionId)) {
    return { state: "schedule_unavailable", policyVersion };
  }
  const sequence = cadence.workoutSequence;
  let nextPosition = sequence[0]!;
  let reason: Extract<NextTrainingStep, { state: "strength" }>["reason"] = "sequence_start";
  if (lastClassified !== null) {
    const index = sequence.lastIndexOf(lastClassified.workoutPosition);
    nextPosition = sequence[(index >= 0 ? index + 1 : 0) % sequence.length]!;
    const previous = sequenceHistory.at(-2);
    const comparablePrevious = previous && versionIsCompatible(previous.programVersionId)
      ? previous : null;
    const previousIndex = comparablePrevious ? sequence.lastIndexOf(comparablePrevious.workoutPosition) : -1;
    const expectedLast = previousIndex >= 0 ? sequence[(previousIndex + 1) % sequence.length] : null;
    reason = expectedLast !== null && expectedLast !== lastClassified.workoutPosition
      ? "sequence_reanchored_after_deviation"
      : "sequence_continues";
  }
  const workout = active.workouts.find((candidate) => candidate.position === nextPosition);
  if (!workout) {
    throw new DomainValidationError("cadence references a missing active workout");
  }
  const base = {
    state: "training_options" as const,
    policyVersion,
    localDate,
    recentProgress: {
      from: weekStart,
      to: localDate,
      targetMeaning: "guidance" as const,
      strengthCompleted: strengthCount,
      strengthTarget: cadence.strengthSessionsPerWeek,
      cardioCompleted: cardioCount,
      cardioTarget
    },
    lastStrengthLocalDate: lastClassified?.localDate ?? null,
    lastCardioLocalDate: qualifyingCardio.at(-1)?.localDate ?? null
  };
  const strengthOption = {
      programVersionId: active.id,
      workoutPosition: workout.position,
      workoutName: workout.name,
      reason
    };
  const cardioOption = cardio !== null ? {
      durationSeconds: cardio.durationSeconds,
      targetAverageHeartRateMin: cardio.targetAverageHeartRateMin,
      targetAverageHeartRateMax: cardio.targetAverageHeartRateMax,
      warmupSeconds: cardio.warmupSeconds,
      workSeconds: cardio.workSeconds,
      cooldownSeconds: cardio.cooldownSeconds
    } : null;
  return { ...base, strength: strengthOption, lightCardio: cardioOption };
}
