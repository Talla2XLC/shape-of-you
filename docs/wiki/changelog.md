---
id: "changelog"
kind: roadmap
title: "Change log"
status: draft
tags: []
---

# Change log

## Summary

The project knowledge baseline was created on 2026-07-28. Core DEV-023 backend
verticals, asynchronous Intake foundations, always-live daily composition,
and the controlled DEV-024 migration/import path are implemented. The staging
ChatGPT operations now use one MCP-only writer and staging PostgreSQL is
operational authority. Google Sheets is an unchanged, non-authoritative frozen
legacy workbook retained as an indefinite read-only reference. Production
parsing, rollback operations, and production deployment remain separate stages.

## Content

### 2026-12-28 — Garmin watch imports during travel

The [Garmin importer](api/connections.md) includes the current local day
and reads watch data independently of weigh-ins. A malformed measurement
no longer prevents publication of valid groups. Partial passes preserve
unconfirmed facts. [Per-source history](../adr/20261228-track-garmin-history-by-source.md)
retries incomplete windows independently. Temporary verification outages
no longer trigger an [MCP authorization challenge](architecture/identity-and-external-tool-access.md).

### 2026-12-20 — Garmin weigh-in timezones across travel

Garmin weigh-ins now retain the local date and timezone or observed UTC offset
of the measurement. The completed cutover timezone is used for ownership checks.
The rolling weight transport includes the latest local day independently of
the other endpoints. Reconciliation corrects existing weight and composition
facts through their existing version chains. See the
[Garmin measurement timezone ADR](../adr/20261220-preserve-garmin-weigh-in-local-time.md).

### 2026-12-15 — Garmin body composition in morning reports

The Garmin Personal API importer reads individual weigh-ins and maps weight,
BMI, and available body fat and water percentages. The morning report reads
same-day composition through MCP. Muscle and bone mass remain unknown until
the source units are verified on an Index S2 measurement. See the
[Garmin scale import ADR](../adr/20261215-import-garmin-scale-body-composition.md).

### 2026-12-04 — Adaptive morning coaching

TASK-0190 adds scope-protected MCP management of versioned PhysicalGoal records
with atomic activation and exact write replay. TASK-0191 adds a Person-wide
seven-day strength count and current context notes to the daily response.
Confirmed replacement programs can start at the agreed next A/B position
while retaining historical ownership. Independent local Quality and
Architecture Review passed.

TASK-0189 adds Person-scoped Coaching preference edits, an effective change
history, and exact write receipts through MCP. The daily context includes
current preferences and active PhysicalGoal versions and retains the legacy
adaptive rules field. Independent local Quality and Architecture Review
passed. See the [accepted ADR](../adr/20261204-evolve-person-coaching-settings.md).

TASK-0188 stores Person-owned coaching rules in PostgreSQL and exposes the
current revision in daily context across authorized chats. Coach recommends
one activity using recovery, training, nutrition, and seven local dates of
observed load and moderate aerobic activity. Training retains authority for
the program and A/B sequence. Independent Quality and Architecture Review
passed. See the [accepted ADR](../adr/20261204-persist-adaptive-coaching-rules.md).

Identity now gives expired OAuth consent requests a restart page. The
PostgreSQL integration suite covers submitting an expired form and completing
a fresh reconnect with the full connector scope set and refresh token.

### 2026-11-30 — Workout history and contextual coaching

TASK-0187 keeps incomplete workout reports readable and orders recent history
by workout date and effective start before applying the limit. The first report
provides a provisional timestamp. A linked Garmin activity supplies the
recorded start while retaining the original report. Coach can recommend a
specific activity from recent training, recovery and the available venue
without an active program. Independent Quality and Architecture Review passed.
See the [accepted ADR](../adr/20261130-use-reported-workout-evidence-and-contextual-coaching.md).

### 2026-11-29 — Dietary fiber, ethanol, and recent energy balance

TASK-0186 adds dietary fiber and ethanol evidence to versioned Nutrition
snapshots, a Person-specific fiber target, and independent nutrient coverage.
Coach reports ethanol energy within total calories and compares recorded
intake with Garmin daily expenditure across seven previous local dates,
alongside weight averages and coverage. Historical nutrition values are
preserved. The API migration and both deployables passed isolated checks.
See the [accepted ADR](../adr/20261129-model-nutrient-evidence-and-energy-balance.md).

### 2026-11-21 — Typed Garmin import and account transfer delivered

TASK-0182 adds confirmed HRV/sleep score and real latest Body Battery samples,
typed connected fitness/Nutrition/Physical State facts, activity/FIT physiology
and API/MCP/Coach reads with exact consent and erasure fences. Imported intake
and expenditure remain separate from manual ledgers. Independent local Quality
and Architecture Review passed; exact staging delivery and the approved
one-off account transfer are independently smoke-verified. History and links
are retained, and ordinary automatic synchronization has succeeded. See the
[delivery evidence](operations/temporary-vm-deployment.md). See the [typed Garmin data ADR](../adr/20261120-import-complete-useful-garmin-personal-data.md).

### 2026-11-20 — Provider transition and journal v2 delivered to staging

