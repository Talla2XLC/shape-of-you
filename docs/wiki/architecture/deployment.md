---
id: "architecture-deployment"
kind: architecture
title: "Deployment topology"
status: draft
tags:
  - "deployment"
  - "infrastructure"
  - "runtime"
---

# Deployment topology

## Summary

Temporary staging runs on a shared VM. GitHub Actions builds immutable images;
an operator-owned transport ingress selects independently owned application
edges; a dedicated `shape-deploy` identity invokes a constrained root-owned
bootstrap. Shape of You nginx, Certbot, and a root-owned systemd timer own the
project certificate lifecycle.

Approved operator access to the current staging VM uses the operator-managed
OpenSSH host alias `talking-to-ai`. CI continues to resolve its deployment
target exclusively from the protected `STAGING_VM_HOST` Environment variable;
the local alias is not deployment authority and carries no repository-managed
credentials.

The accepted first browser release adds a static Nuxt artifact to the existing
Shape of You edge image. It does not add a frontend container or release
coordinate.

## Content

### Delivery

Accepted controller source now includes scoped Docker image retention under the
existing deployment lock, protecting current/previous/candidate and container
references. Installation of that source change remains pending; the
[retention ADR](../../adr/20261006-bound-staging-docker-image-retention.md) and
[staging runbook](../operations/temporary-vm-deployment.md) define its boundaries.

Pushes to `main` that include any path outside Markdown, `docs/**`, and
`plans/**` run quality and publish SHA-linked GHCR images, but do not contact
the VM. Documentation-only and plan-only pushes do not start the publication
workflow; manual publication remains available. A successful publication emits
a 30-day release-candidate artifact bound to its repository, workflow run,
exact current-`main` SHA, image digests, Identity update decision, and the
expected deployed base release when Identity is inherited. The
separate `Promote staging` workflow accepts only that full SHA, revalidates the
successful publication and strict candidate fields, and then invokes the
protected reusable deployment. API, edge, and Certbot are built and attested
for every candidate. Identity is
built and attested only when `.dockerignore`, `apps/identity/**`, its root build inputs, or its
staging Compose overlay changed; unknown history and manual dispatch use the
full Identity path. All four exact coordinates still belong to one atomic
release. An API-only release inherits the validated Identity coordinate from
the current immutable release manifest and records `true` compatibility for
the no-op Identity transition. Reuse also requires the current manifest's
release ID to equal the candidate's expected staging base; this prevents a
skipped Identity-changing candidate from being silently omitted. A mismatch
fails closed and requires a manually published full candidate for current
`main`. The current manifest's runtime-environment hash and image digest must
also match the root-owned `identity.env`
and the single running Compose Identity container. Input
is a bounded `key=value` request to
`/usr/local/sbin/shape-of-you-staging-deploy`. The VM receives no build context,
toolchain, writable scripts, or Compose file from CI.

The deployment controller pulls API, changed Identity, edge, and Certbot
serially instead of asking Compose to fetch them concurrently. Promotion may
therefore take longer, but avoids unnecessary parallel image decompression and
page-cache pressure on the constrained shared VM. The reusable deployment
remains serialized and retains its migration, reconciliation, smoke, rollback,
and immutable release-pointer behavior.

`shape-deploy` is outside Docker group and has passwordless sudo only for the
bootstrap without arguments. The stable bootstrap extracts only
`CONTROL_SHA`, fetches a root-owned control tree from verified `origin/main`,
requires an exact head match, and invokes the fixed versioned controller path
from that commit. The controller owns the evolving release-field allowlist,
validation, runtime environments, registry login, and deployment. Adding an
ordinary deployment parameter therefore requires no bootstrap reinstall.
The GitHub Actions SSH client sends keepalives every 30 seconds and tolerates
six unanswered probes while preserving strict known-host verification.

