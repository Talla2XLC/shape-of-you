---
id: "operations-temporary-vm-deployment"
kind: architecture
title: "Temporary VM deployment"
status: draft
tags:
  - "deployment"
  - "github-actions"
  - "staging"
---

# Temporary VM deployment

## Summary

Runbook for shared-VM Shape of You staging. VM, PostgreSQL, GitHub, migration,
and deployment mutations always require the corresponding explicit approval.

The current staging VM is available to approved operators through the
operator-managed OpenSSH host alias `talking-to-ai`. This alias is a
workstation access convention; the protected GitHub Environment variable
`STAGING_VM_HOST` remains deployment authority for CI. Do not copy SSH
configuration or credential material into the repository.

## Content

### Preconditions

- Commit passed `CI`; API, Identity, edge, and Certbot GHCR images are selected
  by full digest.
- Environment `staging` contains required secrets/variables.
- Both `staging.shape-of-you.ru` and `identity.staging.shape-of-you.ru` resolve
  publicly to `STAGING_PUBLIC_IPV4`.
- VM has Python 3.7+, Docker Engine, Compose plugin, GNU `timeout`, `curl`, `getent`, `flock`,
  systemd, and `visudo`; ports `80` and `443` are allowed by the provider
  firewall.
- In `shared-ingress` mode, `/opt/shared-vm-ingress` exclusively owns those
  ports, external network `shared-vm-ingress` exists, HTTP reaches
  `shape-of-you-edge:8080`, and SNI/PROXY routing reaches port `8443`.
- In `standalone` mode, the ports are free or already owned by the Shape of You
  Compose project; no external ingress network is required.
- Separate databases/logins `shape_of_you_api` and `shape_of_you_identity`
  exist.
- Password-locked `shape-deploy` exists outside Docker group; operator installed
  root wrapper and sudoers rule.
- `/etc/shape-of-you/staging/api.env` and `identity.env` are `root:root` mode
  `0600`.
- Shared-cluster backup checkpoint is agreed.

Environment secrets:

```text
STAGING_DATABASE_URL
STAGING_API_BROWSER_SESSION_KEYS
STAGING_BROWSER_AUTH_SERVICE_KEY
STAGING_IDENTITY_SMTP_USER
STAGING_IDENTITY_SMTP_PASSWORD
STAGING_IDENTITY_DATABASE_URL
STAGING_IDENTITY_TOTP_ENCRYPTION_KEYS
STAGING_IDENTITY_OAUTH_SIGNING_KEYS
STAGING_IDENTITY_OAUTH_COOKIE_KEYS
STAGING_VM_SSH_PRIVATE_KEY
STAGING_VM_KNOWN_HOSTS
```

The deployment job selects the protected `staging` environment. For each
secret used there, declare its name under `workflow_call.secrets` in
`deploy-staging.yml` and pass the same name in the `deploy-staging` job of
`promote-staging.yml`. A missing binding can leave a value empty even when
direct deployment succeeds. Do not duplicate values into repository secrets.
The optional Intervals.icu integration also forwards
`STAGING_INTERVALS_ICU_CLIENT_SECRET` and `STAGING_INTEGRATION_ENCRYPTION_KEY_RING`.
Run `sh deploy/staging/scripts/tests/identity-deployment-contract.sh` after
changing the bindings. Check names only when diagnosing missing settings.

Variables:

```text
STAGING_VM_HOST
STAGING_VM_USER
STAGING_VM_PORT
GHCR_NAMESPACE
STAGING_ACME_EMAIL
STAGING_PUBLIC_IPV4
STAGING_DEPLOYMENT_TOPOLOGY
STAGING_IDENTITY_TOTP_ACTIVE_KEY_ID
STAGING_IDENTITY_OAUTH_ACTIVE_SIGNING_KEY_ID
STAGING_IDENTITY_SMTP_HOST
STAGING_IDENTITY_SMTP_PORT
STAGING_IDENTITY_SMTP_FROM
```

Before the first release with live session checks and email recovery:

1. Plan a joint Identity and API update. Generate a separate random service
   credential (43–128 base64url characters, no padding). Keep it distinct
   from the browser cookie key ring. Reusing Identity cannot rotate this key.
