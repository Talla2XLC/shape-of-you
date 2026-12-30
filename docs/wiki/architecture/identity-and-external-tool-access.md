---
id: "architecture-identity-and-external-tool-access"
kind: architecture
title: "Identity and external tool access"
status: draft
tags:
  - "authentication"
  - "identity"
  - "mcp"
  - "oauth"
  - "security"
---

# Identity and external tool access

## Summary

The accepted project-owned Identity service centralizes authentication and
OAuth/OIDC for ChatGPT and future clients. The API retains Person authorization
and domain authority. The deployable scaffold and typed account, WebAuthn,
recovery, OAuth protocol, signing-key metadata, and security-audit persistence
exist. Runtime PostgreSQL ownership and database-aware readiness are wired;
the first-passkey bootstrap, passkey registration/login HTTP flow, secure
browser session, exact-Origin validation, and session-bound CSRF defense are
implemented. Two-proof recovery and passkey/session management are also
implemented. The OAuth HTTP profile and the API-owned MCP resource server are
implemented. The first staging key/client provisioning, subject binding, and
external OAuth/MCP smoke are complete. Deployment and reprovisioning of the
durable `offline_access` profile plus an external access-token-expiry check
remain operational steps.
The accepted first Nuxt client preserves this exact Identity origin: edge serves
the static browser shell on otherwise unreserved paths, while Identity keeps
ownership of its metadata, OAuth, `/v1/`, and probe routes.
Browser OAuth now defaults to `/progress` and restores only a validated same-origin
path and query from the signed API-owned transaction. The static client learns
only whether its API session is active; it never receives session identity or
credential material.

## Content

### Accepted ownership

Identity owns authentication accounts, credentials, consent, OAuth clients,
authorization codes, refresh sessions, signing keys, token issuance, and
authentication audit. It is an independent deployable with its own PostgreSQL
database and operations lifecycle.

The API owns its local User authorization principal, issuer/subject mapping,
PersonAccessGrant, fitness data, and domain policy. A token never authorizes a
Person solely because it contains a subject or a client supplied a Person id.
Cross-service SQL and shared credentials remain forbidden.

Identity requires its own `DATABASE_URL` at process startup and owns its
bounded PostgreSQL pool. `GET /live` remains process-only; `GET /ready` executes
`select 1` and returns stable `503` JSON without exposing database errors.
Migrations remain an explicit one-shot command and never run during normal
server startup.

### Accepted protocol boundary

The service uses pinned `oidc-provider` 9.11.1 behind a project-owned, strict
protocol adapter. The accepted adapter supports only the enabled protocol
profile and translates provider state into typed relational tables. Unknown
payload fields fail compatibility tests. OAuth state does not use JSON blobs.

Identity state is organized by lifecycle rather than a generic provider
artifact table. The immutable account UUID is the public OAuth `sub`; the
separate account `subject` value is an account-local WebAuthn username, not a
second OAuth identifier. Passkeys,
hashed challenges, recovery-code batches, grants, sessions, interactions,
hashed authorization codes, and refresh-token families have dedicated typed
tables. Small immutable protocol snapshots may use constrained PostgreSQL
arrays. JWT access tokens remain stateless.

The generated Identity migration chain now includes administrator-provisioned
clients with exact redirect and scope allowlists, consent grants, hashed
browser sessions, client authorizations, fixed-column interactions, hashed
authorization codes bound to S256 PKCE, and rotating refresh-token families.
Requested interaction scopes/resources use typed child rows; issued scope and
AMR snapshots use constrained PostgreSQL arrays. Signing-key rows contain only
public SPKI material, lifecycle metadata, and an opaque secret-provider handle;
private key bytes remain outside PostgreSQL. Security events use controlled
types and outcomes, typed account/client/session/key references, correlation
ids, and fixed privacy-preserving source hashes without a generic details
payload.

The initial profile uses authorization code with S256 PKCE, OIDC discovery, a
predefined ChatGPT public client, ten-minute audience-bound ES256 JWT access
tokens, hashed rotating refresh credentials, and public JWKS. Durable clients
receive rotating refresh credentials according to their registered typed
`refreshTokensEnabled` policy, even when an external authorization request
omits the supported OIDC `offline_access` scope. Consent still discloses that
the connection remains active. Protocol scopes remain separate from resource
permissions; MCP access tokens contain only the approved resource scopes. Open
DCR and CIMD are deferred for the first single-operator connection.