The bootstrap creates an empty local Git repository without network access,
then performs the fixed-origin control fetch with Git HTTP/1.1 and three
bounded attempts. This narrow transport setting works around the verified
HTTP/2 failure of Git smart-HTTP POST requests from the staging VM; it does not
change HTTP/2 support at the application ingress, Web, API, Identity, or MCP
boundaries. Exact `CONTROL_SHA` verification remains mandatory after fetch.

### Runtime and data

The root-owned `/opt/shared-vm-ingress` Compose project is the only owner of
host ports `80` and `443`. It routes HTTP by Host and opaque TLS by SNI over the
external `shared-vm-ingress` Docker network. It stores no certificates. Shape
of You nginx is reachable only as `shape-of-you-edge:8080/8443`, terminates its
own TLS, serves HTTP-01 and redirects, routes `/api/` to the internal API, and
routes `https://identity.staging.shape-of-you.ru` to the internal Identity
service. That exact HTTPS origin is also the staging WebAuthn RP origin.
Unknown hosts fail closed at both boundaries. PROXY protocol preserves client
addresses for logging, forwarding, and rate limiting.

The edge replaces X-Real-IP. For recovery email quotas, Identity accepts a
single IP only from a socket peer matching the current Compose edge address
when IDENTITY_TRUSTED_EDGE is configured. Other callers use the socket peer.
Public requests retain the five-per-second IP budget. POSTs to the two
Identity session and grant check routes use a separate IP budget of 128/s
with a burst of 256 for concurrent journal checks. Identity checks the
service credential before processing either request.

The long-lived Shape of You edge resolves the replaceable `api` and `identity`
Docker network aliases at runtime through Docker's embedded DNS. Shared nginx
upstream zones update container addresses without requiring an edge restart,
so replacing a healthy single-replica service cannot leave edge pinned to the
removed container. This removes the stale-address window but does not claim
zero downtime while the replacement process itself is not ready.

On `staging.shape-of-you.ru`, edge serves the static Nuxt client by default
while `/api`, `/api/`, `/.well-known/oauth-protected-resource`, and edge probes
retain their current owners. On `identity.staging.shape-of-you.ru`, edge serves
the same client by default while `/.well-known/`, `/oauth/`, `/v1/`, and the
existing Identity probes continue to reach Identity. Reserved locations always
take precedence over the static fallback and must not return client HTML for an
upstream error or unknown backend route.

The static artifact is the initial delivery mode rather than a permanent SSR
restriction. A future stateless Nuxt/Nitro service can replace static fallback
behind the same edge and origins when a measured server-rendering or independent
release requirement justifies the extra runtime.

The base staging Compose file has two deployment overlays. Current staging uses
`shared-ingress`; a dedicated VM uses `standalone`, where Shape of You nginx
publishes `80/443` directly and does not expect PROXY protocol. Both modes use
one generated nginx configuration template and preserve the same Certbot,
volumes, services, probes, and release process. `DEPLOYMENT_TOPOLOGY` is stored
with the release so renewal and rollback cannot silently select another mode.

One exact-name certificate covers both staging hosts. Certbot persists ACME
account and renewal state in dedicated volumes. nginx mounts only a restrictive
serving copy of the current chain and private key. A root-owned systemd timer
runs the renewal check twice daily, validates nginx, and reloads it. Certbot has
no Docker socket, and application services receive no TLS material.

A separate root-owned systemd timer schedules Recovery erasure journal
synchronization. Each invocation validates the fixed owner-only host journal,
then launches a short-lived non-root container from the active API digest with
the host directory directly bind-mounted and the existing root-owned API
environment passed as an env file. The command runs only for pending journal
acknowledgements, seals and durably verifies a unique checkpoint before updating
PostgreSQL, and fails closed on journal or mount errors. It is not a long-lived
Compose worker, and the internet-facing API receives no journal mount. The
versioned installer runs from the verified deployment controller only after a
successful application deployment, so future releases require no manual wrapper
changes.