2. Approve the provider, retention policy and sender domain. Set a relay
   hostname, implicit TLS port (usually 465), single sender address and
   single-line credentials in the protected staging Environment. The release
   preflight checks TLS and authentication without sending mail. Verify
   actual delivery, language, rejection handling and sender reputation in
   a separately authorized delivery test before opening recovery to users.
3. Warn users to keep a working passkey and ideally add a spare before
   cutover. Old browser snapshots require sign-in again. Unfinished legacy
   recovery attempts expire. An authenticator alone cannot replace a lost
   passkey. After upgrading, verify an email address while still signed in.
4. Retain protected backups of both runtime files and database restore
   points. Roll back compatible services together. A UI rollback cannot
   restore revoked credentials or grants. Keep single-factor recovery closed.

Database URL shape:

```text
postgresql://shape_of_you_api:<secret>@host.docker.internal:5431/shape_of_you_api
postgresql://shape_of_you_identity:<secret>@host.docker.internal:5431/shape_of_you_identity
```

Never log or store the value in release manifests.

The OAuth signing-key ring contains private key material and the cookie key
ring contains bearer-equivalent provider secrets. Create and store them only
in the protected GitHub `staging` Environment. The corresponding active key id
is a non-secret variable. The deploy workflow and root wrapper require the
complete TOTP and OAuth groups whenever Identity deployment is enabled, then
write them only to root-owned `identity.env`. Do not print either generated
ring, copy it into chat, or commit it.

`STAGING_DEPLOYMENT_TOPOLOGY` accepts `shared-ingress` or `standalone`. The
current shared VM uses `shared-ingress`; the workflow defaults to that value
while the variable is absent. Set it explicitly before promotion. A dedicated
VM uses `standalone` and must have ports `80/443` free
or already owned by the Shape of You Compose project.

The corresponding render contracts are explicit:

```sh
docker compose \
  --file deploy/staging/compose.yaml \
  --file deploy/staging/compose.shared-ingress.yaml \
  --file deploy/staging/compose.identity.yaml \
  config

docker compose \
  --file deploy/staging/compose.yaml \
  --file deploy/staging/compose.standalone.yaml \
  --file deploy/staging/compose.identity.yaml \
  config
```

Deployment, renewal, and rollback select the same overlay from the allowlisted
topology stored in `release.env`; operators do not hand-edit the base Compose
file during a move.

### Publication and deployment

`publish-staging.yml` publishes SHA tags for API, edge, and the project Certbot
image and records provenance/SBOM; digest is deployment authority. It publishes
Identity only when the exact Identity source/build/Compose inputs changed.
Unknown history and every manual dispatch select the full Identity path. A
`main` push containing any path outside Markdown, `docs/**`, and `plans/**`
runs quality and publication without contacting the VM. Documentation-only and
plan-only pushes skip the whole publication workflow. Successful publication
uploads `staging-release-candidate-<full-sha>` for 30 days. The artifact contains
only repository/run provenance, exact release SHA, published digests, the
Identity update decision, and the expected deployed base release for Identity
reuse; newer candidates also declare API denied-`kid` capability version `1`.
It contains no credentials or runtime configuration.

To deploy the exact current `main`, manually dispatch `Promote staging` with
that one full 40-character SHA. The workflow resolves one successful matching
publication run on `main`, downloads only the exact candidate artifact, rejects
unknown, missing, duplicate, malformed, or mismatched fields without shell
evaluation, and then invokes `deploy-staging.yml`. If a documentation-only
commit advanced `main` after the last candidate, first manually dispatch
`Publish staging images` for current `main`. The root bootstrap continues to
require exact current `origin/main`, not an ancestor. Direct `Deploy staging`
dispatch remains the digest-based recovery path and defaults to full Identity;
it supplies full commit SHA, all image digests, separate API and Identity
schema compatibility flags, and the write-smoke choice. Both deployment paths
independently verify the API digest against an exact successful `main` publish
run and its candidate before SSH. Direct recovery cannot substitute an arbitrary
API digest. A legacy candidate without the capability field can still be
deployed for recovery, but cannot authorize Identity incident maintenance.
An expired or missing candidate fails closed and requires a new verified
publication or a separately approved recovery decision.
Fitness Tracker
imports are not part of deployment; controlled runs use the operator
workstation workflow documented in the migration strategy.