The Identity release owns a typed, versioned manifest for reserved predefined
client IDs, display names, refresh-token capability, and exact scope
allowlists. Environment configuration owns the exact external callback.
The ChatGPT predefined client uses only the stable callback
`https://chatgpt.com/connector_platform_oauth_redirect`; legacy opaque
`/connector/oauth/<id>` callbacks and normalized alternatives are rejected.
Deployment applies that split authority through a one-shot transactional
reconcile after Identity migrations; ordinary runtime startup performs no
client writes, and the general operator command cannot manage reserved IDs.
When an exact callback is retired, reconciliation invalidates only
authorization codes and interaction state bound to that URI before removing
the allowlist row. It never rebinds a credential to a different callback and
preserves grants, sessions, refresh credentials, and security events.
When a predefined policy retires a scope, the same transaction invalidates
flows and codes carrying that scope, revokes affected grants, session
authorizations, refresh families, and refresh tokens, removes the retired
grant-scope references, and only then contracts the client allowlist. Browser
sessions, security events, and unrelated grants remain intact. A scope-
contracting release is not automatically rollback-compatible with the previous
Identity image and requires a new external OAuth consent after cutover.

Identity receives private ES256 keys through a versioned runtime key ring.
PostgreSQL stores only public SPKI material, lifecycle metadata, and an opaque
handle. A temporary accepted
[single-VM key decision](../../adr/20260928-temporarily-use-host-managed-identity-signing-keys.md)
permits a protected host-managed ring for the first production stage. The
repository implementation stages a replacement `kid` in JWKS before
activation, waits at least 660 seconds after externally observed publication,
retains the previous key for at least 660 seconds after signing stops, then
retires it without republishing. A versioned API-local denied-`kid` policy is
checked by both MCP bearer validation and the browser OAuth callback. An
operator-only [incident maintenance path](../../adr/20260928-separate-identity-incident-maintenance-from-normal-staging-release.md)
halts issuance while preserving public metadata/JWKS, revokes Identity
sessions and refresh authority, and blocks normal deployment and rollback
until phased recovery completes. Its local drill has passed; an external
staging drill and independent Security Review remain before production. Host
compromise and VM loss remain accepted risks.

Login is passkey-first through WebAuthn, initially implemented with pinned
`@simplewebauthn/server` 13.3.2 behind a project-owned adapter. Accounts can
register multiple passkeys. Self-service recovery requires a verified email
challenge and either an authenticator code or one unused backup code.
The legacy TOTP-only route denies issuance. A second active passkey is
required before removing the last one.

Discoverable credentials require user verification and use attestation `none`.
Hashed single-use challenges expire after at most five minutes. Signature
counters are retained as secondary risk and audit evidence rather than a hard
failure condition for synchronized passkeys.

Identity sessions use a 30-day sliding inactivity deadline. Passive checks
and stream traffic do not extend it. A session is bound to the passkey used
for login. Revoking the key also ends its sessions. Closing another session
or every browser requires a fresh, single-operation passkey proof. If the
remote response is lost, the client checks the active list for the same
current session. It confirms exit only when the target is gone. A retry
requires a new proof. Repeating a completed revocation for an owned session
succeeds without duplicate audit or delivery events. Unknown and other
accounts' session IDs remain indistinguishable.

The browser binds each protected document to its original session using
the readable CSRF cookie in memory. A login change discards the old screen
and pending results. Account settings and the journal have separate bindings.
The server independently validates the session and CSRF proof on writes.

Identity records logout events atomically and retries signed HTTPS delivery to the
registered journal callback origin. This internal JSON delivery uses a logout
JWT and duplicate receipts. The API independently checks session status,
even when delivery fails. Standalone app grants survive ordinary sign-out.
MCP bearer verification also checks the signed `soy_grant` against Identity
through `/v1/internal/grant`. Missing grant bindings require reauthorization.

The Recovery connection-erasure flow requires a separate fresh-passkey
authority. Identity performs a new ceremony and returns a short-lived,
single-use proof bound to the authenticated account, browser session, purpose,
and exact Recovery connection. API verifies and consumes that proof through a
versioned HTTP contract before quarantining the connection. The ordinary
browser session and CSRF token remain necessary but are not sufficient for the
irreversible action. Identity never reads or deletes Recovery data.

The first passkey is provisioned through an operator-only CLI that creates an
account and a hashed, single-use enrollment token valid for 15 minutes. It does
not enable public self-registration or require manual SQL. Additional passkeys
require an active session.

Email enrollment, backup-code rotation, authenticator setup and disabling
recovery require fresh passkey confirmation. Addresses are unique after
normalization. The original address remains active until verification.
The Identity page renders the QR locally with `qrcode` and supports manual
entry. Identity stores the seed as AES-256-GCM ciphertext. Codes and
short-lived authorities use server-side verifiers. Both checks must succeed
in one attempt to obtain a restricted 15-minute WebAuthn enrollment.
Replacement invalidates previous passkeys, sessions, grants, refresh
families, TOTP and backup codes in the same transaction. Verified email
remains. Existing accounts keep their passkeys, sessions in Identity and
authenticator setup. Pending legacy recovery attempts cannot issue a new
passkey. Users relying on an authenticator alone need a working passkey to
add a verified recovery address.

