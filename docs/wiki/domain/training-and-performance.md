---
id: "domain-training-and-performance"
kind: domain
title: "Training and Performance"
status: draft
tags:
  - "domain"
  - "training"
---

# Training and Performance

## Summary

Training separates shared exercise definitions, Person-owned programs,
performed workouts, external activity facts, and derived results. A program is
not proof of execution, and recommendation acceptance never mutates it
automatically.

## Content

Coach decides recommendations and consented changes from relevant facts and user
reports. `save_confirmed_training_program` preserves untouched fields and activates
an immutable version under the existing Person lock, refs and optimistic expectation.
It has no training-count, RIR, Recovery, increment cap or next-A/B eligibility.
Its canonical result verifies success without mandatory read-back. Legacy narrow
progression commands retain historical rules but are not the new Coach route.
See the [knowledge-store ADR](../../adr/20261009-let-coach-propose-working-weight-from-history.md).

Confirmed saves update the existing program unless `newProgramId` explicitly
requests a distinct identity. This mode requires `expectedActiveVersionId` plus
the existing active id/lock expectation, atomically replaces activity, and keeps
all previous versions and sessions. The new UUID is a durable retry key compared
against immutable version 1; retries never reactivate a later inactive program.
`complete_training_program` removes the exact program's active pointer while
preserving its current draft and history. Completion is reversible inactivity,
not deletion or a terminal status. `list_training_programs` and
`get_training_program_version` expose bounded Person-owned history and exact
immutable snapshots independently of active state. See the
[program lifecycle ADR](../../adr/20261108-complete-and-replace-training-programs-through-coach.md).
Local lifecycle implementation is independently verified and delivered to staging
by Promote 42581498688. The ChatGPT web catalog was refreshed and prompted synthetic Coach scenarios
were accepted. These scenarios do not replace transaction tests or guarantee
longitudinal recommendation quality.


- `Exercise` has stable identity and immutable ExerciseVersions; aliases and
  equipment are overlays; private exercises have an owner.
- Confirmed-program persistence resolves only exact accessible current
  ExerciseVersions and enabled Person aliases. A missing exact definition is
  created as Person-private version 1 in the same transaction as program
  activation; ambiguity performs no writes, and similar definitions are never
  substituted or published automatically.
- `TrainingProgram` belongs to Person and contains immutable versions with
  ordered workouts/assignments pinned to ExerciseVersion and target load,
  sets, repetitions, and RIR. A version may also own a closed typed
  `rolling_weekly` cadence with an ordered workout-position cycle, weekly
  strength target, and optional typed light-cardio target. At most one version
  is active; legacy versions without cadence remain valid and are never inferred
  from free text.
- Immutable `WorkoutSession` contains performed exercises and individual sets
  with reported measurements and `completionState = in_progress | completed`.
  Exercise identity and load basis may be unknown; reported labels are retained.
  Empty sets mean confirmed performance with unknown sets, and a partial set
  requires at least one measurement. Unknown never means zero. Day-only facts
  retain null occurrence time. It may pin the exact program-workout position.
  Append-only correction replaces the full session under Person lock with
  predecessor and idempotency checks. Only completed facts count toward cadence,
  progression, personal records, completion assessments, and session-volume
  projections; resolved exercise identity and measured evidence are additionally
  required for exercise-specific results.
- `TrainingRepository` also owns immutable connection-linked activity facts
  imported from Intervals.icu or direct Garmin Personal API. They retain typed duration, distance, training
  load, heart-rate summary, device name, provider identity, and normalized
  checksum rather than a raw provider payload. Garmin attribution is set only
  when device metadata identifies Garmin.
  Direct Garmin summaries round fractional timer seconds to the integer contract,
  leave unconfirmed load/device metadata null, and do not infer device attribution
  from account ownership. Original ZIP files are bounded and verified before
  the existing FIT decoders; raw archives are not retained. Provider identity
  remains connection-scoped; cross-provider history is never auto-merged.
- Repeated external identity plus checksum is a no-op. Changed content creates
  an immutable successor, including a later return to a previously seen value.
  Current reads expose only the latest fact.
- Training owns immutable `ExternalActivityDetails` versions over the stable
  activity lineage and current connection/consent generation. One bounded
  normalized JSONB payload holds standard FIT sessions, records, laps, and timer
  events. Supported measurements include HR, speed, distance, cadence, power,
  altitude, temperature, respiration, vertical oscillation, stance time, and
  step length. Raw files, routes, GPS, and arbitrary provider fields are not
  stored. Unchanged checksum/normalizer is a no-op; changed files append details
  even when the summary is unchanged. Successful absence replaces prior data;
  failed decoding preserves the last valid version. Existing IntegrationInbox
  receipts retain a closed diagnostic and actual attempt time, so an unattempted
  receipt cannot erase an earlier failure. Reads expose only current authorized
  consent and erasure cascades through detail versions. The official SDK cannot
  decode compressed timestamp headers; these files return `unsupported_fit`.
  See the [FIT details ADR](../../adr/20261004-import-fit-activity-details-for-coach.md).