The Environment job invokes only:

```sh
sudo -n /usr/local/sbin/shape-of-you-staging-deploy
```

The stable bootstrap accepts a bounded `key=value` request, extracts only
`CONTROL_SHA`, verifies it against current `origin/main`, and invokes the fixed
`deploy/staging/scripts/deployment-controller.sh` path from that exact commit.
The versioned controller strictly validates the complete allowlist, creates
runtime env, uses temporary `DOCKER_CONFIG`, and runs `deploy.sh`. For an
API-only promoted release it reads the current root-owned manifest, validates
one exact Identity coordinate and both historical compatibility declarations,
then records `true` for the new no-op Identity transition in the complete
manifest with `IDENTITY_UPDATE_REQUIRED=false`.
Before inheritance, the controller also requires the atomic `current` release
ID to equal the candidate's expected staging base (the push `before` SHA used
for change classification). If staging skipped an intermediate release, the
promotion fails closed; manually publish current `main` to produce a full
Identity candidate, then promote that SHA.
It also requires the manifest's `IDENTITY_RUNTIME_ENV_SHA256` and Identity
digest to match the root-owned runtime env and the single running Compose
Identity container. Missing, ambiguous, or runtime-divergent current state
aborts deployment. CI sends no Compose,
scripts, paths, or arbitrary shell. Successful release updates `current` and
`previous`.

The versioned controller pulls each required image service sequentially: API,
changed Identity, edge, then Certbot. Unchanged Identity is not pulled. This
trades deployment duration for lower concurrent image extraction and page-cache
pressure on the constrained shared VM.

### Scoped image retention (source accepted, delivery pending)

The controller source invokes `image-retention.py` before image pulls under the
existing root-managed deployment lock. The helper uses Python 3 standard library,
reads only release image coordinates, and defaults to dry-run; controller use
passes `--apply`. It protects current/previous releases, the candidate, every
existing container (including stopped containers), and three newest images per
exact Shape API/Identity/edge/Certbot repository. Images with unrelated references
or no repository identity are excluded. Creation timestamps are ordered by
instant and nanoseconds, including variable fractional precision.

Missing protected images, unsafe release pointers/coordinates, changed inventory,
or Docker failures stop cleanup. Deletion uses exact image IDs without force;
no global prune, volume, database, log, or neighboring-project cleanup is allowed.
Available bytes and inodes are reported; zero availability fails closed. Positive
availability does not prove that the next image fits. Reserve thresholds remain
unset pending a separately agreed resource budget. Older release metadata is
retained; an older rollback may need an exact digest pull from GHCR.

Operator-approved one-time cleanup removed 597 old Shape images on 2026-10-06
(Person-local date), retaining 21 images including rollback/container references.
Free inode capacity recovered and the existing runtimes remained healthy. This
live cleanup does not prove installation of the new retention helper: its commit,
push and rollout remain pending. See the
[retention ADR](../../adr/20261006-bound-staging-docker-image-retention.md).

### Deployment execution

The Actions SSH client sends a keepalive every 30 seconds and fails only after
six unanswered probes; `BatchMode`, the dedicated key, and strict known-host
verification remain mandatory. API and changed Identity migrations each have a
fixed 300-second limit with a 30-second `TERM`-to-`KILL` grace period, and both
one-shot services use an init process. Each Identity readiness attempt uses a
fresh pool with one-second connection and three-second statement limits; up to
12 attempts run before the separate migration pool is created. That pool keeps
the session-local 30-second lock and 240-second statement limits and returns
before DDL when its full local/database journal metadata matches exactly.
Journal drift fails closed. An inherited Identity remains part of Compose and
smoke verification but is not pulled, migrated, reconciled, or replaced; the
edge update uses `--no-deps` to preserve that guarantee.