Identity sends [localized recovery mail](../../adr/20261228-recovery-smtp.md)
over authenticated SMTP with implicit TLS and certificate validation.
Each message has equivalent plain-text and HTML alternatives. The account
language selects the copy. Only email confirmation and account recovery
contain a code. The subject and authored preview omit it. The HTML uses
inline CID images from Identity’s packaged `assets/email` directory.
All instructions remain readable without images. The default light palette
has a dark variant for clients that support the color scheme media query.
Configure IDENTITY_SMTP_HOST, IDENTITY_SMTP_PORT, IDENTITY_SMTP_FROM,
IDENTITY_SMTP_USER and IDENTITY_SMTP_PASSWORD together. Omitting the group
disables delivery. Partial configuration fails startup. A failed enrollment
send invalidates the challenge and returns 503. Anonymous requests keep the
same public response on delivery failure. Security notices are best effort
after commit. No persistent queue stores codes. The isolated TLS test relay
is excluded from runtime packages.

Every browser POST must carry the exact configured Identity `Origin`.
Cookie-authenticated mutations additionally require a session-bound
`X-CSRF-Token`; only its SHA-256 hash is persisted and comparison is constant-
time. The browser session uses a `__Host-`, Secure, HttpOnly, SameSite=Lax
cookie without a Domain attribute. Public login and initial enrollment use
exact Origin plus single-use WebAuthn challenge/token authority rather than an
ambient-cookie CSRF token.

The raw CSRF token is also available to same-origin browser code through a
separate Secure, SameSite=Lax, non-HttpOnly host-only cookie. This lets a newly
opened OAuth consent page reuse the active session; the database still stores
only its hash and the authentication credential remains HttpOnly.

Identity also owns the minimal same-origin browser page required for OAuth
login and consent. It reuses the passkey session and CSRF contract, renders only
validated client/scope information, and completes the provider interaction.
The general product UI and visual design remain outside Identity.

Native Allow/Deny submissions preserve exact Origin, session binding, and CSRF
checks. Identity saves the provider interaction and returns a nonce-protected,
`no-store`, `no-referrer` document that starts a separate GET navigation to the
validated same-origin provider resume URL. A same-origin Continue link supports
browsers without JavaScript. This lets the external callback follow further GET
redirects without inheriting the consent form's `form-action` restriction.
The callback allowlist remains exact. The handoff document permits only its
nonce-bound script and same-origin form actions; it contains no authorization
code, callback state, or tokens.
When the provider cannot recover an expired or missing interaction, Identity
returns a non-cacheable 410 page that directs the user to start a new connection
from the app. A new consent request uses its own interaction and binding.
See the [consent navigation ADR](../../adr/20261006-complete-consent-through-same-origin-navigation.md).

The first general browser UI is an edge-served static Nuxt client. Enrollment,
sign-in, and security-management pages run only on the configured exact
Identity origin and call relative `/v1/...` routes, so no CORS policy or cookie,
CSRF, issuer, origin, or WebAuthn RP migration is introduced. The initial
enrollment bearer is accepted only from a URL fragment, removed before the
first request, held only in tab memory, and sent only in the Authorization
header. Recovery ceremonies run on the Identity origin. OAuth interaction
pages remain under Identity control.

For product API calls, the browser starts a top-level Authorization Code + S256
PKCE navigation at the API. The API exchanges the code server-side, validates
the Identity token and resolves one API-owned Person grant, then sets its own
short-lived host-only session and CSRF cookies. Relative `/api/...` reads use
that API session; writes also require the exact API Origin and matching CSRF
header. The static Web client never receives access or refresh tokens. MCP
continues to use its separate bearer-token contract.

Protected Web routes pass only their path and query to the API sign-in route.
The API rejects external, protocol-relative, backslash, fragment, control-
character, and oversized return targets, then stores the accepted route inside
the signed, short-lived, HttpOnly OAuth transaction cookie with state and PKCE.
The callback ignores any return target in its own query and redirects only from
the verified transaction; absent, invalid, expired, or legacy route state falls
back to `/progress`.

An opaque API cookie selects a server-side binding to issuer, subject, web
client, session UID and Person. It expires after an hour. Each protected
request checks Identity via `/v1/internal/browser-session` over HTTPS and
resolves the current Person grant separately. Both deployables require
`BROWSER_AUTH_SERVICE_KEY` for internal verification. Missing configuration
fails closed. Legacy snapshot cookies require a new login. Local sign-out
marks the binding as closing before contacting Identity and retries pending
closures. A signed notification can remove only matching bindings.

