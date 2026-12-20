---
id: "architecture-api-weight-measurements"
kind: architecture
title: "WeightMeasurement API"
status: draft
tags:
  - "api"
  - "contract"
  - "weight"
---

# WeightMeasurement API

## Summary

Creates and reads immutable Person-scoped WeightMeasurements, current state,
and explicit correction history using shared runtime/OpenAPI schemas.

## Content

Garmin Personal API weigh-ins provide weight, skeletal muscle mass and bone
mass in grams. The adapter converts these to canonical kilograms with 0.001 kg
precision and preserves actual measurement time when known. Date-only measurements retain null time.
Timed Garmin records derive their local date and offset from the paired source
timestamps when available. They retain a matching IANA zone or an explicit
`±HH:mm` offset. Existing compatible measurement times remain stable across
profile timezone changes. Cutover admission uses its immutable timezone,
independently of the stored measurement time. See the
[Garmin measurement timezone ADR](../../adr/20261220-preserve-garmin-weigh-in-local-time.md).
Imported ownership is fenced to connection/consent and erasure; manual facts
retain their existing lifecycle. `GET /v1/connected-data/body-composition` and
readonly MCP `list_body_composition_observations` expose typed composition with
provenance, without creating a weight when only composition is present.
The Garmin adapter maps BMI and available body fat and water percentages.
Missing or zero composition masses and percentages remain unknown.
The adapter reads individual records from `weight/all` and uses the official
`weight/range?includeAll=true` route if the list is unavailable or invalid.
An empty successful list needs no fallback. Range averages and adjacent
measurements never become individual weigh-ins.
See the [Garmin scale import ADR](../../adr/20261215-import-garmin-scale-body-composition.md).


- `POST /v1/weight-measurements` — `201` new, `200` existing Person/source/
  `dedupeKey` fact.
- `POST /v1/weight-measurements/:id/corrections` — `201` replacement, `200`
  idempotent retry, `409` conflicting replacement.
- `GET /v1/weight-measurements/:id/history` — complete chain.
- `GET /v1/weight-measurements/:id` — immutable fact or `404`.
- `GET /v1/weight-measurements?limit=50&cursor=...` — current facts ordered
  `(localDate DESC, measuredAt DESC NULLS LAST, id DESC)` with an opaque
  versioned cursor.
- `GET /openapi.json` — generated OpenAPI.

Create accepts `measuredAt`, `timezone`, `weightKg`, `dedupeKey`, typed
`sourceReference`, and nullable `confidence`. Correction accepts a full
replacement plus `reason`. Verified application context supplies `personId`;
the server creates `localDate`, UUID, and timestamps. Unknown fields are
rejected; domain validation verifies IANA timezone.

Read contracts expose `temporalPrecision: instant|local_date` and nullable
`measuredAt`. Public HTTP and MCP create/correct commands still require an exact
instant; only the internal typed importer can create a date-only fact.

## Evidence

- Weight contracts, controller, and unit/integration tests.

## Decisions

- OpenAPI and runtime validation share one schema source.
- Cursor is opaque; public SourceReference hides private raw snapshots.

## Open questions

- Replace synthetic PersonContext with authenticated grant-aware adapter before
  real data.

## Related material

- [WeightMeasurement](../domain/weight-measurement.md)
- [Backend runtime](../architecture/backend-runtime.md)
- [Migrations](../data/backend-migrations.md)