A failure names the migration and exit status. The controller uses bounded
Docker calls to stop the deterministic named container and confirm
`State.Running=false` before optional diagnostics. Only secret-safe Identity
phase/error output may be tailed; API logs are omitted. If stopped state cannot
be confirmed, the log tail is skipped. The controller then force-removes only
that container with a separate bound and fails closed unless its absence is
verified. It never calls unbounded `compose ps` on this path. Status `137` is
reported as ambiguous `SIGKILL` or timeout escalation. No runtime environment
value configures these limits.

For the control-tree fetch only, the bootstrap initializes the local Git
repository before network access and runs the fixed-origin fetch over Git
HTTP/1.1 with at most three attempts. The staging VM was verified to complete
the same public-repository operation over HTTP/1.1 while Git smart HTTP over
HTTP/2 failed during the POST exchange. Application ingress and API traffic
continue to support HTTP/2; this setting is not a system-wide Git or HTTP
configuration change. Exact `CONTROL_SHA` verification still runs after the
fetch.

Only a change to the bootstrap trust boundary or systemd/sudoers assets needs
operator installation from a verified checkout:

```sh
sudo sh deploy/staging/system/install-root-owned-assets.sh
```

When a release changes only the stable bootstrap executable, an operator may
instead install just the reviewed file with owner `root:root` and mode `0755`.
That one-time installation must precede the deployment retry; otherwise the VM
continues to execute the previously installed bootstrap.

GitHub Actions never runs this installer. Ordinary controller, Compose,
migration, smoke, and runtime-field changes are used by the next explicitly
promoted verified commit and require no SSH maintenance.

The completed Identity cutover used a backward-compatible preparation release
before the digest, database URL, and Identity schema-compatibility declaration
became one mandatory input group. The controller writes
`/etc/shape-of-you/staging/identity.env` independently from `api.env`. An
Identity release can automatically roll back only when both API and Identity
schema compatibility and predefined-client compatibility are explicitly true.
Older releases remain renderable without the optional Identity overlay and
expect the historical edge `503`.

Before the first OAuth/MCP-capable deployment, add the two OAuth secrets and
active signing-key variable listed above, perform the one-time replacement of
the old field-aware wrapper with the reviewed stable bootstrap, and deploy the
accepted release. Stage that exact commit through a non-`main` preparation ref
so the VM installation completes before updating `main`; this avoided the
historical automatic deployment racing the old wrapper. Later controller
protocol changes use the normal publication and manual-promotion flow. Create
the exact API subject
binding through the provided operator CLI. For the reserved ChatGPT client,
set the non-secret staging Environment variable
`STAGING_IDENTITY_CHATGPT_REDIRECT_URI` to the exact stable callback
`https://chatgpt.com/connector_platform_oauth_redirect`. Every Identity
deployment rejects any other value, runs migrations, then executes
`oauth-client:reconcile-predefined` before replacing runtime.
Missing or invalid configuration and database drift that cannot be reconciled
abort before replacement. Subject binding remains an explicit operation;
reserved client reconciliation is automatic and never deletes clients absent
from the manifest. Exact callback rotation invalidates only transient
authorization codes and interaction rows that reference a retired callback;
durable grants, sessions, refresh credentials, and security events survive the
transaction.

The initial HTTP-to-HTTPS cutover used a temporary deployment gate. With
separate approval, the operator:

1. completed the coordinated [shared ingress](shared-vm-ingress.md) maintenance
   cutover and validated both existing talking-to-ai traffic and Shape of You
   HTTP routing;
2. set `STAGING_ACME_EMAIL` to the operational certificate contact and
   `STAGING_PUBLIC_IPV4` to the VM public IPv4;
3. updated the VM checkout to the reviewed `main` commit and ran the root asset
   installer above;
4. manually dispatched `Deploy staging` with the exact commit and image
   digests published by the reviewed `main` run;
5. verified certificate issuance, HTTPS smoke, both existing applications, and
   rollback readiness;
6. retired the temporary gate.

The cutover completed on 2026-08-05. Successful non-documentation-only `main`
publication now creates an immutable candidate and never contacts the VM.
`Promote staging` is the normal explicit delivery gate; direct `Deploy staging`
dispatch remains available for a digest-based recovery attempt. The
historical sequence prevented the new workflow input contract from racing the
old installed root wrapper; the stable bootstrap removes this class of
steady-state rollout race.