- `ExternalActivityProgramClassification` is a separate Training-owned
  append-only fact over the stable correction lineage of one imported activity.
  It pins the exact active TrainingProgramVersion and records either one
  `program_workout` position or `not_program_workout`. An identical retry is a
  semantic no-op; a changed answer appends a successor rather than overwriting
  user authority.
- Initial classification uses the expected Person-local date and recomputes the
  same exact `needs_classification` projection under the Person lock. It writes
  only when the expected current activity is still the date-scoped pending
  target for the expected active program/version/lock. The expected date belongs
  to the context displaying the question, which can differ from the event date.
  Stale authority, a
  different pending activity, a future or old-week activity, or a newly created
  session fails closed without a partial write.
- A separate Person-scoped association identifies one external activity as
  evidence for a detailed WorkoutSession. Training creates it for an explicit
  link, exact shared source identity, or a previously confirmed external title
  for the session's exact program version/workout position. A Person-confirmed
  generic Garmin strength recording mode can also link a detailed session,
  including one outside the active program, when type, exact date, close start,
  and reciprocal uniqueness agree. A completed manual report without start
  can instead link a unique full-date pair under `reported_strength_day`, using
  performed strength evidence or an exact immutable strength program workout.
  The confirmed mode and compatible provider evidence remain mandatory; known
  timestamp conflicts are not bypassed. Provider time remains external.
  The generic title never identifies A/B.
  Nearby times or venue alone do not authorize a link. Title trust and the
  recording mode are revocable Person-owned authority, never an implicit
  program edit or activity classification. Training asks about the exact pair
  when evidence is ambiguous; a direct answer creates an explicit association.
  A historical activity blocking today's next step exposes its exact pending
  pair in today's context, independently of the recent-history display limit.
  The lookup stays within the policy week; ambiguous pairs require explicit confirmation;
  Coach resolves the pair before classifying the same activity separately.
  Current corrections and late imports recheck automatic links. One linked
  pair counts as one training occurrence; external load remains external,
  while performed sets remain in the session. A linked session takes
  precedence over external classification.
  Provider correction retains classification through the stable lineage;
  connected-data erasure removes association and classification without
  mutating the session. See the
  [natural-report association ADR](../../adr/20261007-match-natural-workout-reports-with-provider-evidence.md).
- `NextTrainingStep` is a deterministic read projection over active cadence
  and current Training facts. Current `training-next-step-v5` exposes
  progress against active-program cadence over seven inclusive Person-local
  dates. The daily context supplies a separate count of confirmed Person-wide
  strength occurrences.
  Frequency targets are guidance and do not close the exact next strength or
  programmed cardio option. Coach chooses the activity from current Recovery,
  recent load, user intent, and training gaps; alternation is a contextual
  preference. `complete_today` and identity/version uncertainty describe the stored
  projection; they do not forbid Coach advice or consented changes. A/B continues from the last compatible classified event even
  outside the window; missed days never skip positions. Explicit repeats or
  reordering become the anchor. Local date precedes instant when ordering
  mixed date-only and timed events. Same-program earlier versions contribute
  to frequency but anchor A/B only with compatible cadence and exercise
  identities. Linked summaries and sessions count once. An unresolved
  activity that could affect the sequence produces one bounded, neutral
  question. Known non-strength FIT sports can rule out this question even
  when the provider records no distance. External strength advances only
  cadence, never exercise, set, load, personal-record, or progression evidence.
  Legacy v1-v4 snapshots retain their original calendar-week meaning. See the
  [rolling guidance ADR](../../adr/20261004-use-rolling-training-frequency-as-coach-guidance.md).
- The daily context exposes current Garmin episodes over seven local dates.
  The FIT sport comes from the current detail version for the active training
  consent. It describes the activity modality. Current links and potential
  timing overlaps are reported as evidence for interpreting the episode.
  See the [dated recovery and activity ADR](../../adr/20261205-expose-aerobic-evidence-and-recent-subjective-recovery.md).
- A confirmed replacement may preserve an A/B cycle by starting its cadence
  at the agreed next position. The recorded sessions retain their owning
  program versions. Once the new program has a compatible completed workout,
  that fact supplies the anchor for the next position. See the
  [daily training context ADR](../../adr/20261204-distinguish-training-load-program-progress-and-recovery-notes.md).
- Profile coverage unions current completed WorkoutSession and external activity dates.
  One Person-local date is counted once regardless of source, and a date without
  a workout is not described as a missed training day.