API owns `shape_of_you_api`; Identity independently owns
`shape_of_you_identity`. Each has a separate login, credentials, root-owned
runtime env file, one-shot migration service, and database-access Docker
network. Both containers reach host port `5431` through
`host.docker.internal`, not the unrelated Compose network. Existing external
database exposure is a throwaway-staging limitation; developer access should
use SSH tunneling.

Staging runs changed API and Identity one-shot migration services with an init
process. Each command has a 300-second outer limit and 30 seconds from `TERM`
to `KILL`. Identity readiness uses up to 12 disposable database pools: each
attempt has a one-second connection timeout and three-second statement timeout,
executes `select 1`, and closes before the next attempt. Only after readiness
succeeds does Identity create its migration pool with process-owned PostgreSQL
session limits of 30 seconds for lock acquisition and 240 seconds per statement.
An exact match between the complete committed Identity migration journal and
database journal returns a no-op before Drizzle DDL; an absent or exact older
prefix uses the normal migrator, while malformed, ahead, or divergent metadata
fails closed.

Each one-shot container has a deterministic name. After failure, the controller
uses independently bounded Docker operations to stop it and confirm it is no
longer running before optional diagnostics. Only the Identity runner has a
secret-safe bounded log-tail contract; API logs are omitted. The controller
then force-removes only that container and fails unless its absence is verified.
There is no unbounded Compose status call. Exit status `137` remains ambiguous
`SIGKILL` or timeout escalation. These limits are versioned process behavior,
not environment-controlled or server-wide PostgreSQL configuration.

### Security and portability

Staging uses HTTPS and browser/API authentication. Its normal API runtime runs
in authenticated Person-context mode; the synthetic context remains limited to
one-shot operational migrations and explicitly selected test flows.

API remains stateless with environment configuration, probes, graceful
shutdown, and stdout/stderr logs. Migrations run as a one-shot service from the
same image digest. `STAGING_DATABASE_URL` is delivered through protected
Environment input into root-owned `/etc/shape-of-you/staging/api.env` mode
`0600`. No Kubernetes assets exist yet.

VM resources are limited and swap is in use. Current limits (`384m` API,
`64m` edge) require observation before adding load.

Identity runs from its independently published digest through the staging
overlay. When Identity delivery is required, the versioned deployment
controller writes its database URL only to root-owned
`/etc/shape-of-you/staging/identity.env`, applies Identity-owned migrations,
reconciles the versioned predefined OAuth client policy through an
operations-only process, waits for database-aware readiness, and then starts
edge. When Identity is unchanged, `IDENTITY_UPDATE_REQUIRED=false` preserves
its Compose topology and external smoke checks but skips Identity pull,
configuration probe, migration, reconciliation, and direct or dependency-driven
runtime replacement. The
controller fails closed rather than reusing a missing, ambiguous, invalid, or
runtime-divergent current manifest. The exact ChatGPT callback comes from the protected staging Environment
as non-secret external configuration and is never stored in the manifest or
deployment logs. API schema, Identity schema, and predefined-client
compatibility are declared independently; automatic rollback of an Identity
release requires all applicable declarations to be true. Edge/ACME owns TLS
certificates; Identity owns OAuth signing keys and OAuth client policy.
Predefined scope contraction is an explicit breaking client-policy transition:
reconciliation transactionally revokes authorization state carrying retired
scopes before deleting allowlist rows, and the release declares client
compatibility false so the controller cannot automatically restore an older
Identity image against the contracted policy.

The root-owned runtime handoff also requires the Identity TOTP key ring, OAuth
active signing-key identifier, OAuth signing-key ring, and provider cookie key
ring whenever Identity deployment is enabled. API trust settings are fixed
public values in the staging Compose contract: the Identity issuer and JWKS
URI plus the external MCP resource
`https://staging.shape-of-you.ru/api/mcp`. Identity uses that same resource
identifier when issuing audience-bound access tokens.

