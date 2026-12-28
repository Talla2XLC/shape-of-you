---
id: "architecture-api-connections"
kind: architecture
title: "Connections API"
status: accepted
tags:
  - "api"
  - "integrations"
  - "oauth"
  - "privacy"
---

# Connections API

## Summary

The website exposes authenticated direct `Garmin` personal-key linking only.
It uses API-owned typed import, consent, sync evidence and erasure boundaries.
Connecting enables rolling synchronization; older history is requested separately.
Direct linking, typed import and the sole-account operational transfer are
verified on staging; see the [delivery evidence](../operations/temporary-vm-deployment.md).
Legacy Intervals and transition APIs remain for compatibility and approved
operations, but have no browser management surface or browser requests.

## Content

### Direct Garmin

The user creates a Personal API key in Garmin settings, pastes it into the
masked field, and connects with explicit import consent. Successful token
exchange and an authenticated profile read are sufficient: an account without
health or activity records remains connected with no data. No initial watch
sync or external account ID is required from the user. When documented record IDs are available, external identity
is bound before domain writes; a different account
after key rotation cannot silently merge with retained facts.

Endpoints under `/v1/integrations/garmin-personal` are `GET` status and `POST`
`check`, `connect`, `disconnect`, and `historical-import`. `check` creates no
connection or facts. `connect` accepts `{ apiKey, consent: true }`; mutation
bodies are Person-bound and CSRF-protected. Safe responses are `no-store` and
never contain credentials or external account IDs. Key checking is bounded to
five attempts per Person per minute within one API process.

`POST /v1/integrations/garmin-personal/sync` accepts no input (an empty JSON
object is also allowed), requires the existing browser session/same-origin CSRF
guard, and returns `202` with the safe connection projection. It advances the
existing rolling-import due time under the Person lock; it never runs provider
requests inside HTTP or restarts historical import. Repeated requests join
queued/running work without replacing the lease. A new manual attempt observes
a minimum 60 seconds after the previous completed attempt and preserves provider
failure backoff. Disconnected, revoked, erasing or otherwise denied connections
cannot schedule work; unavailable runtime returns `503`.

Direct status includes `sync.state` (`scheduled`, `queued`, `running`, `blocked`)
and nullable `sync.nextAttemptAt`, derived from existing admission/due-time/lease
state. A running lease is scheduling evidence, not proof of successful import.
The website exposes **Sync now**, refreshes status every five seconds while
waiting/running and every thirty seconds otherwise, and distinguishes acceptance
from an actual newer attempt's success/failure. Queue/worker state survives page
reload. During a rolling deployment an older API without this metadata leaves
manual sync disabled instead of inventing availability. See the
[manual sync ADR](../../adr/20261122-request-garmin-sync-through-existing-worker.md).

Database plus the integration encryption key ring/active key ID enable direct
linking independently of Intervals OAuth settings. Personal keys are encrypted
at rest; access tokens stay in a bounded memory cache scoped to connection and
consent generation. Rotation/disconnect invalidate old scopes. The browser
clears its key field after success, cancellation or unmount and never persists
it. Local disconnect stops import and discards the key; revoking the key in
Garmin remains the account owner's separate action. Imported-data deletion
continues through the existing fresh-passkey erasure flow.

Direct normalization includes confirmed overnight HRV, overall sleep score,
sleep stages/need/naps, night minimum SpO2, stress, daily respiration/SpO2,
energy/movement, fitness-age and VO2max summaries, typed Nutrition totals,
weight/body composition, and activity/FIT measurements. Only verified wire
units are mapped; absent categories remain unknown. Body Battery prefers the
latest real timestamped sample; a separate date-only latest remains available
without an invented measurement time. Garmin exercise load has its own basis,
separate from Intervals relative training stress and TSS. See the [typed Garmin data ADR](../../adr/20261120-import-complete-useful-garmin-personal-data.md).

Fresh Garmin consent explicitly names Recovery, Training, Physical State and
Nutrition. Legacy integration grants retain only Recovery/Training scopes.
Every writer fences the exact Person, connection, consent generation, source
bounds and accepted erasure. Failed primary-source groups preserve prior
facts and hold their own historical cursor. Authoritative empty groups
clear only their own fields. Account identity is checked whenever documented
record IDs are available; authenticated identityless categories never invent ID.

Watch imports run independently of weigh-ins. The rolling request includes the
Person's current day when ahead of the cutover clock. Watch data takes priority
over weight, nutrition logs and Fitness Age. A throttle stops new reads and
leaves unfinished FIT downloads for a later pass.

On a partial rolling pass, verified changes advance the last data timestamp,
while the last complete sync stays unchanged. Only
facts linked to the latest normalized Garmin receipt for that day and consent
are confirmed. ZIP files are validated and decoded in memory.