- The live personal-baseline reader exposes current Person-owned training-load
  history, current completed-session counts, and external activity counts without
  zero-filling missing dates. Internal WorkoutSessions and connection-backed
  activity facts remain distinct evidence streams. External load carries a
  provider-neutral typed `loadBasis` and `loadBasisVersion`; personal comparison
  is available only when every selected fact has the exact same pair and the
  history spans the required calendar interval. Missing or incompatible
  semantics make the comparison unavailable while absolute safeguards remain.
  No domain rule branches on provider identity. Coaching does not guess the
  historical active TrainingProgram; it evaluates `program_absent` and
  `program_present` branches. The branch sentinel is process-local and never
  becomes a domain fact or identifier.
- `PersonalRecord` is a projection over current sets: highest weight, then more
  repetitions on ties.
- Compatibility-only `TrainingProgressionGuidance` is a read-only projection for an exact active
  program version and workout position. It uses only the two latest current
  detailed `WorkoutSession` facts through the requested Person-local date,
  excluding future instants and superseded sessions. It compares the first
  prescribed working sets' actual external weight, repetitions, and RIR with
  the prescription. One eligible session can suggest one more repetition per
  set within the range. Two consecutive eligible sessions at the upper bound
  can suggest only the program's explicit increment, capped at 10% and 5 kg.
  A single latest session can also qualify when all prescribed sets reach the
  upper bound at the assigned external weight and every RIR meets
  `max(3, targetRir + 2)` with an explicit target RIR. This path reports only
  that session as evidence; a merely easy feeling does not supply numeric RIR.
  Missing or conflicting sets, duplicate exercise prescriptions without a
  performed-assignment identity, and bodyweight or assisted loads fail closed.
  The projection exposes the target and actual sets for explanation; imported
  Garmin strength remains occurrence evidence only.
- Legacy weight progression candidates use the same shared one- or two-session predicate and exact
  workout position. Acceptance rechecks the candidate and creates a new
  inactive program version; explicit activation is separate. A distinct
  confirmed working-weight command requires current ready Recovery, an exact
  current-day proposal and active version, and a fresh Person-locked evidence
  check. It atomically activates a successor changing one prescription weight
  and records a typed `TrainingProgramWeightChange` audit fact, retaining one
  or two exact evidence session references. Stale, unsafe,
  bodyweight, and assisted proposals cannot use this command.

Scheduled provider transitions retain activity IDs and existing workout links.
Activity ownership follows the parent's UTC start at the configured boundary;
FIT/details and derived Recovery retain that owner even when the activity ends
in the next period. No cross-provider merge or target backfill before the
boundary is performed. See the [Connections contract](../api/connections.md).

## Evidence

- Training schema, API, and integration tests.

## Decisions

- [Direct Garmin Personal API linking](../../adr/20261118-connect-garmin-personal-api.md).
- [Coach knowledge-store boundary](../../adr/20261009-let-coach-propose-working-weight-from-history.md).

- [Incomplete fact capture and contextual Coach replies](../../adr/20261002-capture-incomplete-facts-and-use-contextual-coach-replies.md).

- [Training ADR](../../adr/20260731-model-versioned-training-programs-and-immutable-workout-sessions.md).
- [Training density and version changes ADR](../../adr/20260926-account-for-training-density-and-program-version-changes.md).
- [Confirmed working-weight change](../../adr/20260929-confirm-working-weight-increase-atomically.md).
- [Garmin through Intervals.icu](../../adr/20260907-connect-garmin-through-intervals-icu.md).
- [Provider-neutral profile data coverage](../../adr/20260913-show-provider-neutral-profile-data-coverage.md).
- [Hybrid personal baselines for daily assessment](../../adr/20260915-use-hybrid-personal-baselines-for-daily-assessment.md).
- [Counterfactual v1 replay with explicit ambiguity](../../adr/20260915-replay-daily-assessment-v1-with-explicit-ambiguity.md).
- [Balanced personal-baseline activation in daily assessment v2](../../adr/20260917-activate-balanced-personal-baselines-in-daily-assessment-v2.md).
- [Atomic exercise resolution during confirmed program save](../../adr/20260922-resolve-training-program-exercises-atomically.md).
- [Rolling cadence and Training-owned next step](../../adr/20260922-own-rolling-training-cadence-and-next-step-in-training.md).
- [Cross-week training sequence](../../adr/20260927-continue-training-sequence-across-weeks.md).
- [Imported activity classification](../../adr/20260923-classify-imported-strength-activity-against-training-program.md).
- [Proof-based session/activity links](../../adr/20260925-link-proven-workout-sessions-to-external-activities.md).
- [Single-session high-reserve progression](../../adr/20261006-allow-single-session-high-reserve-progression.md).

## Open questions

- Model guidance quality for bodyweight/assisted progression, richer exercise substitutions, external
  catalog source/moderation, and live Intervals.icu activity-contract
  validation.

## Related material

- [Training API](../api/training.md)
- [Coaching](coaching-and-decision-support.md)
- [Recovery](recovery-and-readiness.md)