`GET /browser-auth/session` returns a non-cacheable 204 with Content-Language
and opaque view and version headers, 401 for an absent or invalid binding,
or 503 when status cannot be verified. The client rechecks on return.
`GET /browser-auth/events` sends a snapshot version and refresh, ended or
unavailable hints. The API rechecks active streams after 3.5 seconds between
checks. The version reflects the account language revision and the latest
Person journal revision. Database triggers update the latter in the same
transaction as covered facts. Reconnection compares current versions and
does not replay personal data. Browsers without EventSource check every
minute while visible. The client uses the resolved route middleware to
identify protected pages across equivalent URLs. Returning to an edited
form rechecks access. Only a version change prompts a deferred refresh.
The time zone and Garmin forms reread server state without submitting or
discarding input.

Identity owns `identity_accounts.language`. First-passkey verification accepts
an optional language and persists it in the enrollment transaction. Existing
accounts, older clients and sessions without a language default to English.
The Identity-hosted settings page reads only the current account's display
name and language through `GET /v1/profile`. It requires a valid Identity
session and does not read the user's passkey or device list. Changing it uses
`PATCH /v1/security/language` with a current Identity session, exact Origin
and session-bound CSRF. The response includes the saved language and an
optional journal sign-in URL derived from the configured resource origin.

The web callback receives the initial locale. Subsequent verifications
read the current language from Identity. Language grants no access.
Identity profile tabs recheck on return and on a timer. Same-origin hints
carry no profile or session details. The journal requires its own bound
CSRF header for sign-out. After a denied write (401), the client verifies
session absence separately. A live or unconfirmed session offers a retry.

OAuth interaction correlation and resume targets are stored as narrow typed
columns. Authorization resume explicitly binds the interaction's authenticated
passkey session to the provider Session UID; Identity does not create duplicate
browser and protocol session aggregates or guess the newest account session.
The passkey and provider cookie credentials are stored as separate hashes on
that one session row. Rotating the provider cookie replaces only its hash and
does not revoke the passkey session; explicit session revocation remains the
shared lifecycle boundary.

When a pending consent interaction still has an active provider session but
the browser credential is missing or expired, successful passkey verification
recovers that exact session aggregate instead of creating or rebinding a
parallel session. Identity rotates only the browser credential, CSRF hash,
passkey binding, activity, and sliding expiry before resuming consent. The
session ID, provider identity, grant ownership, authorization state, and
refresh-token families retain their existing lifecycle; stale browser and CSRF
credentials fail closed. This recovery accepts only the exact unexpired
pending consent interaction for the verified account. See
[the stable consent-session ADR](../../adr/20260918-preserve-stable-oauth-session-during-consent-reauthentication.md).

The initial protocol scopes are `openid` and `offline_access`. Resource scopes
are `person:read`, `weight:write`, `body-measurement:write`, `meal:write`,
`workout:write`, `recovery:write`, `daily-context-note:write`,
`person-timezone:write`, `nutrition-target:write`, `coaching-rules:write`, `physical-goals:write`, and
`daily-recommendation-feedback:write`. The nutrition target scope only permits
setting or clearing the authorized Person's daily fiber target.
The coaching rules scope permits saving confirmed adaptive rules for the
authorized Person. The physical goals scope permits versioned goal saves and
terminal transitions for the authorized Person. Existing clients can read
rules and goals with `person:read`. A connection grants write access only for
scopes included in its OAuth consent.

### ChatGPT and MCP

The initial MCP resource server is a stateless Streamable HTTP module inside
the API deployable. Its internal endpoint is `/mcp`; staging exposes it as
`https://staging.shape-of-you.ru/api/mcp`. The API publishes OAuth
protected-resource metadata, advertises per-tool security schemes, and returns
standards-complete OAuth challenges.

The repository allowlist contains 26 tools covering reads, typed writes,
append-only corrections, active Training references, and the always-live daily
projection for Weight, Body, Meal, WorkoutSession, RecoveryObservation, and
DailyContextNote. Reads require `person:read`; each write uses its
domain-specific scope. Workout sets support typed reps,
duration, and distance; Recovery supports typed sleep stages and raw
Garmin-derived metrics, including a provider-neutral `sleep_score` distinct
from subjective sleep quality. Meal and Recovery write tools publish concise
connector-facing schemas and normalize safe manual provenance and nullable
service bookkeeping before strict domain validation. A natural Recovery report
is decomposed into independent observations and verified with a local-date set
read, so an isolated invalid fact does not suppress the remaining valid facts.
Tools delegate to existing application contracts, so validation, idempotency,
provenance, correction policy, and audit remain domain responsibilities rather
than MCP-specific logic.