### Identity signing-key incident maintenance

The repository provides an operator-only, root-run
`deploy/staging/scripts/identity-incident-maintenance.sh` with `stage`,
`activate`, `retire`, and `resume` phases. This path has passed a local simulated
drill; it has not been run on staging. Each real phase, candidate runtime file,
key rotation, and authority revocation requires explicit operational approval.
Candidate `api.env` and `identity.env` files must be complete, root-owned mode
`0600`, and kept outside Git. Do not print or log their values.

`stage <api-candidate> <identity-candidate> <old-kid> <new-kid>` requires a
deployed API digest bound to a successful CI publication candidate with deny
capability version `1`. It first installs the API deny policy and replacement
browser-session cookie key, recreates API from the pinned release digest, and
checks readiness and deny behavior in that container. It then starts Identity
in JWKS-only mode, confirms external metadata, usable old/new ES256 JWKs,
`/ready=503` and token issuance `503`, and globally revokes Identity sessions,
session authorizations, and refresh families. The incident marker records the
first successful external JWKS observation.

`activate <identity-candidate>` waits the full configured publication interval
(minimum 660 seconds) from that observation. `retire <identity-candidate>`
waits the verification overlap enforced by Identity lifecycle metadata and
confirms the old key is absent externally. `resume <identity-candidate>`
returns issuance and `/ready=200` while retaining API deny. A failed phase
leaves a `preparing-*` marker and stops Identity for investigation. Active
maintenance blocks ordinary deployment and all rollback; active deny also
blocks rollback. After `resume`, a full verified Identity deployment with the
same deny policy rebaselines the runtime and immutable release manifest and
removes the marker. Ordinary Promote readiness and smoke are never relaxed.

### TLS activation and renewal

The first TLS-capable deployment verifies both DNS answers, the external
network and shared-ingress listeners in shared mode, or exclusive port
availability in standalone mode. If no certificate exists, it removes the old
edge endpoint, starts the HTTP-only bootstrap edge under the selected
transport, verifies both public Host routes with a temporary challenge,
requests one certificate for both exact names through the HTTP-01 webroot,
copies only the serving chain/key into the nginx volume, validates nginx, and
starts the HTTPS edge. Existing ACME state is reused on later deployments.

The installer enables `shape-of-you-staging-cert-renew.timer`. It checks twice
daily with a randomized delay. A renewal run shares the deployment lock, runs
`certbot renew`, refreshes the serving copy, validates nginx, and reloads it.
Before the first TLS-capable release is active, the wrapper exits successfully
without attempting Compose.

Read-only checks:

```sh
systemctl list-timers shape-of-you-staging-cert-renew.timer
systemctl status shape-of-you-staging-cert-renew.timer
journalctl -u shape-of-you-staging-cert-renew.service --since today
curl -I http://staging.shape-of-you.ru/
curl -I https://staging.shape-of-you.ru/
```

A manual renewal invocation, certificate issuance, firewall change, or service
restart is a VM mutation and requires separate approval. Never copy ACME
account data, private keys, or runtime environment contents into logs or chat.

### Stop

Stopping is a VM mutation and needs approval:

```sh
docker compose \
  --project-name shape-of-you-staging \
  --env-file <release-env-file> \
  --file deploy/staging/compose.yaml \
  down
```

This does not affect unrelated Compose/PostgreSQL.

## Evidence

