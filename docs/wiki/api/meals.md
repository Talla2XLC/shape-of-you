---
id: "architecture-api-meals"
kind: architecture
title: "Meal API"
status: draft
tags:
  - "api"
  - "meals"
  - "nutrition"
  - "snapshots"
---

# Meal API

## Summary

Creates/reads Person-owned Meal snapshots, full-replacement corrections, and
query-only daily nutrition totals. Coach can withdraw an erroneous current Meal
through MCP.

## Content

`GET /v1/connected-data/nutrition?localDate=YYYY-MM-DD` reads provider Nutrition
and hydration totals as a distinct source. Day Projection `nutrition.connectedDay`
and Daily Decision Context `connectedNutritionDay` retain their provenance.
They never create Meals or add provider totals to the Meal ledger. Missing logs
or goals never become measured zero; genuinely measured zero is retained.
See the [typed Garmin data ADR](../../adr/20261120-import-complete-useful-garmin-personal-data.md).


- `POST /v1/nutrition/meals` — idempotent create.
- `GET /v1/nutrition/meals` — current facts with cursor/localDate.
- `GET /v1/nutrition/meals/:id` — any immutable fact.
- `POST /v1/nutrition/meals/:id/corrections` — append-only replacement.
- `GET /v1/nutrition/meals/:id/history` — correction chain and withdrawal receipt, when present.
- `GET /v1/nutrition/daily-totals?localDate=YYYY-MM-DD` — projection.
- `GET /v1/nutrition/fiber-target` reads the Person's configured daily target.
- `PUT /v1/nutrition/fiber-target` sets or clears `fiberTargetG`. MCP exposes
  `get_fiber_target` and the separately scoped `set_fiber_target`.

Commands contain complete item snapshots. Optional accessible `foodVersionId`
never replaces the snapshot. Each item carries explicit amount evidence:
`unknown` when no amount or reasonable estimation basis is available,
`described` for the user's unnormalized
everyday wording, `quantified` for an explicit quantity/unit pair, or
`estimated` for a real text/photo estimate with method and confidence.
`unknown` and `described` never receive a fabricated `1 serving` sentinel.
Existing dedupe returns `200`, new fact `201`, and conflicting second correction
`409`. Current list uses
`(occurredAt DESC, id DESC)`. Totals include only current Meals.

The MCP connector exposes a smaller command than the complete internal snapshot.
The API-owned adapter fills omitted nullable fields, defaults interactive
provenance to `manual`, and validates the unchanged strict Meal domain command
before calling Nutrition. Honest unknown amounts and nutrients are accepted;
contradictory evidence and invalid numeric values still fail before dispatch.
Both `record_meal` and `correct_meal` use the
[shared MCP result contract](../architecture/identity-and-external-tool-access.md):
the returned Meal is checked against the strict result schema, and successful
results expose identical canonical data as structured content and JSON text.
An invalid or missing creation result leaves the outcome unknown; an uncertain
creation requires comparing the exact current Meal and report identity before
an exact retry with the original key. Similar food or totals alone do not verify
that report. TASK-0178's shared handling is delivered to staging; verification
in the original client conversation remains pending.
Natural current-meal reports authorize immediate registration of the stated
portion, including a concrete order, delivery, sitting down to eat or an
imminent meal. Coach does not wait for confirmation of consumption. Menu
discussion, hypothetical dishes and future meal plans remain unsaved. Before
creating a Meal, Coach reads the complete date-scoped `list_meals` result,
following pagination as needed, and reuses an existing matching entry from the
Person's shared journal, regardless of chat. Leftovers, additions and order
changes update that current Meal through `correct_meal`.

After create or correction, Coach calls `get_daily_projection` for the meal's
local date and applicable timezone, then presents daily recorded calories,
protein, fat, carbohydrates and fiber with available targets and coverage.
The saved Meal verifies the write independently of the totals read. An
unavailable projection leaves the confirmed save intact; Coach never repeats
a successful write to recover daily totals. Advice or a question is added when
useful or requested. Ordinary replies keep internal transport and completeness
vocabulary out of the conversation. These instructions are delivered by MCP
initialize, Meal tool discovery and result guidance. See the
[current Meal registration ADR](../../adr/20261217-register-immediate-meals-through-coach.md).

The connector-facing schemas remain backward compatible under the existing
tool names. Evidence fields stay advertised for current clients but are
optional at the transport boundary, so a conversation holding an older schema
can still send a complete Meal with label, quantity/unit, and nutrients. The
adapter infers omitted evidence fields before domain validation runs. Frozen
compatibility tests reject new required fields, removal of
previously published fields, and narrowing of published enums; a genuinely
incompatible contract requires a new versioned tool name.

Published MCP input schemas describe fractional precision in text instead of
using fractional `multipleOf`, so client validators accept ordinary decimals
such as confidence `0.7` and protein `5.1`. The API still validates the original
schemas with `multipleOfPrecision: 6` and enforces domain evidence rules.
Integer divisors, bounds and required fields remain advertised; REST and MCP
output schemas are unchanged.

For a sufficiently legible meal photo or useful text description, the MCP
contract directs the client to make and save a best-effort estimate immediately:
each identifiable item carries estimated quantity/unit, `text|photo` method,
bounded confidence, and calories/protein/fat/carbohydrates for that estimated
portion. Missing measured grams alone does not make the amount unknown. When
there is no reasonable basis for estimation, the Coach preserves honest unknown
or described evidence and null nutrients; a clarification is useful only when
its answer materially changes the result.
User-facing replies describe stored estimates as approximate, and a later
clarification uses the existing append-only full-snapshot correction.