`get_daily_assessment` is a mutation-free `person:read` tool for the current
Person-local day. It returns the API-owned deterministic status, evidence,
missing-data reasons, confidence, policy version, alternatives, and exactly one
next action. Its presentation contract tells ChatGPT to explain that result
without recalculating or replacing the decision. Person timezone changes remain
available on the authenticated first-party HTTP boundary and through the
narrow `set_current_timezone` MCP command with its dedicated
`person-timezone:write` scope.

`record_daily_recommendation_feedback` is the dedicated idempotent writer for
an explicit response to one exact daily-assessment snapshot. It requires
`daily-recommendation-feedback:write`, not `person:read`, and accepts only the
closed status set plus an optional bounded comment. Its result confirms only
that feedback evidence was stored: it cannot create an owning-domain fact,
alter the assessment, or change future recommendation policy automatically.

`get_current_recovery_context` uses `person:read`. It has
closed empty input, derives the target date from the stored Person timezone,
and returns current typed Recovery observations plus independent
provider-neutral sync freshness and direct target-date delivery evidence. It
never initiates a provider refresh or automation. Missing target-date records
remain `unknown`; only normalized records or current fact pointers establish
delivery. The presentation contract forbids provider-cause speculation,
absence-as-zero, timestamp comparison by the model, and promises of a later
autonomous recheck. The tool explains availability only;
`get_daily_assessment` remains the sole Daily Coach decision authority.

The active Recovery delivery projection includes eleven metric keys, including
independent `body_battery` latest evidence. A `local_date` Body Battery value is
last known for its stated date, without a known measurement instant; even
`confirmed_present` does not make it a live reading. Current and raw Recovery
result policies preserve this distinction. The freshness algorithm remains v2.
The eleven-key output is incompatible with a cached older closed ten-key schema:
future delivery requires fresh tool discovery/connector schema refresh and a
structured-output smoke check before declaring that client ready. Local tests
of the new schema do not prove old cached-client compatibility. See the
[mapping and compatibility ADR](../../adr/20261120-garmin-observed-wellness-mapping.md).

`get_daily_recommendation_completion` remains a separate read for one exact V4
snapshot. Coach calls it only when that result can affect a useful reply: an
explicit progress question, a relevant verified owner fact for an already-known
current recommendation, a reused current snapshot, or the single previous-day
candidate supplied during a full current Daily Coach response. The API selects
that candidate as the latest V4 snapshot for exactly the preceding Person-local
date and omits it when absent; Coach does not search older dates or make a
previous-completion call without it. The candidate is model-facing orchestration
context only, while the public `DailyAssessmentResult` structured contract and
the assessment policy inputs remain unchanged.

Completion presentation is evidence-aware. Reliable observed results suppress
duplicate confirmation questions; active corrected self-reports are attributed
to the user; partial results identify confirmed and missing evidence; unknown is
neutral; and conflicts preserve both automatic and manual claims. Every call and
reply remains paired with the same snapshot, action, and local date. A manual
question is reserved for cases where the answer changes the useful next step.

`get_daily_projection` is also the compatibility carrier for already open
conversations whose cached catalog does not contain `get_daily_assessment`.
Its public name, input/output schemas, `person:read` scope, and factual
`DailyProjection` structured result remain unchanged. For the matching current
Person-local day, the API adds the exact `DailyAssessmentResult` only to the
fresh model-facing content returned by the stable read. Historical or
date/timezone-mismatched projections remain factual-only. If the additional
assessment read is unavailable, the projection still succeeds, but the result
forbids deriving any daily status or domain action and permits only retrying the
assessment later.

`get_person_fact_timeline` is a separate `person:read` MCP read of current
recorded facts over at most 32 local dates. It does not claim a complete
history of Coach's conversational decisions, and its factual-only result does
not require a new recommendation. It adds no OAuth scope or separate service.

An existing MCP tool name is also a compatibility identity. Its published
input schema evolves additively: new fields are optional, old fields remain,
required sets do not grow, and enum values do not narrow. The API adapter may
accept a historical connector payload and normalize it into the current strict
domain command, but validation still completes before any writer service runs.
Frozen schema checks protect this boundary. A truly incompatible change uses a
new versioned tool name and an explicit transition period. Client metadata
refresh remains a release verification step, not a prerequisite imposed on an
already open user conversation.

Every successful MCP result exposes the same canonical data in `structuredContent`
and a separate JSON TextContent block, alongside its model-facing guidance. Clients
without structured-content support can therefore read both facts and write
confirmations. Errors with a structured state also expose that state as JSON text.
Every writer, including compatibility commands, declares an output schema and
validates its returned fact before presenting success. Empty or invalid write
results leave persistence unknown. A schema-valid `stale` outcome is an unapplied
command, never a successful save. Published result schemas omit fractional
`multipleOf` constraints and nested inline `$id` annotations for standard MCP
client validators; the API retains its strict domain/result validation, integer
divisors and numeric ranges. Root schema identities remain stable.