The same worker can process one historical window of up to fourteen days
after a partial rolling pass if the provider still accepts requests.
[Garmin history cursors](../../adr/20261228-track-garmin-history-by-source.md)
advance per source. The worker groups equal dates and rotates between
different dates by oldest attempt. A separate chart replay may read daily
summaries to verify ownership without importing those summaries. An
owner-labelled HRV range can confirm absence of HRV even when the daily
summary fails. Withdrawing an anonymous chart point requires a record
identifying the owner on that date. An empty HRV range cannot supply it.
A successful rolling pass cannot confirm missing fields on an older
historical receipt. Missing pointers outside the guaranteed rolling window
remain unknown. The public
date only advances when all sources have crossed it. Empty windows advance
their sources and do not end the scan. No extra connection or user action
is required for existing jobs.

Rolling weigh-in reads extend their transport upper date when a new local day
has begun elsewhere in the world. The cutover ownership boundary and the
other endpoint windows retain their original semantics. Garmin's fresh
profile and the measurement's paired timestamps resolve local time without
requiring reconnection. See the [Garmin measurement timezone ADR](../../adr/20261220-preserve-garmin-weigh-in-local-time.md).

The backend rejects competing provider activation under the same Person lock,
including retained imported evidence after disconnect. A disconnected empty
Garmin connection does not hide an active Intervals connection from Coach.
The UI protects successful mutations from delayed status-poll responses.

### Scheduled Intervals to Garmin transition

TASK-0181 adds an explicitly consented future-day transition while preserving
existing facts, IDs, provenance and workout links. The implementation and its
three API migrations are deployed to staging as release `47ba3f3`; journal v2,
readiness and smoke are verified. See the [delivery evidence](../operations/temporary-vm-deployment.md).
The retained transition API requires its owner-selected future date and
explicit coverage acknowledgement. TASK-0182 separately completed the approved
sole-account operational transfer for the current day; the public future-day
gate remains intact. See the delivery evidence above.

Under `/v1/integrations/garmin-personal/cutover`, `GET` reads safe status and
`POST preview`, `schedule`, `retry`, and `cancel` operate on the authenticated
Person. The preview fixes the future local date and timezone, the fourteen-day
source drain deadline and explicit capability gaps. Capability version
`garmin-cutover-v2` recognizes confirmed HRV, sleep-score and manufacturer
mapping. Intervals normalized load still has different semantics, and original
FIT availability is verified per candidate; these remain explicit when relevant. Candidate inspection
validates any available original FIT without storing domain facts. A refreshed
`coverage_changed` preview requires renewed consent and waivers. Failed activation
can retry using the encrypted pending
key. Expired or revoked keys use the ordinary authorization-required renewal flow.

Wellness ownership follows the provider calendar date; activity ownership
follows the parent's UTC start. FIT/details and derived Recovery inherit that
parent. Intervals retains the old period and refreshes a fixed fourteen-day
tail during the drain; an already requested older history job can continue
only until its deadline. Garmin starts at the boundary and catches up only
within its new period. `historicalImport.scopeFromDate` exposes the job's real
lower bound. Coach selects delivery by the effective date. Consent and policy
are rechecked before requests and under the Person lock before writes.

States are `scheduled`, `draining`, `active`, `failed`, and `cancelled`.
Cancellation is allowed before activation. Activation commits forward-only
authority, including when no Garmin facts have arrived. It requires a durable
sealed journal-v2 proof for the exact immutable bounds. Missing proof produces
`journal_not_ready`, releases provisional fences and keeps the source working.
Restored policies expose `restore_suppressed`, disable both writers and require
approved operational recovery. See the [restore runbook](../operations/postgresql-backup-and-restore.md).

### Garmin via Intervals.icu

These retained server contracts support legacy connections and approved
operations. The website offers neither Intervals authorization nor transition
management; new users connect Garmin directly.

Endpoints:

- `GET /v1/integrations/garmin-intervals` returns the safe connection
  projection;
- `POST /v1/integrations/garmin-intervals/authorization` starts authorization
  for a validated same-origin return path;
- `GET /integrations/intervals-icu/callback` consumes success or denial state
  and redirects without exposing the authorization code;
- `POST /v1/integrations/garmin-intervals/historical-import` explicitly starts
  or resumes the authenticated Person's historical import;
- `POST /v1/integrations/garmin-intervals/disconnect` revokes local consent and
  stops new imports before best-effort remote disconnect.

The status projection contains lifecycle (`unavailable`, `connecting`,
`active`, `degraded`, or `disconnected`), bounded `failureCode`, and
`lastAttemptAt`, `lastSuccessfulSyncAt`, `lastDataAt`, `connectedAt`, and
`disconnectedAt`. Its nested `historicalImport` projection exposes only the
bounded status (`not_requested`, `running`, `completed`, or `failed`), the date
reached by the backwards cursor, safe timestamps, and a bounded failure code.
It never contains credentials or provider response bodies.

Historical import walks backwards in durable windows of at most 180 days,
stopping at `2000-01-01`. Only one due window is handled per worker claim so
rolling synchronization remains the priority. Transient provider failures keep
the historical job resumable and schedule a later retry without degrading the
connection itself. Repeated windows reuse the normal inbox, typed correction,
and deduplication paths for Recovery and Training.

Historical claims, rolling status updates, and typed writes are fenced by the
current consent generation. A worker holding an old provider response cannot
write facts, claim newly requested history, advance its cursor, or overwrite
sync status after disconnect and reauthorization.

