import type { LegacyWorkoutSession, PersonalRecordList, WorkoutSession } from "@shape-of-you/contracts";
import { ConflictError } from "../domain/errors.js";

function isLegacyWorkoutSession(session: WorkoutSession): boolean {
  return session.completionState === "completed" && !session.exercises.some((exercise) =>
    exercise.exerciseId === null || exercise.exerciseVersionId === null || exercise.loadBasis === null ||
    exercise.sets.some((set) => set.reps === null && set.durationSeconds === null && set.distanceMeters === null)
  );
}

/**
 * Projects a completed fact into the frozen legacy output.
 * @throws ConflictError when the performed work cannot be represented by a legacy client.
 */
export function legacyWorkoutSession(session: WorkoutSession): LegacyWorkoutSession {
  if (!isLegacyWorkoutSession(session)) {
    throw new ConflictError("WorkoutSession requires the V2 read contract; no facts were omitted");
  }
  const legacy = { ...session };
  delete (legacy as Partial<WorkoutSession>).completionState;
  delete legacy.effectiveStart;
  return legacy as LegacyWorkoutSession;
}

/** Preserves every item, or fails the entire legacy list explicitly. */
export function legacyWorkoutList(list: { readonly items: readonly WorkoutSession[] }) {
  return { items: list.items.map(legacyWorkoutSession) };
}

/** Projects compatible items for MCP clients with a frozen legacy output schema. */
export function mcpLegacyWorkoutList(list: { readonly items: readonly WorkoutSession[] }) {
  return { items: list.items.filter(isLegacyWorkoutSession).map(legacyWorkoutSession) };
}


/** Rejects date-only record precision that the legacy strength-record output cannot express. */
export function legacyPersonalRecords(list: PersonalRecordList) {
  return { items: list.items.map((item) => {
    if (item.occurredAt === null) throw new ConflictError("PersonalRecord requires the V2 read contract");
    return { exerciseId: item.exerciseId, exerciseVersionId: item.exerciseVersionId, exerciseLabel: item.exerciseLabel,
      sessionId: item.sessionId, performedSetId: item.performedSetId, weightKg: item.weightKg, reps: item.reps, occurredAt: item.occurredAt };
  }) };
}