Unknown execution or response-preparation failures do not establish `not_saved`:
the transaction may already have committed. Coach verifies the exact current
fact and report identity before retrying, retaining the original key, target,
parameters and version expectations and preserving unrelated concurrent changes.
Equal values alone do not identify a report. If a read fails or cannot expose
the affected fact, the outcome stays unknown. Weight and Body measurement lists
use `limit`/`cursor`, not a `localDate` argument; date selection uses returned
facts. A valid canonical result with a successful domain outcome is sufficient
verification without a compulsory second read.

TASK-0178's shared result handling is Quality-accepted and delivered to staging
as `c12916d` on 2026-11-16. Public discovery matches the accepted source and the
standard MCP SDK compiles the deployed output catalog. Verification in the
original client conversation remains pending. See the
[deployment evidence](../operations/temporary-vm-deployment.md). No new domain
entities, services or migrations were introduced.

Relevant routine MCP results carry the current server-owned Coach reply policy
in model-facing content. Validation, execution, and OAuth failures carry a separate
fail-closed presentation that forbids success claims, advice based on unverified
facts, and user-facing implementation details while preserving the OAuth
challenge. This reaches already open conversations after their next actual tool
call even when they retain older initialization metadata. The client answers in the user's language
and may simply acknowledge a verified routine capture or correction. Advice,
interpretation, and questions depend on usefulness and the user's request.
Failures remain honest without fabricated causes or promises of background
saving. Ordinary replies omit tool/schema/storage mechanics; direct technical
questions may receive a plain verified explanation. Full Daily Coach answers
retain their API-owned decision-evidence boundary and have no routine sentence
limit. Factual-only and unavailable projections cannot be overridden by a
generic recommendation policy.

Training V2 provides `record_workout_session_v2`,
`correct_workout_session_v2`, `list_workout_sessions_v2`, and
`get_training_context_v2` under existing scopes. These preserve incomplete
reported facts and explicit completion. Training presenters prefer V2 when
available. Legacy MCP reads keep their structured schema and supply the
complete workout history in model-facing content when the legacy shape loses
evidence. New catalog availability needs
separate publication/refresh and client verification; per-result policy alone
cannot install new tools into a cached conversation. A confirmed targeted
program substitution uses the existing program lifecycle while preserving
untouched assignments and cadence. See the [fact-capture ADR](../../adr/20261002-capture-incomplete-facts-and-use-contextual-coach-replies.md).

The MCP initialization response and every tool description publish the same
PostgreSQL-authority, no-Google-Sheets-fallback, and fail-closed guidance.
This metadata guides ChatGPT behavior; hard enforcement remains Person-scoped
OAuth authorization plus PostgreSQL-backed API/domain services with no Sheets
writer or fallback dependency.

Authenticated Web exposes one `Chat with your AI Coach` action on Progress.
The link opens the server-owned launcher in a new top-level browsing context
with opener isolation, preserving the current Shape of You page. The accepted repository API
resolves the current Person's single active `chatgpt_chat` conversation binding
and constructs an allowlisted `https://chatgpt.com/c/{opaque-id}` redirect
server-side. Missing, disabled, ambiguous, or malformed bindings fail closed on
the Web origin without leaking the conversation identifier. The binding stores
no OAuth token and does not own fitness data.

The repository contract targets one existing persistent regular ChatGPT
conversation and does not own model selection. The operational binding remains
unchanged until a separately approved rebind; choosing Instant is a ChatGPT UI
setting, not a Shape of You URL or domain contract. Disconnecting the source
stops protected reads; reconnect and OAuth consent are explicit cutover steps.

That launcher is ChatGPT-specific, while the Daily Coach protocol is session-
and provider-neutral for independently approved MCP clients. Every approved
conversation reconstructs current state from `get_daily_projection` and the
required typed reads; no conversation history, provider memory, or token is
shared across clients. The `chatgpt_chat` launcher remains the only supported
one-click surface after operational rebind. Another provider remains unsupported and fails
closed until a separate capability probe verifies remote MCP, OAuth, scopes,
native confirmation, and typed read-back, and its own OAuth client receives
explicit approval. No client may fall back to chat history or Google Sheets.