Each successfully normalized wellness delivery is also bound to the active
consent generation and to one immutable inbox receipt. Reauthorization keeps
the stable connection and retained Recovery history, but it does not inherit
delivery confirmation from the revoked consent. Until the first current-
consent receipt is normalized, retained values remain readable only as
unconfirmed local facts. A repeated checksum under a new consent confirms the
existing fact without creating a duplicate observation; a changed value still
uses the normal immutable correction path. Retries, including `A -> B -> A`,
are fenced by the exact normalization attempt rather than checksum alone.

The wellness request uses an explicit Intervals.icu field whitelist. Supported
values are sleep duration, sleep score, resting heart rate, average sleeping
heart rate, HRV rMSSD, SpO2, respiration rate, and separate daily Body Battery
minimum and maximum, plus optional integer daily steps. They become
provider-neutral typed Recovery observations; steps use `steps/count` and
preserve the wellness `updated` instant for partial-day `asOf`. An absent steps
field creates no zero, coverage requirement, or user prompt. Completed-day
counts may inform a personal baseline while current-day counts remain partial.
Unknown provider fields and raw response JSON are discarded at the adapter
boundary.

Garmin Body Battery is not a standard Intervals field. The athlete must enable
Garmin wellness download in Intervals.icu and configure custom wellness fields
with the exact codes `BodyBatteryMin` and `BodyBatteryMax`. Historical values
become available to Shape of You only after Intervals itself has downloaded
them and a historical-import job is explicitly requested through the retained API.

Field presence in Garmin Connect does not guarantee delivery through
Intervals.icu. Sleep stages, overnight minimum SpO2, Garmin readiness or stress,
skin temperature, and Garmin nightly respiration are not inferred or stored
without a documented Intervals value. Missing supported values remain coverage
gaps rather than fabricated observations.

Disconnect retains imported facts. Deleting imported connection data remains a
separate fresh-passkey Recovery erasure action and follows the fail-closed
journal lifecycle. Failed remote disconnect is retried independently while
local import stays disabled.

The Connections page presents only Garmin, safe degraded reasons, labelled
synchronization timestamps, and separate key update, disconnect and historical
import actions. The content has scoped responsive spacing and a bounded reading
width. Imported-data deletion remains a distinct outlined danger action with
fresh passkey confirmation. Browser storage never holds personal keys.
Privacy labels retained legacy connections as historical imports while preserving
their exact identity, timestamps and erasure target; stored provenance is unchanged.

Connections remains the website surface for direct Garmin lifecycle management. Progress
shows provider-neutral coverage of the resulting typed Person facts and does
not expose connection controls or imported-record counts.

## Evidence

- `TASK-0179` independent local Quality and Architecture Review acceptance;
  direct PostgreSQL/HTTP, fake-provider and browser race checks.
- Integration contracts, API unit/PostgreSQL tests, and Web Playwright flow.
- `TASK-0101`, `TASK-0106`, and `TASK-0110` independent Quality acceptance.
- `TASK-0120` consent-generation, attempt-receipt, correction, and stale-worker
  integration acceptance.

## Decisions

- [Request direct Garmin sync through the existing worker](../../adr/20261122-request-garmin-sync-through-existing-worker.md)
- [Garmin-only browser management](../../adr/20261121-retire-intervals-browser-management.md)
- [Future-day Intervals to Garmin transition](../../adr/20261120-switch-intervals-to-garmin-with-date-boundary.md)
- [Compatible journal v2 restore bounds](../../adr/20261120-preserve-cutover-bounds-in-erasure-journal-v2.md)
- [Direct Garmin Personal API linking](../../adr/20261118-connect-garmin-personal-api.md)
- [Garmin through Intervals.icu](../../adr/20260907-connect-garmin-through-intervals-icu.md)
- [Import Intervals.icu history only on user request](../../adr/20260911-import-intervals-history-only-on-user-request.md)
- [Automatic day context and optional daily movement](../../adr/20260917-automate-day-context-and-use-optional-daily-movement.md)
- [Import supported Intervals wellness as typed Recovery](../../adr/20260912-import-supported-intervals-wellness-as-typed-recovery.md)
- [Provider-neutral profile data coverage](../../adr/20260913-show-provider-neutral-profile-data-coverage.md)
- [Recovery retention and authenticated connection erasure](../../adr/20260903-enforce-recovery-retention-and-authenticated-connection-erasure.md)
- [Consent-scoped Recovery delivery evidence](../../adr/20260919-bind-recovery-delivery-to-consent-generation.md)

## Open questions

- Long-running Garmin historical-backfill observation remains separate from
  the verified sole-account transition and rolling typed import. Supplemental
  Terms agreement was confirmed by the operator on 2026-11-18.
- Intervals.icu history availability, Supporter/dormancy policy, provider rate
  limits, and live long-running backfill observation.
- Production activation, migration application, deployment, and VM verification
  require separate operator approvals.

## Related material

- [Recovery](../domain/recovery-and-readiness.md)
- [Training](../domain/training-and-performance.md)
- [Backend runtime](../architecture/backend-runtime.md)
- [Deployment](../architecture/deployment.md)