- Staging Compose, publish/deploy workflows, and deployment scripts.
- On 2026-10-09, operator-approved [Promote staging run 37918246971](https://github.com/Talla2XLC/shape-of-you/actions/runs/37918246971)
  applied exact release `634237ff855a674f9a6b7cd28ed1b5a7ba81792a` after successful
  [full publication 37917078484](https://github.com/Talla2XLC/shape-of-you/actions/runs/37917078484).
  The earlier push publication succeeded, but its promotion first met a busy
  deployment lock and then rejected an expected base that had never been deployed.
  Standard manual full publication removed that inheritance assumption and
  included Identity; no deployment guard was bypassed. The pipeline completed
  API migrations at `10:33:38Z` and Identity migrations at `10:33:45Z`;
  Identity reported journal result `current`. TASK-0169 authored no migrations.
  Smoke passed and exact deployment completed at `10:34:41Z`. Public API and
  Identity readiness returned HTTP 200. A parallel authorized Recovery and
  Daily Decision Context read pair returned `available` for `2026-10-09`.
  Write smoke was disabled; no personal writes were used for verification.
  This verifies delivery and current reads, not the cause of an earlier lost
  diagnostic UUID or reliability under arbitrary load.
- On 2026-10-09, the operator-approved [Promote staging run 37907104925](https://github.com/Talla2XLC/shape-of-you/actions/runs/37907104925)
  applied exact release `2ff996b9d4e15927347250216ac64497e02018ef` after successful
  [publication 37905952320](https://github.com/Talla2XLC/shape-of-you/actions/runs/37905952320).
  The deployment pipeline completed its API migration step at
  `2026-10-09T08:48:11Z`; TASK-0168 authored no new migration. Identity source
  was unchanged and its deployed image was reused, so this promotion did not
  execute Identity migrations. Pipeline smoke passed at `08:49:02Z`, followed
  by exact-release deployment completion. Public API and Identity readiness
  returned HTTP 200, and authorized Recovery and Daily Decision Context reads
  succeeded after deployment with the new MCP guidance. Write smoke was disabled.
  These successful reads do not establish the cause or resolution of an earlier
  intermittent read failure.

- On 2026-11-09, operator-approved [full publication 42580368493](https://github.com/Talla2XLC/shape-of-you/actions/runs/42580368493)
  and [Promote staging 42581498688](https://github.com/Talla2XLC/shape-of-you/actions/runs/42581498688)
  delivered TASK-0176 release `ef52e4890c45b9cf0cf82d3bcc71e5c820e7007a`.
  The initial push publication succeeded; its promotion 42580241342 rejected
  the expected staging base before migrations. The standard full-publication
  route included Identity and removed the inheritance assumption without
  bypassing guards. The staging pipeline completed API migration at
  `07:48:41Z`, Identity migration at `07:48:45Z` (journal `current`), and smoke
  plus exact-release deployment at `07:49:41Z`. TASK-0176 authored no migrations;
  write smoke was disabled. API and Identity public readiness returned HTTP 200.
  Public MCP discovery now lists 43 tools, including all three new program
  lifecycle actions and no legacy progression actions. Initialize policy SHA256
  matches the local implementation. The initially unavailable browser later became reachable. The ChatGPT web
  Shape of You connection was refreshed; a new test conversation recognized
  all three lifecycle tools and passed prompted fictional scenarios without
  domain reads or writes. Existing sessions may retain old definitions.
  This does not claim blind or longitudinal Coach validation.

- On 2026-11-16, operator-approved [full publication 43832206133](https://github.com/Talla2XLC/shape-of-you/actions/runs/43832206133)
  and [Promote staging 43833391693](https://github.com/Talla2XLC/shape-of-you/actions/runs/43833391693)
  delivered TASK-0178 release `c12916da35117c1e6e7be20c5d553fed9f8941c0`.
  Full publication avoids relying on unverified Identity inheritance from the
  preceding documentation-only `main` commit. The pipeline actor in staging
  completed the API migration step at `08:43:43Z`, Identity at `08:43:48Z`
  (`journal_current` at `08:43:47Z`), smoke at `08:44:46Z`, and exact-release
  completion immediately afterward. TASK-0178 authored no migrations; write
  smoke was disabled. Public API and Identity readiness returned HTTP 200.
  Public discovery returns 43 tools; all 23 visible writers declare result
  schemas. The 41 tools shared with the local comparison fixture exactly match
  accepted input/output schemas, descriptions and annotations. One standard
  MCP SDK validator compiles every deployed output schema. No personal facts
  were read or written, no manual SSH was used, and the original client
  conversation was not verified. This establishes implementation and staging
  delivery completion, not the original acknowledgement-loss cause or
  longitudinal Coach behavior. Production, tags and GitHub Release remain
  separate gates.

- On 2026-11-13, operator-approved [full publication 43417236571](https://github.com/Talla2XLC/shape-of-you/actions/runs/43417236571)
  and [Promote staging 43418547067, attempt 3](https://github.com/Talla2XLC/shape-of-you/actions/runs/43418547067/attempts/3)
  delivered TASK-0177 release `3cd1930bb9eca13d91fbc688e5ca6a8a7030d97f`.
  The pipeline completed API migrations at `12:11:28Z`, Identity migrations at
  `12:11:33Z` (journal `current`), and smoke at `12:12:30Z`. TASK-0177 authored
  no migrations; write smoke was disabled. The current release pointer matches
  the exact SHA; API, Identity and edge are healthy, and public readiness is 200.
  Public MCP discovery advertises the Meal output schema and initialize policy
  exactly matches accepted source. No personal reads or writes were used.
  Attempt 1 stopped on the deployment/renewal lock before migrations. Attempt 2
  completed API migrations but timed out on Identity and could not verify Docker
  cleanup. During the incident, console evidence confirmed host OOM killed a
  `talking-to-ai` process; direct and `german-vpn`-routed SSH/HTTP/TLS stalled.
  This does not identify the initiating allocation or prove the migration caused
  OOM. Access recovered without an operator restart; before attempt 3, Docker was
  responsive, migration containers were absent and the previous release healthy.
  The VM had 1.9 GiB RAM, 486 MiB swap and approximately 650 MiB available RAM;
  disk/inode exhaustion was absent. Runtime memory limits exist, but migration
  services have no `mem_limit`. Shared-host resource budgeting remains separate
  work; successful retry does not establish that the OOM risk is resolved.

- 2026-11-20: TASK-0179/0180 direct Garmin integration delivered as exact release
  `5a29f6f5d5516f73c79f9111600d43df7faea575` through
  [full publication 44709938376](https://github.com/Talla2XLC/shape-of-you/actions/runs/44709938376)
  and [Promote staging 44711897167](https://github.com/Talla2XLC/shape-of-you/actions/runs/44711897167).
  The operator explicitly approved commit, push and staging deployment. The
  GitHub Actions pipeline ran API migrations on staging, including the pending
  `20261120120000_garmin_personal_identity.sql` (API migration completed
  `09:36:08Z`), then Identity migrations (`09:36:14Z`), readiness and smoke
  (`09:37:12Z`). The exact release completion marker followed at `09:37:12Z`.
  Fresh public Web/API/Identity readiness returned 200; Garmin routes are
  advertised in OpenAPI. A new standard MCP SDK client parsed all 43 tools,
  compiled all 43 output schemas and validated a synthetic eleven-key Recovery
  result including `body_battery`. No personal reads/writes, provider switch,
  account import or direct operator SSH were used. Existing clients with cached
  ten-key schemas require fresh discovery before their own verification.
  Live FIT decoding and real-account typed import remain unverified; production
  and retained Intervals cutover are separate gates. The earlier publication
  failed on the obsolete ten-key integration fixture; accepted follow-ups fixed
  it and the SDK root-object output metadata before final promotion.

- 2026-11-20: TASK-0181 deployed as exact release
  `47ba3f3dfaa7d44997cb06169b5aefed42e41398` through
  [full publication 44745557157](https://github.com/Talla2XLC/shape-of-you/actions/runs/44745557157)
  and [Promote staging 44746953985](https://github.com/Talla2XLC/shape-of-you/actions/runs/44746953985).
  The operator authorized completing the journal upgrade and staging delivery.
  Private API and Identity custom-format backups were flushed and archive-checked
  before migration. GitHub Actions completed API migration at `13:45:58Z`,
  Identity migration at `13:46:04Z`, and smoke at `13:47:13Z`; all three exact
  new API migration hashes were also confirmed in staging PostgreSQL.
  Compatible runtime deployment preceded the live journal-v2 upgrade. The new
  seal was verified through `13:54:00.634Z`; the writer barrier was released
  and subsequent scheduled synchronization succeeded. See the
  [journal recovery runbook](postgresql-backup-and-restore.md).
  Independent operational acceptance confirmed healthy exact-release API,
  active sync timer, owner-only journal/seal/forensic files, three public
  readiness responses at 200, all five cutover OpenAPI paths, and standard MCP
  discovery with 43 tools, 43 compilable output schemas and an eleven-key
  synthetic Recovery result. No personal Garmin call or account cutover ran.
  The first push publication failed because the isolated edge builder lacked
  contracts source; the accepted build-input fix resolved it. A full publication
  was required because the push candidate's expected base was not deployed.

- 2026-11-21: TASK-0182 delivered as exact release
  `9bf8f1c4536b259854b55a62055dd1c83615cc2f` through
  [full publication 44899869203](https://github.com/Talla2XLC/shape-of-you/actions/runs/44899869203)
  and [Promote staging 44900742786](https://github.com/Talla2XLC/shape-of-you/actions/runs/44900742786).
  GitHub Actions applied the API migration at `11:48:43Z`; the Identity runner
  confirmed its existing journal current at `11:48:49Z`. Runtime readiness and
  staging smoke passed at `11:49:59Z`. The operator-authorized agent matched the exact new API migration SHA-256
  in staging PostgreSQL. Owner-only pre-transfer backups
  were flushed and archive-checked before deployment.
  The operator-approved sole-account transfer then used the existing API-owned
  policy with local wellness boundary `2026-11-21` and activity boundary
  `2026-11-21T11:54:20.481Z`, without relaxing the public future-day gate.
  A shared staging writer barrier and stopped API workers preceded pending
  credential preparation. The real journal-v2 checkpoint sealed through
  `2026-11-21T11:56:41.296Z` before ordinary proof/CAS activation. First direct
  import succeeded at `12:00:02.892Z`; existing activity/workout/link and pre-day
  Recovery fingerprints matched exactly, with normal cross-provider corrections
  retaining same-day history. Workers resumed and a later automatic Garmin
  pass succeeded; no old target activity or wellness records crossed the bounds.
  The journal timer is active and its last service result is successful.
  Public Web/API/Identity checks returned 200. Fresh MCP discovery compiled all
  44 output schemas, including the composition read tool. Independent connected
  application reads confirmed HRV, overall sleep score and timestamped Body
  Battery delivery plus Fitness in Daily Decision; absent Nutrition logs stayed
  absent. Independent operational Quality accepted these results. Initial helper
  launch/configuration errors failed closed before their affected writes;
  subsequent recovery remained fenced;
  no fake journal proof, repeated key input or rollback was used. Production
  and release tags were not involved. See the
  [typed import ADR](../../adr/20261120-import-complete-useful-garmin-personal-data.md).

## Decisions

- [Temporary deployment ADR](../../adr/20260728-use-temporary-vm-deployment-with-shared-postgresql.md)
- [Dedicated identity ADR](../../adr/20260729-use-dedicated-staging-deployment-identity.md)
- [Automatic staging ADR](../../adr/20260729-auto-deploy-main-to-staging.md)
- [Bound automatic staging delivery](../../adr/20260903-bound-automatic-staging-delivery.md)
- [Manual immutable staging promotion](../../adr/20260922-promote-staging-manually-with-immutable-candidates.md)
- [End-to-end staging migration bounds](../../adr/20260917-make-staging-migration-bounds-end-to-end.md)
- [Component-aware Identity delivery and bounded readiness](../../adr/20260921-skip-unchanged-identity-delivery-and-bound-readiness-probes.md)
- [Identity incident maintenance](../../adr/20260928-separate-identity-incident-maintenance-from-normal-staging-release.md)
- [Shared Host/SNI ingress](../../adr/20260805-route-shared-vm-ingress-by-host-and-sni.md)
- [Stable ChatGPT connector callback](../../adr/20260827-adopt-stable-chatgpt-connector-platform-oauth-callback.md)

## Open questions

- Runbook evidence must be refreshed after each separately approved staging
  migration/deployment/rollback drill.

## Related material

- [Topology](../architecture/deployment.md)
- [Shared ingress](shared-vm-ingress.md)
- [Rollback](temporary-vm-rollback.md)
- [Provisioning](postgresql-provisioning.md)
- [Backup](postgresql-backup-and-restore.md)
- [SSH tunnel](postgresql-ssh-tunnel.md)