Daily Coach is an interaction protocol inside that same conversation, not a
new chat runtime or persisted daily-plan boundary. MCP initialization guidance
uses `get_daily_assessment` as the decision authority when the current catalog
contains it. An already open conversation can receive the exact same current
assessment through fresh model-facing content of its stable
`get_daily_projection` read without changing that tool's structured contract.
The response preserves the API-returned status and one action rather than
adding prompt-owned nutrition, training, or recovery proposals.
The repository catalog adds `set_current_timezone` as its 24th tool with the
dedicated `person-timezone:write` scope. It changes only the Person IANA
timezone after an explicit unambiguous user statement and immediately retries
`get_daily_assessment`; a `person:read` token cannot call it. Authenticated Web
uses the existing preferences HTTP boundary with an atomic unset-only write, so
a stale browser cannot overwrite a concurrent explicit correction. The consent
surface names this narrow permission independently from fitness-fact writes.
Missing tools, MCP/OAuth authority, or typed read-back stop the workflow without
another data source or chat-history fallback. A failed, unavailable,
incomplete, or inconsistent required typed read leaves the affected field
unknown; it never proves absence, zero, or `no plan`, and dependent proposals
are omitted or explicitly qualified. User-facing Daily Coach responses use
plain Markdown without HTML entities or encoded whitespace.

A direct relevant user report authorizes one routine low-risk idempotent create
or correction through an existing typed Person-scoped tool without a duplicate
confirmation question. The Coach performs the unambiguous operation instead of
offering to record, correct, or estimate it later. The Coach follows every
successful mutation with an owning-domain typed result. That result may be a
separate read or a canonical snapshot returned from the committed command.
Unknown optional values remain partial/null;
later precise input appends a correction. Irreducible target/date/domain
ambiguity and destructive, credential, administrative, or material goal and
program changes remain confirmation-gated. ChatGPT native permission behavior
changes only during the separately approved connector cutover.
Routine creates do not require a pre-read. A Meal create is followed by
`list_meals` with the exact `localDate` input only. A Meal correction first uses
that same read to select the current complete Meal, overlays the user's
clarification, and submits one append-only full replacement. The canonical Meal
returned by a successful correction is sufficient verification, so an optional
later day/totals read cannot retract or replay it. Invalid or stale corrections
return typed recovery states that direct a bounded re-read/rebuild/retry flow;
an unpersisted clarification never becomes current authority.

The single staging connector has completed the deployed 23-tool discovery and
all 14 required synthetic writer/lifecycle canaries with read-back. TASK-0065
then paused the legacy writer, froze and reconciled the switch-time checkpoint,
and changed ChatGPT operations to one MCP-only writer. MCP initialization and
tool metadata prohibit Google Sheets fallback and require fail-closed behavior.
TASK-0067 then transferred staging operational
authority to PostgreSQL through that same connector. Google Sheets is now a
non-authoritative frozen legacy reference; direct client dual-write remains
forbidden.

Controlled legacy/rollback reads run from the operator workstation. The
Codex Google connector reads metadata and bounded ranges from the exact
`Fitness Tracker` spreadsheet through the operator's connected account, then
passes private mode-`0600` typed snapshots to the local importer. Connector
credentials and tokens are never extracted or delivered to staging; the API
has no Google credential or Sheets mutation operation.

Every tool call verifies the ES256 signature through Identity JWKS and checks
the exact issuer, audience/resource, expiry, and required scope. The API then
resolves an exact `(issuer, subject)` mapping to an active local User and an
unambiguous active Person grant. Writes require `owner` or `editor`; `viewer`
cannot mutate. Authenticated MCP execution always uses request-scoped Person
context and never falls back to the synthetic compatibility context.

If JWKS or the mapping store is temporarily unavailable, the API denies
execution and returns a retryable tool error without an OAuth challenge.
An invalid or expired bearer and missing permissions still receive the
standard challenge. For diagnosis, compare API authorization reasons with
Identity token exchange outcomes by time. Events contain only fixed categories,
never a bearer, subject, grant identifier or request body. They cannot prove
which client displayed an interactive prompt.

ChatGPT does not request a second conversational confirmation for an
unambiguous routine low-risk fact or correction. Irreducible ambiguity and
destructive, credential, administrative, or material goal and program changes
remain confirmation-gated. This interaction policy does not replace API
authorization. No raw prompt or full conversation is stored.

### Operational separation

The edge/ACME layer owns HTTPS certificate issuance and renewal. Staging uses
`https://identity.staging.shape-of-you.ru` as both the Identity origin and its
WebAuthn RP ID. Identity owns OAuth signing keys and their rotation. These key
lifecycles are separate. Staging transports the TOTP key-ring identifier and
encrypted key-ring secret into the root-owned Identity runtime environment and
validates the key ring before migrations or service replacement.
The same root-owned handoff transports the active OAuth signing-key identifier,
the external signing-key ring, and provider cookie keys. The API receives only
public trust configuration: Identity issuer, JWKS URI, and its own resource
identifier. OAuth signing keys and TLS certificate keys never share storage or
lifecycle.

## Evidence

- Operator selected a project-owned Identity service with vetted, replaceable
  protocol libraries on 2026-08-02.
