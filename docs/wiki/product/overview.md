---
id: "product-overview"
kind: product
title: "Product overview"
status: draft
tags: []
---

# Product overview

## Summary

The product combines physical-development evidence into safe, explainable
recommendations while keeping the user in control of facts and meaningful
actions.

## Content

Nutrition, training, body, recovery, and wearable evidence is fragmented. A
spreadsheet can store and calculate data but is not a durable platform for
traceable reasoning, safe automation, shared web/mobile access, and controlled
AI assistance.

The confirmed target user is the operator. Broader audience assumptions are
intentionally deferred.

The system should answer: what happened, what the evidence may mean, what
action is safe today, why it is recommended, and what still needs confirmation.

The API now owns the first deterministic daily assessment. For the same current
facts, Person-local day, and policy version, every approved client receives the
same safe status and one explainable next action. Missing sleep, HRV, resting
heart rate, Body Battery, Training, active program, Weight, or Nutrition evidence
is shown explicitly instead of being replaced by a guessed conclusion. ChatGPT
remains the conversation and presentation layer: it explains the result but
does not invent the underlying decision.

The user can report whether that exact recommended action was accepted,
completed, skipped, too heavy, or unsuitable. A short comment may add context,
but cannot replace the typed outcome. This history is retained as evidence for
future analysis without changing the current assessment, creating a workout or
other completed fact, or automatically training or recalibrating the policy.

Web supports English and Russian. The Nuxt client uses paired interface
messages in `apps/web/app/lib/ui-text.ts`. The locale helpers format counts
and dates. The adapter dictionary translates known server messages and
preserves unknown wording. Training comparisons use the API's two day counts.
Initial passkey enrollment suggests the
primary browser language, with English as the fallback. Existing accounts
start in English. Settings opens the account profile directly. Choosing a language
saves it immediately. An open journal picks up the new language without another
sign-in. Light, dark and device appearance are local to the browser origin.
Journal time zone is a shared Person preference used by the journal and Coach.
A device change preserves it. Settings provides an explicit time zone selector.

Security lists passkeys and browser sessions separately. Owners can end this
session, a selected session or all browser sessions. Remote actions require
fresh passkey verification. The journal checks access on each request and
rechecks open views. A failed access check hides data and offers a retry.
A refresh hint does not automatically submit or overwrite a form.

A spare passkey allows normal sign-in. Without any passkeys, recovery requires
a verified email code plus an authenticator code or a single-use backup code.
Successful replacement retires previous passkeys, sessions, app grants and
second factors while preserving the journal and language. Identity sends codes
and security notices in the account language. Without a configured sender
the interface marks email recovery unavailable. Users who previously set up
only an authenticator should sign in with a passkey and verify their email
before relying on recovery.

The authenticated Web entry point is Today (`/progress`). It shows factual trends for
the trailing week, month, or year, preserves missing data as gaps, and links
only dates with current facts from the overview to the exact dated record.
Journal (`/journal`) loads one month at a time. Trends (`/trends`) groups
the graph, its entries, observations and coverage. Coach (`/coach`) opens
the existing API-resolved conversation in a separate tab.

Progress also explains accumulated profile evidence separately for sleep, HRV,
resting heart rate, Body Battery, Training, Weight, and Nutrition. It keeps
historical depth, freshness, and recent regularity separate and explains where
evidence is sparse, partial, or good enough to support recommendation context.
This view is independent of data provider and never presents a combined health
percentage or a medical-quality claim. Import lifecycle controls remain on
Connections.

Safety position:

- analyze trends rather than isolated measurements;
- preserve the existing training program unless a new program is explicitly
  requested;
- never recommend fasting, double sessions, or excessive cardio as punishment
  after overeating or alcohol;
- high load risk may block progression but cannot create a new program.

## Evidence

- Operator baseline supplied on 2026-07-28.
- The frozen `Fitness Tracker` workbook is historical migration evidence;
  staging PostgreSQL became operational authority after TASK-0067.

## Decisions

- Product-first and domain-first discovery precede service design.
- A focused progress overview precedes any customizable dashboard surface.
- Profile data readiness is explainable per direction rather than combined into
  one score.
- Daily decisions are deterministic API-owned policy snapshots; the LLM is not
  the decision engine.

## Open questions

- Additional personas, additional languages and regions, and the formal boundary
  between medicine, coaching, and wellness.

## Related material

- [Account language](../../adr/20261228-store-web-language-in-identity.md)
- [Vision](../vision/overview.md)
- [Scope](scope.md)
- [Domain overview](../domain/overview.md)
- [Architecture drivers](../architecture/drivers.md)
- [Coaching and decision support](../domain/coaching-and-decision-support.md)
