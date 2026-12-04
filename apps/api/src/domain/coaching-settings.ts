import type {
  AdaptiveCoachingRulesSnapshot,
  CoachingPreferenceEdit,
  CoachingPreferenceKey,
  CoachingPreferences,
  CoachingSettingsSnapshot
} from "@shape-of-you/contracts";

/** Rejection reasons safe to present without exposing storage or authorization details. */
export type CoachingSettingsRejection =
  | "stale_revision"
  | "idempotency_key_reused"
  | "duplicate_preference"
  | "preference_exists"
  | "preference_missing"
  | "revision_exhausted";

/** A known rejection before commit, optionally identifying the affected preference. */
export class CoachingSettingsRejectionError extends Error {
  public constructor(
    public readonly reason: CoachingSettingsRejection,
    public readonly key?: CoachingPreferenceKey
  ) {
    super(reason);
  }
}

/** Applies an atomic set of typed edits or rejects duplicate and incompatible operations. */
export function editCoachingPreferences(
  current: CoachingPreferences,
  edits: readonly CoachingPreferenceEdit[]
): CoachingPreferences {
  const updated = { ...current };
  const seen = new Set<CoachingPreferenceKey>();
  for (const edit of edits) {
    if (seen.has(edit.key)) throw new CoachingSettingsRejectionError("duplicate_preference", edit.key);
    seen.add(edit.key);
    const exists = Object.hasOwn(current, edit.key);
    if (edit.action === "add" && exists) throw new CoachingSettingsRejectionError("preference_exists", edit.key);
    if (edit.action !== "add" && !exists) throw new CoachingSettingsRejectionError("preference_missing", edit.key);
    if (edit.action === "remove") {
      delete updated[edit.key];
    } else {
      Object.assign(updated, { [edit.key]: edit.value });
    }
  }
  return updated;
}

/** Advances the persisted PostgreSQL integer revision without overflow. */
export function nextCoachingSettingsRevision(current: number | null): number {
  if (current === 2_147_483_647) throw new CoachingSettingsRejectionError("revision_exhausted");
  return (current ?? 0) + 1;
}

/** Projects the unchanged legacy rule shape, with the current shared revision. */
export function legacyAdaptiveRules(settings: CoachingSettingsSnapshot): AdaptiveCoachingRulesSnapshot | null {
  return settings.revision !== null && settings.adaptiveRules !== null
    ? { revision: settings.revision, rules: settings.adaptiveRules }
    : null;
}