Natural Meal corrections use a current-read transaction protocol. Before
assembling the full replacement, the Coach reads the exact local date, selects
the current matching Meal, preserves its canonical fields and items, and
overlays only the user's clarification. A successful `correct_meal` response
declares the existing Meal output schema and validates the service result
before reporting success. It contains the canonical Meal serialized from the
committed transaction in both `structuredContent` and an additional JSON
TextContent block alongside guidance. Both representations match, allowing
clients without structured-content support to read the saved fact. An empty or
invalid service result returns unknown rather than fabricated success. A valid
canonical response is sufficient write verification; the subsequent daily
projection supplies the updated day totals and must not replay the correction.
Invalid replacements return a machine-readable re-read/rebuild/retry state;
stale or missing targets require the same rebase onto the current Meal; other
execution failures return `state: unknown` with
`recovery: read_current_meal_verify_before_retry`. A write may have committed
before its acknowledgement failed. Read the exact local date and compare the
complete intended replacement against the current matching Meal first. Matching
content verifies persistence without another correction. An unchanged original
target permits an exact retry with the same target id and idempotency key;
unrelated concurrent changes must be preserved. Failed verification reads leave
the outcome unknown and do not authorize blind retries. Typed success or matching
current read-back verifies persistence; until then the clarification remains
pending intent. These recovery details remain model-facing and are not exposed
in ordinary replies.

MCP `delete_meal` uses `meal:write` and accepts the exact current Meal ID,
reason and stable deletion key after explicit Person consent. The
Person-locked command returns a canonical withdrawal receipt. The same key,
ID and reason replay the receipt, while a changed command or stale target
conflicts. Current lists, coverage, daily totals, weekly energy balance and
Person timeline exclude withdrawn Meals. Evidence revisions include the
withdrawal. The MCP output schema admits typed failures, so an unknown result
can be recovered by an exact retry. Old create and correction keys cannot
restore the withdrawn lineage. See the [Meal withdrawal ADR](../../adr/20261217-withdraw-incorrect-meals-through-coach.md).

Food weights retain the reported raw or cooked basis. Coach states a necessary
assumption or clarifies a material ambiguity instead of silently choosing one.
TASK-0177 verifies the recovery contract using synthetic PostgreSQL scenarios;
release `3cd1930` delivered this contract to staging on 2026-11-13 through
publication 43417236571 and Promote 43418547067 attempt 3. Public discovery
confirms the output schema and accepted operational policy. This does not
establish the cause of an individual lost acknowledgement or verify a refreshed
client conversation; no personal writes were used for delivery verification.

Controlled historical import may return item nutrient components and exact
totals as `null`, with `nutritionCompleteness = partial`. Null means unknown and
is never converted to zero. Daily totals also return `incompleteMealCount`; an
exact component total is null when any current item lacks that component.
REST create/correction inputs may preserve unknown nutrients as `null`; they
never convert missing evidence to zero. Coach MCP creates and corrections
preserve the same honest null semantics. Progress metrics omit an incomplete
date instead
of publishing a known-subset sum as the full value. Later amount or nutrition
detail creates an append-only full-snapshot correction.

Item nutrients can include `fiberG`, `alcoholG`, `carbsBasis`, and
`caloriesSource`. Optional fields remain compatible with older commands.
Corrections retain omitted evidence on an unchanged matched item at most once.
Meal and daily responses expose `nutrientCoverage` for each numeric nutrient.
`alcoholCaloriesKcal` reflects the known ethanol quantities and can be a
known subset when coverage is incomplete. The legacy `nutritionCompleteness`
and `incompleteMealCount` continue to refer to calories and the three macros.
A mixed carbohydrate basis remains unknown even when a legacy sum is numeric.

## Evidence

- Nutrition contracts/controller/integration tests.
- TASK-0086 accepted MCP photo-estimation and read-back fixture.
- TASK-0114 accepted current-read correction assembly, typed recovery states,
  canonical command verification, and replay prevention tests.
- TASK-0177 accepted unknown-outcome recovery, post-commit acknowledgement loss,
  exact replay, failed read, concurrent correction, ownership, output-schema
  validation and canonical JSON compatibility tests.
- TASK-0164 Stage A accepted decimal publication and isolated PostgreSQL
  persistence, idempotent replay, and menu nutrient tests.

## Decisions

- [Nutrient evidence and energy balance](../../adr/20261129-model-nutrient-evidence-and-energy-balance.md).

- [Incomplete fact capture and contextual Coach replies](../../adr/20261002-capture-incomplete-facts-and-use-contextual-coach-replies.md).

- Responses/totals reproduce stored item snapshots; catalog revisions do not
  change Meal; totals are not a mutable table.
- Amount and nutrient evidence remain machine-readable without turning
  completeness into a user workflow or blocking direct fact capture.
- [Unquantified Meal amount and natural Coach language](../../adr/20260830-model-unquantified-meal-amount-evidence-and-natural-coach-language.md).
- [Backward-compatible MCP tool schemas](../../adr/20260902-evolve-mcp-tool-schemas-backward-compatibly.md).
- [Decimal-compatible MCP input publication](../../adr/20261007-diagnose-and-recover-meal-capture-failures.md).
- [Transactional Meal correction recovery](../../adr/20260915-make-meal-correction-recovery-transactional.md).

## Open questions

- Longer-term aggregation policy for partial Meals.

## Related material

- [Meal](../domain/meal.md)
- [Catalog API](nutrition-catalog.md)