- TASK-0181 adds future-day Intervals to Garmin transition controls, one key
  entry with encrypted retry, explicit coverage waivers, bounded source drain
  and scoped target history while retaining old facts and links.
- Independent Quality and Architecture Review accepted the local implementation.
  Checks include 519 API unit, 18 cutover PostgreSQL, 3 HTTP, 82 migration-chain
  and 2 restore-drill tests, plus Web unit/build/typecheck/lint and browser flows.
- Journal v2 preserves the old hash prefix and adds durable transition proof
  and deny-only restore. After explicit operator approval, the compatible API,
  three migrations and live journal upgrade were delivered and independently
  smoke-verified on staging as `47ba3f3`. A real account transition remains
  explicit. See [delivery evidence](operations/temporary-vm-deployment.md),
  [Connections](api/connections.md) and the [restore runbook](operations/postgresql-backup-and-restore.md).

### 2026-11-20 — Direct Garmin linking and observed wellness delivered to staging

- Added Personal API key linking, empty-account activation, encrypted per-Person
  credentials, rotation/disconnect, rolling sync and explicit history import.
  Preserve consent fencing, provenance, corrections and erasure; refuse overlap
  with retained Intervals imports instead of merging histories implicitly.
- Import confirmed sleep duration, resting pulse, sleep-average pulse/SpO2/
  respiration, daily Body Battery latest and extrema, steps and activity details.
  Daily latest has unknown measurement time; legacy DailyAssessment keeps its
  instant-only Body Battery and extrema fallback.
- TASK-0179 and TASK-0180 passed independent Quality and Architecture Review.
  Latest checks: 482 API unit and 14 isolated PostgreSQL/HTTP tests, API
  typecheck/build, Web typecheck, scoped lint and canonical docs validation.
  Bounded own-account read-only sampling confirmed populated fields and original
  ZIP availability; actual live FIT decoding and typed import remain unverified.
- Fixed MCP discovery metadata for object-union outputs: standard SDK tool-list
  parsing requires root `type: object`, while strict server payload contracts
  and alternatives stay unchanged.