- An isolated Node.js 24 protocol and persistence-shape spike passed on
  2026-08-03; the operator accepted `oidc-provider` and SimpleWebAuthn.
- Current OpenAI plugin authentication requirements were re-verified on
  2026-08-07 during independent quality review.
- TASK-0041 browser acceptance completed real WebAuthn and OAuth, authenticated
  landing revisit, API-session loss, reconnect, and protected path-and-query
  restoration on 2026-08-17.
- TASK-0075 verified that a brand-new authenticated ChatGPT Work conversation
  can select the existing Shape of You Staging plugin without install or OAuth
  reconnect, call `get_daily_projection` first with an exact date and timezone,
  and stop without writes or absence inference when a later typed read fails.
- TASK-0118 accepted the 25th read-only MCP tool, its closed schema,
  Person-local composition, provider-neutral delivery evidence, and fail-closed
  Coach wording without a new OAuth scope.
- TASK-0122 accepted contextual completion orchestration, exact previous-day
  candidate selection, unchanged public DailyAssessment structured content,
  and evidence-aware MCP presentation without a new OAuth scope.

## Decisions

- [Identity service ADR](../../adr/20260802-own-identity-service-and-use-replaceable-oauth-oidc-libraries.md)
- [User and Person separation](../../adr/20260730-separate-user-access-from-person-data-ownership.md)
- [Service autonomy](../../adr/20260728-deployable-service-autonomy.md)
- [Identity relational model](../../adr/20260803-model-identity-protocol-state-in-typed-lifecycle-tables.md)
- [Identity incident maintenance](../../adr/20260928-separate-identity-incident-maintenance-from-normal-staging-release.md)
- [Passkey-bound sliding sessions](../../adr/20260806-use-passkey-bound-sliding-identity-sessions.md)
- [Initial passkey bootstrap and CSRF](../../adr/20260806-bootstrap-first-passkey-and-require-origin-csrf-defense.md)
- [Account recovery](../../adr/20261228-account-recovery-with-independent-proofs.md)
- [Browser session revocation](../../adr/20261228-authoritative-browser-session-revocation.md)
- [Live journal updates](../../adr/20261228-live-journal-updates.md)
- [Pull-based import and writer cutover](../../adr/20260821-use-pull-based-sheets-import-and-exclusive-writer-cutover.md)
- [Shared Host/SNI ingress](../../adr/20260805-route-shared-vm-ingress-by-host-and-sni.md)
- [Static Nuxt edge delivery](../../adr/20260807-serve-static-nuxt-client-through-existing-edge.md)
- [Account language](../../adr/20261228-store-web-language-in-identity.md)
- [API-owned browser sessions](../../adr/20260812-use-api-owned-browser-session-cookies.md)
- [Same-origin browser return routes](../../adr/20260817-preserve-same-origin-browser-return-routes-through-oauth.md)
- [Progress overview authenticated default](../../adr/20260818-make-progress-overview-the-authenticated-default.md)
- [Refresh tokens by registered client policy](../../adr/20260825-issue-refresh-tokens-by-registered-client-policy.md)
- [Stable ChatGPT connector callback](../../adr/20260827-adopt-stable-chatgpt-connector-platform-oauth-callback.md)
- [Consent navigation through a same-origin document](../../adr/20261006-complete-consent-through-same-origin-navigation.md)
- [Training and raw Recovery import](../../adr/20260825-import-training-and-raw-recovery-observations.md)
- [Daily Coach over existing MCP tools](../../adr/20260827-orchestrate-daily-coach-over-existing-mcp-tools.md)
- [Backward-compatible MCP tool schemas](../../adr/20260902-evolve-mcp-tool-schemas-backward-compatibly.md)
- [Portable Daily Coach protocol](../../adr/20260828-keep-daily-coach-protocol-portable-across-approved-mcp-clients.md)
- [Automatic day context and optional daily movement](../../adr/20260917-automate-day-context-and-use-optional-daily-movement.md)
- [Connected Recovery freshness for Coach](../../adr/20260918-expose-connected-recovery-freshness-to-coach.md)
- [Contextual completion in the ordinary Coach flow](../../adr/20260921-use-recommendation-completion-in-ordinary-coach-flow.md)

## Open questions

- External staging incident drill, Security Review, and verification of measured
  signing-key cache/overlap behavior outside local tests.
- Production hostname, single-VM backup freshness and retention, and security
  monitoring. VM-loss RPO/RTO are not guaranteed under the temporary risk
  decision.
- End-to-end OpenID/OAuth conformance results for the implemented HTTP and
  interaction flow before production use.

## Related material

- [Architecture overview](overview.md)
- [Data ownership](data-ownership.md)
- [Deployment topology](deployment.md)
- [Stateful infrastructure](stateful-infrastructure.md)