The same root-owned API runtime handoff carries its browser-session signing key
ring. The key ring is a protected staging secret, is never exposed to the
static Web artifact, and lets the API verify a retained key during a bounded
rotation overlap.

API and Identity share a separate browser-session verification credential.
Both services receive it in the protected runtime handoff. Reusing Identity
requires the current runtime fingerprint and an unchanged credential.
A full Identity update also requires an authenticated implicit-TLS relay
and a sender. Only Identity receives mail credentials. Before migrations the
candidate checks relay trust and authentication without sending a message.
The [staging runbook](../operations/temporary-vm-deployment.md) covers
initial setup and user impact.

The versioned handoff also carries the optional Intervals.icu integration
contract: client id, client secret, exact HTTPS redirect URI, integration
encryption key ring, and active key id. A completely absent group leaves the
adapter unavailable; a complete group activates it automatically; any partial
group fails deployment and application configuration validation. Values travel
through the existing protected Environment and root-owned API environment; no
release requires a second enable switch or manual VM editing, and no provider
credential is embedded in the repository or static Web artifact.

The edge exposes the API-owned MCP endpoint at `/api/mcp` while its internal
route remains `/mcp`. Deploying the endpoint does not itself authorize a user:
the API migration, explicit Identity subject-to-User binding, registered
ChatGPT client, consent, and active Person grant remain separate gates.

## Evidence

- Read-only VM/container inventory, PostgreSQL 17.4 access evidence, and
  repository workflows/manifests.

## Decisions

- [Temporary shared-VM deployment](../../adr/20260728-use-temporary-vm-deployment-with-shared-postgresql.md)
- [Verified main deployment control](../../adr/20260729-use-verified-main-for-staging-deployment-control.md)
- [Bound automatic staging delivery](../../adr/20260903-bound-automatic-staging-delivery.md)
- [Manual immutable staging promotion](../../adr/20260922-promote-staging-manually-with-immutable-candidates.md)
- [End-to-end staging migration bounds](../../adr/20260917-make-staging-migration-bounds-end-to-end.md)
- [Component-aware Identity delivery and bounded readiness](../../adr/20260921-skip-unchanged-identity-delivery-and-bound-readiness-probes.md)
- [Shared Host/SNI ingress](../../adr/20260805-route-shared-vm-ingress-by-host-and-sni.md)
- [Static Nuxt edge delivery](../../adr/20260807-serve-static-nuxt-client-through-existing-edge.md)
- [Predefined OAuth client reconciliation](../../adr/20260811-reconcile-predefined-oauth-clients-during-deployment.md)
- [API-owned browser sessions](../../adr/20260812-use-api-owned-browser-session-cookies.md)
- [Runtime resolution for replaceable staging upstreams](../../adr/20260828-resolve-replaceable-staging-upstreams-at-runtime.md)
- [Root-scheduled Recovery erasure journal synchronization](../../adr/20260904-automate-recovery-erasure-journal-with-root-scheduled-one-shot.md)
- [Garmin through Intervals.icu](../../adr/20260907-connect-garmin-through-intervals-icu.md)
- [Intervals.icu activation from complete configuration](../../adr/20260910-activate-intervals-icu-from-complete-configuration.md)

## Open questions

- Shared-cluster backup/restore; target cloud, SLO, long-term secrets policy,
  and separately approved Intervals.icu registration, credential provisioning,
  migration application, deployment, and live smoke verification.

## Related material

- [Repository/runtime](repository-and-runtime.md)
- [Backend runtime](backend-runtime.md)
- [Data ownership](data-ownership.md)
- [Identity and external tool access](identity-and-external-tool-access.md)
- [Deployment runbook](../operations/temporary-vm-deployment.md)
- [Shared VM ingress](../operations/shared-vm-ingress.md)
- [Rollback](../operations/temporary-vm-rollback.md)
- [PostgreSQL provisioning](../operations/postgresql-provisioning.md)