- [Full publication 44709938376](https://github.com/Talla2XLC/shape-of-you/actions/runs/44709938376)
  and [Promote staging 44711897167](https://github.com/Talla2XLC/shape-of-you/actions/runs/44711897167)
  delivered exact release `5a29f6f5d5516f73c79f9111600d43df7faea575`. The
  GitHub Actions staging pipeline completed API migration at `09:36:08Z`,
  Identity migration at `09:36:14Z`, and smoke at `09:37:12Z`. Public Web/API/
  Identity readiness is 200. Fresh standard SDK discovery parses all 43 tools;
  all 43 output schemas compile, including eleven-key Recovery delivery with
  independent `body_battery`. Synthetic output validation passed without
  personal reads or writes. Existing clients still need fresh tool discovery;
  the cached older closed ten-key schema is incompatible. Verification in an
  already-open client remains separate. HRV/overall sleep-score mapping and
  retained Intervals cutover remain separate work. See the
  [linking ADR](../adr/20261118-connect-garmin-personal-api.md) and
  [observed mapping ADR](../adr/20261120-garmin-observed-wellness-mapping.md).

### 2026-11-16 — Shared MCP result verification delivered to staging

- Extended canonical structured and JSON text delivery to all successful MCP
  reads and writes; every writer now declares and validates its result schema.
- Preserve unknown write outcomes until current facts verify persistence, and
  never describe a stale optimistic command as a successful save.
- Publish output schemas compatible with standard MCP SDK validators while
  retaining strict server validation and existing input contracts.
- TASK-0178 implementation, Architecture Review and documentation were accepted
  on 2026-11-15. All 448 API unit checks and 20 isolated PostgreSQL checks passed,
  along with typecheck, build and scoped lint. No migrations were authored.
  [Full publication 43832206133](https://github.com/Talla2XLC/shape-of-you/actions/runs/43832206133)
  and [Promote staging 43833391693](https://github.com/Talla2XLC/shape-of-you/actions/runs/43833391693)
  delivered `c12916da35117c1e6e7be20c5d553fed9f8941c0` through the pipeline's
  migration steps, readiness and smoke. Public API/Identity readiness is 200;
  all 23 visible writers declare result schemas and the deployed MCP catalog
  compiles with the standard SDK. No personal reads or writes were used.
  Verification in the original client conversation remains pending; the
  original client-visible failure cause is still unproven.

### 2026-11-13 — Meal correction result verification delivered to staging

- Treat uncertain correction outcomes as unknown and verify current facts before
  retrying; matching replacements confirm persistence without another write.
- Validate successful corrections against the existing Meal schema and return
  matching canonical structured and JSON text results for client compatibility.
- Preserve unchanged items, ownership, idempotency and concurrent corrections.
- Independent Quality accepted the local implementation and documentation;
  429 API unit tests and three isolated PostgreSQL scenarios passed. Original
  client-visible empty-result cause remains unproven. Full publication
  43417236571 and Promote 43418547067 attempt 3 delivered exact release
  `3cd1930bb9eca13d91fbc688e5ca6a8a7030d97f` through API/Identity migration
  steps, readiness and smoke. Public MCP discovery/policy match accepted source.
  Earlier attempts met a deployment lock and then an Identity timeout during a
  host OOM incident; host access recovered without an operator restart. The
  initiating allocation and resource-capacity remediation remain unverified.

### 2026-11-09 — Coach program lifecycle delivered to staging

- Added explicit program completion, separate new-program identity with atomic
  replacement, bounded program history and exact immutable-version reads.
- Preserved Person ownership, immutable sessions and versions, optimistic
  expectations, rollback and identity-backed replay without schema changes.
- Clarified goal/intensity/wellbeing/time/equipment guidance in source MCP policy.
- Local Quality, Architecture Review, PostgreSQL lifecycle checks and affected
  documentation are accepted. Full publication 42580368493 and Promote
  42581498688 delivered exact release ef52e4890c45b9cf0cf82d3bcc71e5c820e7007a
  through migrations, readiness and smoke. Public MCP discovery/policy are
  verified. The ChatGPT web connection was refreshed and prompted fictional
  Coach scenarios passed bounded Quality review. No personal facts were read
  or written; this does not establish longitudinal recommendation quality.
- See the [lifecycle ADR](../adr/20261108-complete-and-replace-training-programs-through-coach.md).


### 2026-09-22 — Manual low-footprint staging promotion

- Stopped successful `main` publication from contacting the shared staging VM;
  quality, immutable image publication, attestation, and a bounded release-
  candidate artifact remain automatic.
- Added explicit `Promote staging` by exact current-`main` SHA, with successful
  publication lookup, strict repository/run/SHA/digest validation, and no
  manual digest copying in the normal path.
- Bound unchanged-Identity reuse to the exact deployed base release recorded
  by the candidate, so skipped Identity-changing releases fail closed.
- Preserved the protected reusable deployment, root-owned bootstrap,
  migrations, Identity reconciliation, smoke, rollback, and atomic release
  pointers while pulling required services sequentially to reduce transient VM
  pressure.
- No deployment, migration, VM mutation, commit, or push was performed. Local
  Docker-dependent runtime/Testcontainers checks were unavailable after the
  Docker Desktop daemon stopped; task-specific contracts, YAML/shell checks,
  lint, typecheck, build, 327 unit tests, docs validation, and independent
  Quality Review passed.

### 2026-09-20 — Consent-scoped Recovery delivery evidence

- Bound wellness delivery confirmation to the active OAuth consent generation
  and an attempt-specific normalized inbox receipt, including `A -> B -> A`
  replay, retry, stale-worker, and crash-cut behavior.
- Added closed per-metric delivery states so retained local values are visibly
  unconfirmed after reconnect and omitted metrics remain absent rather than
  zero or causally explained.
- Kept current-day steps explicitly `partial_day` at their exact `asOf`, while
  successful provider changes continue through immutable idempotent Recovery
  corrections.
- Added a Coach-safe current-context observation projection that excludes
  storage, Person, connection, consent, source-record, and correction identity;
  the separate raw Recovery history contract remains available for corrections.
- Kept Coach reads local and provider-independent. No one-off environment,
  manual server operation, deployment, staging/production migration, commit,
  or push was performed.

### 2026-09-18 — Stable OAuth consent-session recovery

- Recovered an existing provider-backed OAuth session after exact consent
  passkey reauthentication by rotating only its browser and CSRF authority.
- Preserved the stable session ID, provider identity, grants, authorization
  state, and refresh-token lifecycle; stale browser credentials and cross-
  account or non-pending recovery attempts fail closed.
- Added real provider resume, callback, code exchange, pre-existing refresh
  rotation, negative-state, replay, and concurrency regressions without a
  migration, new environment setting, deployable boundary, or manual server
  operation. Commit, push, deployment, and live reconnect verification remain
  separate operator gates.

### 2026-09-18 — Typed feedback for daily recommendations

- Added Person-owned append-only feedback for the exact immutable daily
  assessment snapshot with `accepted`, `completed`, `skipped`, `too_heavy`,
  and `unsuitable` statuses plus an optional bounded comment.
- Added idempotent API creation and ordered history, exact snapshot ownership,
  concurrent duplicate protection, post-expiry reporting, and privacy cascade.
- Added `record_daily_recommendation_feedback` to Coach/MCP with the dedicated
  `daily-recommendation-feedback:write` OAuth scope and versioned predefined
  client reconciliation.
- Kept feedback outside owning-domain facts, assessment evidence and checksum,
  baseline, action selection, and policy calibration. No self-learning,
  deployment, shared/staging/production migration, commit, or push occurred.

### 2026-09-18 — Verifiable connected Recovery freshness for Coach

- Added the read-only `get_current_recovery_context` MCP tool for focused
  current sleep, HRV, resting-heart-rate, Body Battery, and steps questions.
- Separated provider-neutral sync freshness from direct target-date delivery
  evidence. A normalized empty wellness record is explicit; absence remains
  `unknown` and never becomes zero or a claim that a provider failed.
- Kept typed Recovery observations as value authority and API-owned
  `get_daily_assessment` as the sole Daily Coach decision authority; volatile
  sync metadata does not enter immutable assessment snapshots or checksums.
- Reset operational sync timestamps on new consent and prohibited provider
  speculation, implicit refresh, diagnosis, and autonomous recheck promises.
- Added no migration or deployable. No commit, push, deployment, or
  staging/production data access was performed as part of this repository
  change.

### 2026-09-18 — Zero-friction day context and optional movement-aware V3

- Added atomic unset-only browser IANA timezone capture and a narrow
  `person-timezone:write` MCP correction path with same-turn assessment retry.
- Added provider-neutral `steps/count` ingestion from Intervals wellness,
  robust completed-day personal baselines, and explicit current `partial_day`
  movement that cannot imply low activity or change a decision alone.
- Added immutable `daily-assessment-v3` movement snapshots while preserving V1
  and V2 reads, plus correction, withdrawal, erasure, migration, and privacy-safe
  aggregate V2/V3 retrospective coverage.
- No commit, push, deployment, staging/production data access, backfill, or live
  retrospective was performed as part of this repository change.

### 2026-09-17 — End-to-end staging migration bounds

- Added an exact full-journal Identity preflight: current metadata returns
  before DDL, an exact older prefix uses Drizzle, and malformed, ahead, or
  divergent metadata fails closed.
- Added fixed Identity session lock/statement limits and privacy-safe phase and
  error diagnostics without raw PostgreSQL messages, SQL, URLs, or user values.
- Made both migration services init-aware and bounded every migration failure
  operation: stop and stopped-state confirmation precede optional safe Identity
  logs, then force-remove and absence verification complete fail closed.
- Kept the atomic four-image release, mandatory Identity migration and OAuth
  reconciliation, existing ownership boundaries, and deployment environment
  contract unchanged. No staging/production operation, commit, push, or deploy
  was performed as part of this repository change.

### 2026-09-17 — Personal baselines activated in daily assessment v2

- Activated the balanced hybrid policy in the authoritative API daily
  assessment: absolute safety guardrails remain dominant and personal evidence
  may only preserve or strengthen the v1 result.
- Added robust bounded Recovery and Training baselines, typed load-basis
  compatibility, explicit context exclusions, qualitative explanations, and
  one shared deterministic evaluator for live and retrospective paths.
- Added immutable v2 calculation snapshots, owner-safe evidence backfills,
  privacy-erasure links, and an atomic Person-scoped preference/revision fence
  shared by all assessment-relevant writers.
- Kept retrospective execution read-only and aggregate-only. No staging or
  production data was read, and no deployment, migration, commit, or push was
  performed as part of this repository change.

### 2026-08-30 — Transactional predefined OAuth scope retirement

- Made predefined-client scope contraction revoke only authorization state
  carrying retired scopes before deleting referentially protected allowlist
  rows. Affected grants, session authorizations, refresh families/tokens,
  interactions, and codes are retired atomically; browser sessions, security
  events, and unrelated grants are preserved.
- Added forced-failure rollback, idempotency, concurrent reconciliation,
  affected/unaffected grant, callback, refresh-token, and audit regression
  coverage without adding schema or another operational boundary.
- Marked the contracting release incompatible with automatic rollback to the
  previous Identity image.
- Clarified capture-first MCP guidance so a routine Meal create has no pre-read
  or duplicate confirmation, then reads back through `list_meals` with its
  accepted `localDate` argument only instead of failing on a redundant
  timezone.
- Kept staging unchanged. Deployment, OAuth reconnect, live Meal verification,
  Git staging, commit, and push remain separate operator gates.

### 2026-08-29 — Capture-first Coach without DayClosure

- Removed the `DayClosure` aggregate, tables, enums, legacy import candidate,
  HTTP lifecycle, Web controls, OAuth scope, and `close_day`, `reopen_day`, and
  `list_day_closure_history` MCP tools from the accepted repository contract.
- Kept `get_daily_projection` as an always-live composition over current
  owning-domain facts with exact local date, timezone, and `asOf`.
- Changed routine Coach capture so a direct relevant user report authorizes one
  idempotent low-risk create/correction without a duplicate question, followed
  by typed read-back. Unknown Meal nutrients remain partial/null and later
  input appends a superseding correction.
- Renamed the repository conversation surface to `chatgpt_chat` without adding
  a chat UI, provider memory, service, database, or OAuth client. Regular Chat
  rebinding and Instant selection remain operational cutover steps.
- Added a dependency-safe migration and verified clean install, every committed
  migration prefix, identifier length, cappuccino create/read-back/correction,
  20-tool discovery, Web behavior, and independent Quality/Architecture
  acceptance.
- Did not deploy, execute staging/production migration, reconnect OAuth, change
  connector permissions, rebind the live conversation, commit, or push. Until
  that separately approved cutover, staging continues to expose the previous
  23-tool contract and existing conversation binding.

### 2026-08-27 — Persistent one-action ChatGPT MCP coaching UX

- Added a Person-owned `ChatAssistantConversationBinding`, authenticated
  fail-closed API launcher, and one Web CTA that opens the same existing
  ChatGPT Work conversation without exposing its identifier in the client.
- Published PostgreSQL-authority, no-Google-Sheets-fallback, and fail-closed
  guidance through MCP initialization plus all 23 typed tool descriptions;
  Person-scoped OAuth and PostgreSQL-backed domain services remain the hard
  enforcement boundary.
- Deployed the change to staging, refreshed the existing connector in place,
  provisioned the real Person binding, and verified launcher, reload/reopen,
  discovery, read, native-confirmed write, and matching read-back in one
  conversation.
- Verified controlled OAuth disconnect and reinstall: the source disappeared
  fail closed, then consent/reconnect resumed a protected typed read in the
  same conversation. No new chat, OAuth client, production action, Google
  Sheets write, ACL change, archive, or delete was introduced.
- Kept the frozen Fitness Tracker workbook as an indefinite
  non-authoritative read-only legacy reference; archive and ACL disposition
  were removed from product scope and roadmap.

### 2026-08-27 — Fitness Tracker exclusive writer switched to MCP

- Deployed the complete 23-tool Shape of You MCP
  writer/reference/lifecycle surface and verified all 14 required synthetic
  writer/lifecycle canaries with read-back through the single staging
  connector.
- Repeated the exact-workbook all-domain read-only reconciliation with
  `created=0`, `unchanged=434`, `conflict=0`, `invalid=48`, and `failures=0`;
  historical invalid rows remain terminal evidence rather than manual work.
- Passed independent bounded recaptures with `verify-frozen=true` and accepted
  the deployed matrix with `verify-writer=true`.
- Paused the legacy Sheets writer, repeated the switch-time reconciliation,
  changed the ChatGPT project to one MCP-only writer, and prohibited Sheets
  fallback without changing workbook permissions or authority.
- Read back one bounded synthetic `DailyContextNote` through MCP and proved the
  workbook still frozen. Rollback scope now contains exactly that Person-local
  post-checkpoint fact; replay or an exception requires separate approval.
- Removed all private evidence and closed the temporary SSH tunnel. At that
  switch checkpoint Google Sheets was still authoritative; transfer remained
  separately gated until TASK-0067.
- Completed a bounded post-switch observation: the project remained MCP-only,
  all 23 tools and the existing synthetic note read-back remained available,
  two exact nine-range captures matched, and the workbook's last Drive
  modification preceded the switch checkpoint.
- Independent Quality and Architecture Review accepted `READY` for a separate
  authority-transfer decision. No fact, Sheets write, permission change, or
  authority transfer was performed by the observation.
- With explicit operator approval, TASK-0067 transferred staging operational
  authority to PostgreSQL through the existing Shape of You Staging MCP
  contract. The same project retained one writer and prohibited Sheets
  writes/fallback.
- The existing synthetic cutover note became authoritative PostgreSQL state.
  Post-transfer read-back and Drive pins passed without a new fact or workbook
  mutation. The workbook remains an indefinite read-only legacy reference;
  rollback remains separate.

### 2026-08-27 — Stable ChatGPT connector OAuth callback contract

- Replaced the retired per-connector opaque ChatGPT redirect with the stable
  exact callback `https://chatgpt.com/connector_platform_oauth_redirect` for
  the predefined staging client.
- Kept public-client PKCE, approved scopes, rotating refresh tokens, Person
  authorization, service boundaries, and data ownership unchanged.
- Aligned Identity validation, deployment configuration, workflow guards, and
  contract tests on the same literal callback; legacy, normalized, or decorated
  redirect variants remain rejected.
- Made exact callback rotation atomically invalidate only codes and interaction
  state bound to a retired URI while preserving grants, sessions, refresh
  credentials, security events, and all product data.

### 2026-08-26 — Training/Recovery staging evidence and continuous trends

- Completed controlled Training and Recovery staging apply with same-snapshot
  idempotency verification while keeping Google Sheets read-only and
  authoritative.
- Preserved stable external `Exercise_ID` identity across historical source
  labels through typed private exercise versions.
- Changed sparse progress visualization to one date-proportional continuous
  trend line while retaining points, guides, and values only for recorded
  facts.

### 2026-08-25 — Partial Nutrition evidence and imported closed days

- Replaced Nutrition-wide blocking with identity-scoped reconciliation inside
  the same importer transaction; unrelated valid Meals are no longer suppressed
  by incomplete catalog evidence.
- Added partial historical Meal reads with nullable nutrients, explicit
  completeness, null-not-zero daily totals, and omitted metric points for
  incomplete days while keeping public HTTP/MCP writes complete-only.
- Preserved raw legacy meal kind, Photo marker, and unresolved source Food ID in
  typed relational audit instead of discarding or inventing target data.
- Added bounded `Daily_Log` closure input. `Closed` is applied after same-run
  Meals as an idempotent source-authoritative `DayClosure`; Training remains
  optional and is not a closure prerequisite.

### 2026-08-24 — Nutrition adapter in the unified Fitness Tracker importer

- Added one Nutrition adapter to the existing `fitness-tracker:import` command
  over `Brands`, `Ingredients`, `Foods`, `Food_Ingredients`, and `Meals`; no
  separate migrator, deployable, database, or writer was added.
- Preserved durable source IDs, Person-private catalog ownership, typed
  relational audit, atomic fail-closed apply, and date-only Meal precision with
  one immutable serving snapshot item per valid legacy row.
- Added five-sheet source-drift detection, referential validation, safe
  `created / unchanged / conflict / invalid` reporting, schema migration, and
  unit/integration/every-prefix migration coverage.
- Completed the exact-workbook read-only staging dry-run with `created=38`,
  `unchanged=0`, `conflict=81`, and `invalid=40`. No apply, deployment,
  cutover, authority transfer, or post-remediation Sheets write occurred; the
  private snapshot and tunnel were removed.

### 2026-08-24 — Body adapter in the unified Fitness Tracker importer

- Added Body to the existing `fitness-tracker:import` command and shared atomic
  lifecycle; no separate migrator, deployable, database, or writer was added.
- Preserved date-only Body evidence as `local_date` with null `measuredAt`,
  stable workbook/sheet/`Measurement_ID` provenance, partial typed metric
  sessions, private Notes/Source, and blocking Photo references.
- Added typed relational Body import audit and schema-v2 domain-minimal private
  snapshots while retaining schema-v1 Weight compatibility.
- Completed a Body-only exact-workbook read and staging read-only dry-run with
  `created=0`, `unchanged=0`, `conflict=0`, `invalid=0`; the authoritative Body
  sheet contained no data rows. No apply, Sheets write, deployment, cutover, or
  authority transfer occurred.

### 2026-08-24 — Controlled staging Weight apply

- Applied one clean bounded Weight manifest through the existing unified
  transactional importer, creating 20 missing facts with relational provenance
  and typed import audit; no existing fact was overwritten.
- Verified idempotency immediately against the identical manifest:
  `created=0`, `unchanged=20`, `conflict=0`, `invalid=0`.
- Removed the private snapshot and SSH tunnel after verification. Google Sheets
  remains authoritative; no Sheets write, recurring automation, cutover, or
  authority transfer occurred.

### 2026-08-23 — Local controlled Weight dry-run input

- Replaced the unused staging importer profile and credential plumbing with a
  local operator-run path through the existing unified importer.
- Added a versioned, bounded private snapshot envelope with canonical checksum,
  exact workbook metadata, mode `0600`, no-overwrite behavior, and strict
  symlink, size, row, and cell validation.
- Kept connector authentication outside the backend: Codex reads the exact
  workbook through the connected operator account and the API receives only
  the ephemeral snapshot. Staging deployment receives no Google credential.
- Google Sheets writes, PostgreSQL `apply`, recurring dual-run, cutover, and
  authority transfer remain separately gated.
- Completed the first bounded live Sheets-to-staging PostgreSQL dry-run through
  the official read-only target reader: `created=20`, `unchanged=0`,
  `conflict=0`, `invalid=0`. The private snapshot and SSH tunnel were removed
  immediately afterwards.

### 2026-08-23 — Unified Fitness Tracker importer and Weight apply

- Added one `fitness-tracker:import --domain weight --mode dry-run|apply`
  command and reusable PostgreSQL apply lifecycle; future domains plug in typed
  adapters instead of receiving separate migrators.
- Added relational import batches and typed Weight audit records, exact
  provenance batch links, advisory locking, target re-read, atomic rollback,
  exact blocked retry, and concurrent duplicate protection.
- Added explicit Weight `instant|local_date` precision. Existing and public
  create/correct facts remain exact instants; imported date-only facts expose a
  null `measuredAt` without synthetic midnight.
- Apply writes no Google Sheets data, blocks every fact write on any conflict or
  invalid row, and never overwrites an existing fact. Real-data execution,
  recurring dual-run, cutover, and authority transfer remain separately gated.

### 2026-08-21 — Controlled Weight import dry-run

- Added a shared typed import dry-run kernel and Weight adapter inside the API,
  with no writer port, persisted import state, new deployable, schema change,
  or generic JSON fact model.
- Added exact-workbook Google Sheets reads through a dedicated API-owned service
  identity, `spreadsheets.readonly`, bounded `Weight`/`Daily_Log` ranges, and
  metadata-derived sheet IDs; runtime secrets remain outside Git.
- Preserved spreadsheet/sheet/date source identity separately from content
  checksum, retained date-only `local_date` precision, and classified results
  as `created`, `unchanged`, `conflict`, or `invalid` without overwrites.
- Added Weight authority/mirror reconciliation, deterministic safe reporting,
  private no-overwrite reports with mode `0600`, and PostgreSQL comparison in
  `BEGIN READ ONLY` transactions with zero-write integration evidence.
- Kept Google Sheets and the separate ChatGPT fitness project authoritative;
  live credential execution, apply/backfill, Recovery/Garmin MCP coverage,
  recurring dual-run, cutover, and rollback execution remain separately gated.

### 2026-08-18 — Progress overview and dated day drill-down

- Made `/progress` the authenticated landing and OAuth default while
  preserving signed same-origin return to explicitly requested protected
  routes.
- Added week/month/year factual progress with a selectable accessible sparse
  chart, explicit **No entries** behavior, newest-first factual dates, and
  canonical `/days/:localDate?timezone=...` drill-down.
- Added one API `GET /v1/progress-overview` read model bounded to 366 inclusive
  local dates and constant-count module-owned range reads; missing facts remain
  gaps rather than synthetic zeros.
- Preserved `/day` compatibility through safe replacement, kept `DayClosure`
  strictly per-day, and added no database, migration, cache, deployable, broad
  `DayRecord`, or cross-service SQL.

### 2026-08-18 — Russian ADR approval language

- Changed the documentation language boundary so new or substantively changed
  ADRs and plans are written in Russian for direct operator approval.
- Kept canonical Wiki pages, guides, READMEs, runbooks, and `AGENTS.md` in
  English and preserved exact technical identifiers in Russian artifacts.
- Kept historical accepted ADRs unchanged instead of creating translated
  mirrors or a second source of truth.

### 2026-08-17 — Safe browser return routes and session-aware navigation

- Changed successful browser OAuth to open `/day` by default and restore only
  a validated same-origin path and query bound to the signed HttpOnly OAuth
  transaction.
- Added an empty, non-cacheable `204/401` API session-presence contract so the
  static landing page can show **Open my day** without receiving credentials or
  Person authorization details.
- Added reusable protected-route reauthentication, responsive content-sized
  `/day` layout, and browser coverage for default login, authenticated landing
  revisit, session loss, and exact protected-route restoration.
- Preserved the static Nuxt delivery, API/Identity ownership boundary, MCP
  bearer contract, Person mapping, schemas, and deployable topology.

### 2026-08-17 — Stable OAuth identity and full browser acceptance

- Added an API-owned operational CLI for explicit Person-access bootstrap and
  lifecycle changes outside build and deployment flows.
- Reused the sole active real Person during bootstrap and retained fail-closed
  handling for revoked or ambiguous state.
- Standardized ID-token, access-token, and API mapping identity on the immutable
  Identity account UUID used as OAuth `sub`.
- Added a disposable HTTPS browser acceptance path with separate databases,
  ephemeral keys, virtual WebAuthn, real OAuth redirects/code exchange, the
  API-owned session cookie, and an authorized daily projection read.
- Added a credential-free access-required page for authenticated accounts that
  have not been authorized to a Person.

### 2026-08-12 — Versioned Person-local daily closures

- Added API-owned versioned `DayClosure` snapshots for an explicit local date
  and IANA timezone without introducing a broad `DayRecord` or mutable
  `JournalDay` aggregate.
- Open daily reads are composed live through module-owned application services;
  closed reads return the immutable snapshot and become stale when current
  evidence differs.
- Added idempotent close/reopen commands, typed immutable fact/decision
  manifests, append-only reclose history, API contracts, OpenAPI, clean and
  upgrade migration checks, and lifecycle integration coverage.
- No scheduler, new deployable, cross-service SQL, frontend UI, or automatic
  midnight closure was added.

### 2026-08-11 — Deployment-managed predefined OAuth clients

- Added a typed, versioned Identity manifest for reserved OAuth client policy
  while keeping the exact ChatGPT callback in validated staging Environment
  configuration.
- Added transactional `created`/`updated`/`unchanged` reconciliation after
  Identity migrations and before runtime replacement, with timestamp-stable
  repeats, reserved-ID protection, and fail-closed referenced-scope drift.
- Added schema-plus-client automatic rollback compatibility and executable
  controller, injection, concurrency, grant-preservation, and rollback gates.
- GitHub Environment configuration and the first staging reconciliation remain
  separate operational approvals.

### 2026-08-11 — Durable OAuth connections for external clients

- Added the standard OIDC `offline_access` contract to Identity discovery and
  exact administrator-managed client allowlists while retaining ten-minute
  audience-bound access tokens and rotating refresh-token families.
- Kept `openid` and `offline_access` in typed OIDC grant scopes and kept MCP
  resource permissions separate in protected-resource metadata, grants, and
  access tokens.
- Added expiry-boundary refresh, MCP read, reuse rejection, concurrent
  revocation, exactly-once security audit, and bounded-pool regression coverage.
- ChatGPT connection recreation and the external expiry-boundary verification
  remain separately gated.

### 2026-08-07 — Minimal passkey-first Nuxt client

- Added a static Nuxt 4 client with a public landing page, fragment-only
  first-passkey enrollment, discoverable-passkey sign-in, and minimal passkey
  and session management over existing Identity contracts.
- Preserved the exact Identity origin, host-only session cookie, session-bound
  CSRF, WebAuthn RP ID, API/MCP routes, and Identity protocol paths without
  adding CORS, a frontend backend, a database, or another deployable runtime.
- Embedded the static output in the existing unprivileged edge image and added
  runtime host/path E2E coverage, immutable asset headers, safe client fallback,
  and upstream-failure precedence.
- Added deterministic Playwright coverage with a virtual WebAuthn authenticator
  for fragment non-persistence, enrollment failures and cancellation, sign-in,
  security mutations, unauthenticated redirects, keyboard focus, reduced
  motion, and mobile width. ChatGPT provisioning and deployment remain deferred.

### 2026-08-07 — Stable staging deployment bootstrap

- Reduced the installed root-owned deployment entrypoint to a bounded
  bootstrap that verifies exact `origin/main` and invokes one fixed controller
  path from that commit.
- Moved the evolving field allowlist, secret handoff, registry login, and
  deployment orchestration into the versioned controller.
- Preserved the dedicated `shape-deploy` identity, fixed sudoers rule, shared
  deployment/renewal lock, strict controller validation, and no Docker-group
  or arbitrary-shell access for CI.
- Added a bootstrap security contract to CI. One final bootstrap installation
  remains; subsequent deployment-protocol changes require no SSH maintenance.

### 2026-08-07 — OAuth-protected MCP resource server

- Added a stateless Streamable HTTP MCP endpoint inside the API with eight
  allowlisted tools over existing weight, body measurement, meal, and workout
  application contracts.
- Added ES256/JWKS token verification, exact issuer/resource/scope checks,
  API-owned Identity subject mappings, active Person-grant enforcement, and
  request-scoped Person context without synthetic fallback.
- Added protected-resource metadata, per-tool OAuth security schemes,
  standards-complete challenges, an idempotent subject-binding CLI, and
  staging runtime handoff for Identity OAuth keys.
- Passed independent quality review and repository gates. Deployment, secrets,
  subject binding, ChatGPT client provisioning, and external smoke remain
  separate operations.

### 2026-08-06 — Reproducible local API and Identity environment

- Added persistent local API and Identity stacks with separate PostgreSQL
  databases, credentials, migrations, volumes, and private database networks.
- Added service-owned local environment examples and explicit commands for
  containerized and host-based development.
- Added a disposable cross-service E2E stack that starts from clean databases,
  checks both services, and removes its project resources after every run.
- Reused the same E2E command in CI without staging credentials or external
  databases.

### 2026-08-02 — English canonical documentation

- Changed repository language policy: plans remain Russian; Wiki, ADRs,
  READMEs, guides, templates, and agent-facing documentation use English.
- Translated all canonical Wiki and ADR pages without changing stable IDs,
  statuses, links, technical contracts, or architecture authority.
- Updated the documentation validator and fixtures to require English section
  names and return English diagnostics.
- Added an ADR that rejects both duplicate bilingual documentation and English
  operator plans.

### 2026-08-02 — Intake queue and WeightMeasurement routing

- Added asynchronous idempotent IntakeRequest API with `202 Accepted`.
- Added independent typed items, clarification/confirmation, relational Weight
  detail, and append-only audit timeline without generic JSON/JSONB payloads.
- Added PostgreSQL lease queue with `SKIP LOCKED`, retry/backoff, and terminal
  failure without Kafka, broker, or a new service.
- Added atomic WeightMeasurement routing and passed 64 tests, migration-prefix
  upgrades, typecheck, build, lint, and docs validation.
- Production parser and other typed routes remain future slices.

### 2026-07-31 — Nutrition, Training, Recovery, and Coaching

- Added layered shared/private Nutrition catalog, immutable Meal snapshots,
  corrections, and daily totals.
- Added versioned exercise catalog/programs, immutable WorkoutSessions and
  sets, records, and progression projections.
- Added typed Recovery observations, consent/device ownership, versioned
  assessment policies, and evidence-linked assessments.
- Added immutable typed Coaching recommendations, policy pinning, evidence,
  and separate user decisions.
- Added source-neutral staging records for future external catalogs without
  connectors, scrapers, schedulers, or automatic name merge.

### 2026-07-30 — Physical State, identity, provenance, and corrections

- Separated authentication `User`, fitness-data `Person`, and many-to-many
  `PersonAccessGrant`.
- Replaced public arbitrary provenance with typed `SourceReference` and
  Person/source-scoped dedupe.
- Added append-only corrections and history for WeightMeasurement.
- Added BodyMeasurementSession with typed values and versioned PhysicalGoal.
- Defined `Weight` as migration authority and `Daily_Log.Weight` as a
  reconciliation projection.

### 2026-07-29 — Backend and staging foundation

- Created the Node.js/TypeScript/pnpm modular monorepo and first deployable API.
- Added WeightMeasurement contracts, PostgreSQL/Drizzle, Docker/Compose,
  migration service, staging edge, smoke/rollback scripts, and GitHub Actions.
- Established isolated API database/credentials and no cross-service SQL.

### 2026-07-28 — Discovery and architecture baseline

- Initialized the Git repository and 4DreamTeam workspace.
- Accepted modular-monorepo, service-autonomy, communication, and Architecture
  Review decisions.
- Added Vision/Product/Domain/Architecture knowledge and five draft contexts.
- Kept Google Sheets authoritative until verified dual-run and cutover.
- Selected canonical Markdown Wiki and ADR in Git; managed Wiki became frozen
  legacy state.
- Rejected broad `DayRecord` ownership in favor of independent facts and
  projections.

## Evidence

- Canonical Wiki/ADR state and completed plans in this repository.

## Decisions

- This log summarizes delivery and never replaces ADR rationale or task
  evidence.

## Open questions

- Remaining DEV-023 scope and approved DEV-024 real-data migration sequence.

## Related material

- [Getting started](start/overview.md)
- [Roadmap](roadmap/overview.md)
- [Architecture overview](architecture/overview.md)
