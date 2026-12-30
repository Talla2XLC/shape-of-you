import { parseIntegrationCutoverRestorePolicy, immutableCutoverPolicyHash, type IntegrationCutoverRestorePolicy } from "../recovery/integration-cutover-restore-policy.js";
import { integrationRecoveryRecordAllowed, quarantineCutoverForErasure } from "./integration-cutover-policy.js";
import { createHash } from "node:crypto";

import {
  and,
  asc,
  desc,
  eq,
  exists,
  gte,
  inArray,
  isNull,
  lte,
  notExists,
  or,
  sql
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import type {
  CorrectRecoveryObservation,
  CreateRecoveryAssessment,
  CreateRecoveryConnection,
  CreateRecoveryObservation,
  GrantRecoveryConsent,
  ListRecoveryObservationsQuery,
  QualitativeSubjectiveObservationDetail,
  RecoveryAssessment,
  RecoveryAssessmentList,
  RecoveryConnection,
  RecoveryConnectionList,
  RecoveryConsent,
  RecoveryDeviceModelVersion,
  RecoveryErasureReason,
  RecoveryErasureRequest,
  RecoveryObservation,
  RecoveryObservationDetail,
  RecoveryObservationHistory,
  RecoveryObservationList,
  RevokeRecoveryConsent
} from "@shape-of-you/contracts";

const isQualitativeSubjective = (
  detail: RecoveryObservationDetail
): detail is QualitativeSubjectiveObservationDetail =>
  detail.type === "subjective" && "signal" in detail;

import type { DatabaseContext } from "../database/context.js";
import {
  readRecoveryBaselineDays,
  type RecoveryBaselineDay
} from "../recovery/personal-baseline-history.js";
import type { DataCoverageEvidence, RecoveryDataCoverageEvidence } from "../domain/data-coverage.js";
import {
  persons,
  performedExercises,
  performedSets,
  recoveryAssessmentObservationEvidence,
  recoveryAssessmentPolicies,
  recoveryAssessmentPolicyVersions,
  recoveryAssessments,
  recoveryAssessmentTrainingEvidence,
  recoveryConnections,
  recoveryConsentKinds,
  recoveryConsents,
  recoveryDeviceCapabilities,
  recoveryDeviceModels,
  recoveryDeviceModelVersions,
  recoveryDevices,
  recoveryErasureRequests,
  integrationConnections,
  integrationCutovers,
  recoveryMetricDetails,
  recoveryObservations,
  recoveryProviders,
  recoverySleepDetails,
  recoverySubjectiveDetails,
  sourceReferences,
  workoutSessions,
  type RecoveryAssessmentRow,
  type RecoveryErasureRequestRow,
  type RecoveryObservationRow,
  type SourceReferenceRow
} from "../database/schema.js";
import {
  evaluateRecovery,
  validateRecoveryObservation,
  type RecoveryObservationEvidence,
  type RecoveryPolicyParameters
} from "../domain/recovery.js";
import { ConflictError, DomainValidationError, NotFoundError } from "../domain/errors.js";
import { toSourceReference } from "../domain/source-reference.js";
import { deriveLocalDate } from "../domain/weight-measurement.js";
import {
  discardUnusedSourceReference,
  ensureSourceReference,
  isPersonContextEvidence,
  lockPersonEvidenceMutation,
  type DatabaseTransaction
} from "./source-reference-repository.js";

/** Internal source-neutral definition used to seed shared device knowledge. */
export interface RegisterRecoveryDeviceModel {
  readonly providerKey: string;
  readonly providerName: string;
  readonly modelKey: string;
  readonly version: number;
  readonly name: string;
  readonly capabilities: readonly ("sleep" | "metric" | "subjective")[];
}

/** Typed parameters for one shared immutable synthetic policy revision. */
export interface RegisterRecoveryPolicyVersion extends RecoveryPolicyParameters {
  readonly policyKey: string;
  readonly policyName: string;
  readonly version: number;
  readonly effectiveFrom: string;
  readonly effectiveUntil: string | null;
}

export interface CreatedRecoveryObservation {
  readonly created: boolean;
  readonly observation: RecoveryObservation;
}

export interface CreatedRecoveryAssessment {
  readonly created: boolean;
  readonly assessment: RecoveryAssessment;
}

/** Leased durable erasure work owned by one API worker attempt. */
export interface RecoveryErasureJob extends RecoveryErasureRequest {
  readonly leaseOwner: string;
  readonly personId: string;
}

/** Minimal independently stored marker replayed after a database restore. */
export interface RecoveryErasureMarker {
  readonly id: string;
  readonly personId: string;
  readonly connectionId: string;
  readonly reason: RecoveryErasureReason;
  readonly requestedAt: string;
}

/** Persistence boundary for Recovery definitions, facts, consent and decisions. */
export interface RecoveryStore {
  registerDeviceModel(input: RegisterRecoveryDeviceModel): Promise<RecoveryDeviceModelVersion>;
  createConnection(personId: string, input: CreateRecoveryConnection): Promise<RecoveryConnection>;
  listConnections(personId: string): Promise<RecoveryConnectionList>;
  grantConsent(personId: string, connectionId: string, input: GrantRecoveryConsent): Promise<RecoveryConsent>;
  revokeConsent(personId: string, consentId: string, input: RevokeRecoveryConsent): Promise<RecoveryConsent>;
  createObservation(personId: string, input: CreateRecoveryObservation): Promise<CreatedRecoveryObservation>;
  correctObservation(personId: string, id: string, input: CorrectRecoveryObservation): Promise<CreatedRecoveryObservation>;
  /** Appends an immutable terminal correction that removes a provider field from current projections. */
  withdrawObservation(
    personId: string,
    id: string,
    dedupeKey: string,
    reason: string,
    ownership?: { readonly connectionId: string; readonly consentId: string }
  ): Promise<CreatedRecoveryObservation>;
  findObservation(personId: string, id: string): Promise<RecoveryObservation | null>;
  listObservations(personId: string, query: ListRecoveryObservationsQuery): Promise<RecoveryObservationList>;
  /** Reads every current observation for one exact Person-local calendar date. */
  listObservationsForLocalDate(personId: string, localDate: string): Promise<readonly RecoveryObservation[]>;
  listObservationsForLocalDateRange(personId: string, from: string, to: string): Promise<readonly RecoveryObservation[]>;
  /** Reads bounded owner-consolidated days for personal assessment. */
  listPersonalBaselineDays(personId: string, from: string, to: string): Promise<readonly RecoveryBaselineDay[]>;
  /** Reads provider-neutral current Recovery bounds and recent evidence without hydration. */
  getDataCoverage(personId: string, from: string, to: string, asOf: string): Promise<RecoveryDataCoverageEvidence>;
  observationHistory(personId: string, id: string): Promise<RecoveryObservationHistory | null>;
  registerPolicyVersion(input: RegisterRecoveryPolicyVersion): Promise<string>;
  createAssessment(personId: string, input: CreateRecoveryAssessment): Promise<CreatedRecoveryAssessment>;
  findAssessment(personId: string, id: string): Promise<RecoveryAssessment | null>;
  listAssessments(personId: string, limit: number): Promise<RecoveryAssessmentList>;
  /** Reads every assessment for one exact Person-local calendar date. */
  listAssessmentsForLocalDate(personId: string, localDate: string): Promise<readonly RecoveryAssessment[]>;
  listAssessmentsForLocalDateRange(personId: string, from: string, to: string): Promise<readonly RecoveryAssessment[]>;
  requestErasure(
    personId: string,
    connectionId: string,
    idempotencyKey: string,
    reason: RecoveryErasureReason,
    authorityId: string | null
  ): Promise<RecoveryErasureRequest>;
  findErasureRequest(personId: string, id: string): Promise<RecoveryErasureRequest | null>;
  enqueueExpiredRetention(limit: number): Promise<number>;
  claimErasure(workerId: string, leaseMs: number): Promise<RecoveryErasureJob | null>;
  completeErasure(job: RecoveryErasureJob): Promise<void>;
  failErasure(job: RecoveryErasureJob, failureCode: string, retryDelayMs: number): Promise<void>;
  replayErasureMarker(marker: RecoveryErasureMarker): Promise<void>;
}

async function lockPerson(transaction: DatabaseTransaction, personId: string): Promise<void> {
  await lockPersonEvidenceMutation(transaction, personId);
}

/** PostgreSQL implementation of the Recovery persistence boundary. */
export class RecoveryRepository implements RecoveryStore {
  public constructor(private readonly database: DatabaseContext) {}

  public listPersonalBaselineDays(
    personId: string,
    from: string,
    to: string
  ): Promise<readonly RecoveryBaselineDay[]> {
    return readRecoveryBaselineDays(this.database.pool, personId, from, to);
  }

  public registerDeviceModel(input: RegisterRecoveryDeviceModel): Promise<RecoveryDeviceModelVersion> {
    return this.database.db.transaction(async (transaction) => {
      const insertedProvider = await transaction
        .insert(recoveryProviders)
        .values({ key: input.providerKey, name: input.providerName })
        .onConflictDoNothing()
        .returning();
      const provider = insertedProvider[0] ?? await transaction.query.recoveryProviders.findFirst({
        where: eq(recoveryProviders.key, input.providerKey)
      });
      if (!provider) throw new Error("Recovery provider conflict did not resolve");

      const insertedModel = await transaction
        .insert(recoveryDeviceModels)
        .values({ providerId: provider.id, key: input.modelKey })
        .onConflictDoNothing()
        .returning();
      const model = insertedModel[0] ?? await transaction.query.recoveryDeviceModels.findFirst({
        where: and(eq(recoveryDeviceModels.providerId, provider.id), eq(recoveryDeviceModels.key, input.modelKey))
      });
      if (!model) throw new Error("Recovery device model conflict did not resolve");

      const insertedVersion = await transaction
        .insert(recoveryDeviceModelVersions)
        .values({ modelId: model.id, version: input.version, name: input.name })
        .onConflictDoNothing()
        .returning();
      const version = insertedVersion[0] ?? await transaction.query.recoveryDeviceModelVersions.findFirst({
        where: and(eq(recoveryDeviceModelVersions.modelId, model.id), eq(recoveryDeviceModelVersions.version, input.version))
      });
      if (!version) throw new Error("Recovery device version conflict did not resolve");
      if (insertedVersion[0]) {
        await transaction.insert(recoveryDeviceCapabilities).values(
          input.capabilities.map((kind) => ({ modelVersionId: version.id, kind }))
        );
      }
      return this.hydrateModelVersion(transaction, version.id);
    });
  }

  private async hydrateModelVersion(transaction: DatabaseTransaction, id: string): Promise<RecoveryDeviceModelVersion> {
    const rows = await transaction
      .select({ version: recoveryDeviceModelVersions, model: recoveryDeviceModels, provider: recoveryProviders })
      .from(recoveryDeviceModelVersions)
      .innerJoin(recoveryDeviceModels, eq(recoveryDeviceModelVersions.modelId, recoveryDeviceModels.id))
      .innerJoin(recoveryProviders, eq(recoveryDeviceModels.providerId, recoveryProviders.id))
      .where(eq(recoveryDeviceModelVersions.id, id))
      .limit(1);
    if (!rows[0]) throw new NotFoundError("Recovery device model version was not found");
    const capabilities = await transaction
      .select({ kind: recoveryDeviceCapabilities.kind })
      .from(recoveryDeviceCapabilities)
      .where(eq(recoveryDeviceCapabilities.modelVersionId, id))
      .orderBy(asc(recoveryDeviceCapabilities.kind));
    return {
      id: rows[0].version.id,
      modelId: rows[0].model.id,
      providerKey: rows[0].provider.key,
      providerName: rows[0].provider.name,
      version: rows[0].version.version,
      name: rows[0].version.name,
      capabilities: capabilities.map((row) => row.kind),
      createdAt: rows[0].version.createdAt.toISOString()
    };
  }

  public createConnection(personId: string, input: CreateRecoveryConnection): Promise<RecoveryConnection> {
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, personId);
      const modelRows = await transaction
        .select({ version: recoveryDeviceModelVersions, model: recoveryDeviceModels })
        .from(recoveryDeviceModelVersions)
        .innerJoin(recoveryDeviceModels, eq(recoveryDeviceModelVersions.modelId, recoveryDeviceModels.id))
        .where(eq(recoveryDeviceModelVersions.id, input.deviceModelVersionId))
        .limit(1);
      if (!modelRows[0]) throw new NotFoundError("Recovery device model version was not found");
      const inserted = await transaction
        .insert(recoveryConnections)
        .values({ personId, providerId: modelRows[0].model.providerId, dedupeKey: input.dedupeKey })
        .onConflictDoNothing()
        .returning();
      const connection = inserted[0] ?? await transaction.query.recoveryConnections.findFirst({
        where: and(eq(recoveryConnections.personId, personId), eq(recoveryConnections.dedupeKey, input.dedupeKey))
      });
      if (!connection) throw new Error("Recovery connection conflict did not resolve");
      if (inserted[0]) {
        await transaction.insert(recoveryDevices).values({
          personId,
          connectionId: connection.id,
          modelVersionId: input.deviceModelVersionId,
          label: input.label
        });
      }
      return this.hydrateConnection(transaction, personId, connection.id);
    });
  }

  private async hydrateConnection(transaction: DatabaseTransaction, personId: string, id: string): Promise<RecoveryConnection> {
    const rows = await transaction
      .select({ connection: recoveryConnections, device: recoveryDevices })
      .from(recoveryConnections)
      .innerJoin(recoveryDevices, eq(recoveryConnections.id, recoveryDevices.connectionId))
      .where(and(eq(recoveryConnections.id, id), eq(recoveryConnections.personId, personId)))
      .limit(1);
    if (!rows[0]) throw new NotFoundError("Recovery connection was not found");
    return {
      id: rows[0].connection.id,
      personId,
      status: rows[0].connection.status,
      device: {
        id: rows[0].device.id,
        label: rows[0].device.label,
        modelVersion: await this.hydrateModelVersion(transaction, rows[0].device.modelVersionId)
      },
      dedupeKey: rows[0].connection.dedupeKey,
      connectedAt: rows[0].connection.connectedAt.toISOString(),
      disconnectedAt: rows[0].connection.disconnectedAt?.toISOString() ?? null,
      erasureRequestedAt: rows[0].connection.erasureRequestedAt?.toISOString() ?? null
    };
  }

  public listConnections(personId: string): Promise<RecoveryConnectionList> {
    return this.database.db.transaction(async (transaction) => {
      const rows = await transaction
        .select({ id: recoveryConnections.id })
        .from(recoveryConnections)
        .where(eq(recoveryConnections.personId, personId))
        .orderBy(desc(recoveryConnections.connectedAt), desc(recoveryConnections.id));
      return {
        items: await Promise.all(
          rows.map((row) => this.hydrateConnection(transaction, personId, row.id))
        )
      };
    });
  }

  public grantConsent(personId: string, connectionId: string, input: GrantRecoveryConsent): Promise<RecoveryConsent> {
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, personId);
      const connection = await transaction.query.recoveryConnections.findFirst({
        where: and(eq(recoveryConnections.id, connectionId), eq(recoveryConnections.personId, personId), eq(recoveryConnections.status, "active"))
      });
      if (!connection) throw new NotFoundError("Active Recovery connection was not found");
      const consentRows = await transaction.insert(recoveryConsents).values({
        personId,
        connectionId,
        purpose: input.purpose,
        retentionMode: input.retentionMode,
        retainUntil: input.retainUntil ? new Date(input.retainUntil) : null
      }).returning();
      const consent = consentRows[0];
      if (!consent) throw new Error("Recovery consent insert failed");
      await transaction.insert(recoveryConsentKinds).values(
        input.allowedKinds.map((kind) => ({ consentId: consent.id, kind }))
      );
      return this.hydrateConsent(transaction, personId, consent.id);
    });
  }

  public revokeConsent(personId: string, consentId: string, input: RevokeRecoveryConsent): Promise<RecoveryConsent> {
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, personId);
      const updated = await transaction.update(recoveryConsents).set({
        status: "revoked",
        revokedAt: new Date(),
        revocationReason: input.reason
      }).where(and(eq(recoveryConsents.id, consentId), eq(recoveryConsents.personId, personId), eq(recoveryConsents.status, "active"))).returning();
      if (!updated[0]) {
        const existing = await transaction.query.recoveryConsents.findFirst({
          where: and(eq(recoveryConsents.id, consentId), eq(recoveryConsents.personId, personId))
        });
        if (!existing) throw new NotFoundError("Recovery consent was not found");
      }
      return this.hydrateConsent(transaction, personId, consentId);
    });
  }

  private async hydrateConsent(transaction: DatabaseTransaction, personId: string, id: string): Promise<RecoveryConsent> {
    const consent = await transaction.query.recoveryConsents.findFirst({
      where: and(eq(recoveryConsents.id, id), eq(recoveryConsents.personId, personId))
    });
    if (!consent) throw new NotFoundError("Recovery consent was not found");
    const kinds = await transaction.select({ kind: recoveryConsentKinds.kind }).from(recoveryConsentKinds)
      .where(eq(recoveryConsentKinds.consentId, id)).orderBy(asc(recoveryConsentKinds.kind));
    return {
      id: consent.id,
      personId,
      connectionId: consent.connectionId,
      purpose: consent.purpose,
      allowedKinds: kinds.map((row) => row.kind),
      retentionMode: consent.retentionMode,
      retainUntil: consent.retainUntil?.toISOString() ?? null,
      status: consent.status,
      grantedAt: consent.grantedAt.toISOString(),
      revokedAt: consent.revokedAt?.toISOString() ?? null
    };
  }

  private async assertConnectedConsent(transaction: DatabaseTransaction, personId: string, input: CreateRecoveryObservation): Promise<void> {
    if (input.sourceReference.channel !== "device" && input.sourceReference.channel !== "account") return;
    const base = transaction
      .select({ consent: recoveryConsents })
      .from(recoveryConsents)
      .innerJoin(recoveryConnections, and(
        eq(recoveryConsents.connectionId, recoveryConnections.id),
        eq(recoveryConsents.personId, recoveryConnections.personId)
      ))
      .innerJoin(recoveryConsentKinds, eq(recoveryConsents.id, recoveryConsentKinds.consentId))
      .$dynamic();
    const rows = await (input.sourceReference.channel === "device"
      ? base.innerJoin(recoveryDevices, eq(recoveryConnections.id, recoveryDevices.connectionId))
        .innerJoin(recoveryDeviceCapabilities, eq(recoveryDevices.modelVersionId, recoveryDeviceCapabilities.modelVersionId))
      : base).where(and(
        eq(recoveryConsents.id, input.consentId!),
        eq(recoveryConsents.connectionId, input.connectionId!),
        eq(recoveryConsents.personId, personId),
        eq(recoveryConsents.status, "active"),
        eq(recoveryConnections.status, "active"),
        eq(recoveryConsentKinds.kind, input.kind),
        ...(input.sourceReference.channel === "device" ? [eq(recoveryDeviceCapabilities.kind, input.kind)] : []),
        or(isNull(recoveryConsents.retainUntil), gte(recoveryConsents.retainUntil, new Date(input.observedUntil!)))
      )).limit(1);
    if (!rows[0]) {
      throw new ConflictError("Connected observation is not permitted by active consent and retention");
    }
    if (input.sourceReference.channel === "account") {
      const integration = await transaction.query.integrationConnections.findFirst({ where: and(eq(integrationConnections.personId, personId), eq(integrationConnections.recoveryConnectionId, input.connectionId!)) });
      if (integration && (!rows[0].consent.integrationImportScopes.includes("recovery") || integration.consentId !== input.consentId || !integration.importEnabled)) throw new ConflictError("Recovery import scope or generation is not permitted");
    }
    if (input.sourceReference.channel === "account" && !await integrationRecoveryRecordAllowed(transaction, personId, input.connectionId!, input.consentId!, {
      localDate: input.localDate ?? null, observedAt: input.temporalPrecision === "instant" ? input.observedUntil ?? input.observedFrom ?? null : null, externalRecordId: input.sourceReference.externalRecordId ?? null, externalSystem: input.sourceReference.externalSystem ?? null
    })) throw new ConflictError("Observation falls outside provider cutover authority");
  }

  public createObservation(personId: string, input: CreateRecoveryObservation): Promise<CreatedRecoveryObservation> {
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, personId);
      return this.insertObservation(transaction, personId, input);
    });
  }

  private async insertObservation(
    transaction: DatabaseTransaction,
    personId: string,
    input: CreateRecoveryObservation | CorrectRecoveryObservation,
    correction?: { readonly supersedesId: string; readonly reason: string }
  ): Promise<CreatedRecoveryObservation> {
    const time = validateRecoveryObservation(input);
    await this.assertConnectedConsent(transaction, personId, input);
    const source = await ensureSourceReference(transaction, personId, input.sourceReference);
    const inserted = await transaction.insert(recoveryObservations).values({
      personId,
      kind: input.kind,
      observedFrom: time.from,
      observedUntil: time.until,
      temporalPrecision: time.temporalPrecision,
      localDate: time.localDate,
      timezone: input.timezone,
      quality: input.quality,
      source: input.sourceReference.channel,
      sourceReferenceId: source.row.id,
      connectionId: input.connectionId,
      consentId: input.consentId,
      dedupeKey: input.dedupeKey,
      supersedesId: correction?.supersedesId ?? null,
      correctionReason: correction?.reason ?? null
    }).onConflictDoNothing().returning();
    if (!inserted[0]) {
      await discardUnusedSourceReference(transaction, source);
      const existing = await transaction.query.recoveryObservations.findFirst({
        where: and(
          eq(recoveryObservations.personId, personId),
          eq(recoveryObservations.source, input.sourceReference.channel),
          eq(recoveryObservations.dedupeKey, input.dedupeKey)
        )
      });
      if (!existing) throw new ConflictError("Recovery observation conflict did not resolve");
      if (correction && existing.supersedesId !== correction.supersedesId) {
        throw new ConflictError("Recovery observation correction conflicts with current state");
      }
      return { created: false, observation: await this.hydrateObservation(transaction, existing) };
    }
    await this.insertObservationDetail(transaction, inserted[0].id, input.detail);
    return { created: true, observation: await this.hydrateObservation(transaction, inserted[0], source.row) };
  }

  private async insertObservationDetail(transaction: DatabaseTransaction, observationId: string, detail: RecoveryObservationDetail): Promise<void> {
    if (detail.type === "sleep") {
      await transaction.insert(recoverySleepDetails).values({
        observationId,
        totalSleepMinutes: detail.totalSleepMinutes,
        deepSleepMinutes: detail.deepSleepMinutes ?? null,
        remSleepMinutes: detail.remSleepMinutes ?? null,
        lightSleepMinutes: detail.lightSleepMinutes ?? null,
        awakeSleepMinutes: detail.awakeSleepMinutes ?? null,
        sleepNeedMinutes: detail.sleepNeedMinutes ?? null,
        sleepNeedBaselineMinutes: detail.sleepNeedBaselineMinutes ?? null,
        nextSleepNeedMinutes: detail.nextSleepNeedMinutes ?? null,
        nextSleepNeedBaselineMinutes: detail.nextSleepNeedBaselineMinutes ?? null,
        breathingDisruptionSeverity: detail.breathingDisruptionSeverity ?? null,
        sleepKind: detail.sleepKind ?? null,

        sleepQuality: detail.sleepQuality
      });
    } else if (detail.type === "metric") {
      await transaction.insert(recoveryMetricDetails).values({ observationId, metric: detail.metric, value: detail.value.toFixed(3), unit: detail.unit });
    } else {
      await transaction.insert(recoverySubjectiveDetails).values(isQualitativeSubjective(detail)
        ? { observationId, signal: detail.signal }
        : {
            observationId,
            energy: detail.energy,
            fatigue: detail.fatigue,
            muscleSoreness: detail.muscleSoreness,
            stress: detail.stress,
            sleepQuality: detail.sleepQuality,
            acuteIllness: detail.acuteIllness,
            injuryConcern: detail.injuryConcern
          });
    }
  }

  public correctObservation(personId: string, id: string, input: CorrectRecoveryObservation): Promise<CreatedRecoveryObservation> {
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, personId);
      const originals = await transaction.select().from(recoveryObservations).where(and(
        eq(recoveryObservations.id, id),
        eq(recoveryObservations.personId, personId),
        this.visibleObservation(transaction)
      )).limit(1);
      const original = originals[0];
      if (!original) throw new NotFoundError("Recovery observation was not found");
      const successor = await transaction.query.recoveryObservations.findFirst({
        where: eq(recoveryObservations.supersedesId, id)
      });
      if (successor) {
        if (successor.source === input.sourceReference.channel && successor.dedupeKey === input.dedupeKey) {
          return { created: false, observation: await this.hydrateObservation(transaction, successor) };
        }
        throw new ConflictError("Recovery observation was already superseded");
      }
      return this.insertObservation(transaction, personId, input, { supersedesId: id, reason: input.reason });
    });
  }

  public withdrawObservation(
    personId: string,
    id: string,
    dedupeKey: string,
    reason: string,
    ownership?: { readonly connectionId: string; readonly consentId: string }
  ): Promise<CreatedRecoveryObservation> {
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, personId);
      const originals = await transaction.select().from(recoveryObservations).where(and(
        eq(recoveryObservations.id, id), eq(recoveryObservations.personId, personId), this.visibleObservation(transaction)
      )).limit(1);
      const original = originals[0];
      if (!original) throw new NotFoundError("Recovery observation was not found");
      const successor = await transaction.query.recoveryObservations.findFirst({ where: eq(recoveryObservations.supersedesId, id) });
      if (successor) return { created: false, observation: await this.hydrateObservation(transaction, successor) };
      const hydrated = await this.hydrateObservation(transaction, original);
      const result = await this.insertObservation(transaction, personId, {
        kind: hydrated.kind,
        observedFrom: hydrated.observedFrom,
        observedUntil: hydrated.observedUntil,
        temporalPrecision: hydrated.temporalPrecision,
        localDate: hydrated.localDate,
        timezone: hydrated.timezone,
        quality: hydrated.quality,
        connectionId: ownership?.connectionId ?? hydrated.connectionId,
        consentId: ownership?.consentId ?? hydrated.consentId,
        dedupeKey,
        sourceReference: {
          channel: hydrated.sourceReference.channel,
          externalSystem: hydrated.sourceReference.externalSystem,
          externalRecordId: hydrated.sourceReference.externalRecordId,
          occurredAt: hydrated.sourceReference.occurredAt
        },
        detail: hydrated.detail,
        reason
      }, { supersedesId: id, reason });
      if (result.created) {
        await transaction.update(recoveryObservations).set({ withdrawnAt: new Date() }).where(eq(recoveryObservations.id, result.observation.id));
      }
      return result;
    });
  }

  public async findObservation(personId: string, id: string): Promise<RecoveryObservation | null> {
    return this.database.db.transaction(async (transaction) => {
      const rows = await transaction
        .select()
        .from(recoveryObservations)
        .where(and(
          eq(recoveryObservations.id, id),
          eq(recoveryObservations.personId, personId),
          isNull(recoveryObservations.withdrawnAt),
          this.visibleObservation(transaction)
        ))
        .limit(1);
      return rows[0] ? this.hydrateObservation(transaction, rows[0]) : null;
    });
  }

  public listObservations(personId: string, query: ListRecoveryObservationsQuery): Promise<RecoveryObservationList> {
    return this.database.db.transaction(async (transaction) => {
      const successor = alias(recoveryObservations, "recovery_observation_successor");
      const filters = [
        eq(recoveryObservations.personId, personId),
        isNull(recoveryObservations.withdrawnAt),
        this.visibleObservation(transaction),
        notExists(transaction.select({ id: successor.id }).from(successor).where(eq(successor.supersedesId, recoveryObservations.id)))
      ];
      if (query.kind) filters.push(eq(recoveryObservations.kind, query.kind));
      if (query.metric) filters.push(exists(transaction.select({ id: recoveryMetricDetails.observationId })
        .from(recoveryMetricDetails).where(and(
          eq(recoveryMetricDetails.observationId, recoveryObservations.id),
          eq(recoveryMetricDetails.metric, query.metric)
        ))));
      if (query.localDate) filters.push(eq(recoveryObservations.localDate, query.localDate));
      const rows = await transaction.select().from(recoveryObservations)
        .where(and(...filters)).orderBy(desc(recoveryObservations.observedUntil), desc(recoveryObservations.id))
        .limit(query.limit ?? 50);
      return { items: await Promise.all(rows.map((row) => this.hydrateObservation(transaction, row))) };
    });
  }

  /** {@inheritDoc RecoveryStore.listObservationsForLocalDate} */
  public listObservationsForLocalDate(personId: string, localDate: string): Promise<readonly RecoveryObservation[]> {
    return this.database.db.transaction(async (transaction) => {
      const successor = alias(recoveryObservations, "daily_recovery_successor");
      const rows = await transaction.select().from(recoveryObservations).where(and(
        eq(recoveryObservations.personId, personId),
        eq(recoveryObservations.localDate, localDate),
        isNull(recoveryObservations.withdrawnAt),
        this.visibleObservation(transaction),
        notExists(transaction.select({ id: successor.id }).from(successor).where(eq(successor.supersedesId, recoveryObservations.id)))
      )).orderBy(desc(recoveryObservations.observedUntil), desc(recoveryObservations.id));
      return Promise.all(rows.map((row) => this.hydrateObservation(transaction, row)));
    });
  }

  /** {@inheritDoc RecoveryStore.listObservationsForLocalDateRange} */
  public listObservationsForLocalDateRange(personId: string, from: string, to: string): Promise<readonly RecoveryObservation[]> {
    return this.database.db.transaction(async (transaction) => {
      const successor = alias(recoveryObservations, "range_recovery_successor");
      const rows = await transaction.select({ observation: recoveryObservations }).from(recoveryObservations)
        .innerJoin(sourceReferences, and(eq(recoveryObservations.sourceReferenceId, sourceReferences.id), eq(recoveryObservations.personId, sourceReferences.personId)))
        .where(and(
        eq(recoveryObservations.personId, personId),
        gte(recoveryObservations.localDate, from),
        lte(recoveryObservations.localDate, to),
        isPersonContextEvidence(),
        isNull(recoveryObservations.withdrawnAt),
        this.visibleObservation(transaction),
        notExists(transaction.select({ id: successor.id }).from(successor).where(eq(successor.supersedesId, recoveryObservations.id)))
      )).orderBy(desc(recoveryObservations.localDate), desc(recoveryObservations.observedUntil), desc(recoveryObservations.id));
      return Promise.all(rows.map((row) => this.hydrateObservation(transaction, row.observation)));
    });
  }

  /** {@inheritDoc RecoveryStore.getDataCoverage} */
  public getDataCoverage(personId: string, from: string, to: string, asOf: string): Promise<RecoveryDataCoverageEvidence> {
    return this.database.db.transaction(async (transaction) => {
      const successor = alias(recoveryObservations, "coverage_recovery_successor");
      const current = and(
        eq(recoveryObservations.personId, personId),
        isPersonContextEvidence(),
        lte(recoveryObservations.localDate, asOf),
        isNull(recoveryObservations.withdrawnAt),
        this.visibleObservation(transaction),
        notExists(transaction.select({ id: successor.id }).from(successor).where(eq(successor.supersedesId, recoveryObservations.id)))
      );
      const metricCondition = (metrics: readonly string[]) => and(
        eq(recoveryObservations.kind, "metric"),
        sql`${recoveryMetricDetails.metric}::text IN (${sql.join(metrics.map((metric) => sql`${metric}`), sql`, `)})`
      );
      const boundsFor = async (condition: ReturnType<typeof and>): Promise<{ firstDataDate: string | null; lastDataDate: string | null }> => {
        const rows = await transaction.select({
          firstDataDate: sql<string | null>`min(${recoveryObservations.localDate})`,
          lastDataDate: sql<string | null>`max(${recoveryObservations.localDate})`
        }).from(recoveryObservations).innerJoin(sourceReferences, and(
          eq(recoveryObservations.sourceReferenceId, sourceReferences.id),
          eq(recoveryObservations.personId, sourceReferences.personId)
        )).leftJoin(recoveryMetricDetails, eq(recoveryMetricDetails.observationId, recoveryObservations.id)).where(and(current, condition));
        return rows[0] ?? { firstDataDate: null, lastDataDate: null };
      };
      const sleepBounds = await boundsFor(eq(recoveryObservations.kind, "sleep"));
      const hrvBounds = await boundsFor(metricCondition(["hrv_rmssd"]));
      const restingBounds = await boundsFor(metricCondition(["resting_heart_rate"]));
      const batteryBounds = await boundsFor(metricCondition(["body_battery", "body_battery_min", "body_battery_max"]));
      const recent = await transaction.select({
          localDate: recoveryObservations.localDate,
          kind: recoveryObservations.kind,
          quality: recoveryObservations.quality,
          metric: recoveryMetricDetails.metric
        }).from(recoveryObservations).innerJoin(sourceReferences, and(
          eq(recoveryObservations.sourceReferenceId, sourceReferences.id),
          eq(recoveryObservations.personId, sourceReferences.personId)
        )).leftJoin(recoveryMetricDetails, eq(recoveryMetricDetails.observationId, recoveryObservations.id)).where(and(
          current,
          gte(recoveryObservations.localDate, from),
          lte(recoveryObservations.localDate, to),
          or(eq(recoveryObservations.kind, "sleep"), metricCondition(["hrv_rmssd", "resting_heart_rate", "body_battery", "body_battery_min", "body_battery_max"]))
        ));
      const build = (bounds: { firstDataDate: string | null; lastDataDate: string | null }, predicate: (row: typeof recent[number]) => boolean): DataCoverageEvidence => {
        const byDate = new Map<string, boolean>();
        for (const row of recent.filter(predicate)) byDate.set(row.localDate, (byDate.get(row.localDate) ?? false) || row.quality !== "poor");
        return { ...bounds, days: [...byDate].map(([localDate, usable]) => ({ localDate, usable })) };
      };
      const bodyByDate = new Map<string, { reliablePoint: boolean; minimum: boolean; maximum: boolean }>();
      for (const row of recent.filter((item) => item.metric === "body_battery" || item.metric === "body_battery_min" || item.metric === "body_battery_max")) {
        const value = bodyByDate.get(row.localDate) ?? { reliablePoint: false, minimum: false, maximum: false };
        if (row.quality !== "poor") {
          if (row.metric === "body_battery") value.reliablePoint = true;
          if (row.metric === "body_battery_min") value.minimum = true;
          if (row.metric === "body_battery_max") value.maximum = true;
        }
        bodyByDate.set(row.localDate, value);
      }
      return {
        sleep: build(sleepBounds, (row) => row.kind === "sleep"),
        hrv: build(hrvBounds, (row) => row.metric === "hrv_rmssd"),
        restingHeartRate: build(restingBounds, (row) => row.metric === "resting_heart_rate"),
        bodyBattery: {
          ...batteryBounds,
          days: [...bodyByDate].map(([localDate, value]) => ({ localDate, usable: value.reliablePoint || (value.minimum && value.maximum) }))
        }
      };
    });
  }

  public observationHistory(personId: string, id: string): Promise<RecoveryObservationHistory | null> {
    return this.database.db.transaction(async (transaction) => {
      const all = await transaction.select().from(recoveryObservations)
        .where(and(
          eq(recoveryObservations.personId, personId),
          this.visibleObservation(transaction)
        )).orderBy(asc(recoveryObservations.createdAt));
      const byId = new Map(all.map((row) => [row.id, row]));
      let current = byId.get(id);
      if (!current) return null;
      while (current.supersedesId && byId.has(current.supersedesId)) current = byId.get(current.supersedesId)!;
      const chain: RecoveryObservationRow[] = [];
      while (current) {
        chain.push(current);
        current = all.find((row) => row.supersedesId === current!.id);
      }
      return { items: await Promise.all(chain.map((row) => this.hydrateObservation(transaction, row))) };
    });
  }

  private async hydrateObservation(transaction: DatabaseTransaction, row: RecoveryObservationRow, knownSource?: SourceReferenceRow): Promise<RecoveryObservation> {
    const source = knownSource ?? await transaction.query.sourceReferences.findFirst({ where: eq(sourceReferences.id, row.sourceReferenceId) });
    if (!source) throw new Error("Recovery observation source reference is missing");
    let detail: RecoveryObservationDetail;
    if (row.kind === "sleep") {
      const item = await transaction.query.recoverySleepDetails.findFirst({ where: eq(recoverySleepDetails.observationId, row.id) });
      if (!item) throw new Error("Recovery sleep detail is missing");
      detail = {
        type: "sleep",
        totalSleepMinutes: item.totalSleepMinutes,
        deepSleepMinutes: item.deepSleepMinutes,
        remSleepMinutes: item.remSleepMinutes,
        lightSleepMinutes: item.lightSleepMinutes,
        awakeSleepMinutes: item.awakeSleepMinutes,
        sleepNeedMinutes: item.sleepNeedMinutes,
        sleepNeedBaselineMinutes: item.sleepNeedBaselineMinutes,
        nextSleepNeedMinutes: item.nextSleepNeedMinutes,
        nextSleepNeedBaselineMinutes: item.nextSleepNeedBaselineMinutes,
        ...(item.sleepKind === null ? {} : {sleepKind: item.sleepKind as "main_sleep" | "nap"}),
        breathingDisruptionSeverity: item.breathingDisruptionSeverity as "NONE" | "LOW" | "MEDIUM" | "HIGH" | "UNMEASURABLE" | null,

        sleepQuality: item.sleepQuality
      };
    } else if (row.kind === "metric") {
      const item = await transaction.query.recoveryMetricDetails.findFirst({ where: eq(recoveryMetricDetails.observationId, row.id) });
      if (!item) throw new Error("Recovery metric detail is missing");
      detail = { type: "metric", metric: item.metric, value: Number(item.value), unit: item.unit };
    } else {
      const item = await transaction.query.recoverySubjectiveDetails.findFirst({ where: eq(recoverySubjectiveDetails.observationId, row.id) });
      if (!item) throw new Error("Recovery subjective detail is missing");
      if (item.signal !== null) {
        detail = { type: "subjective", signal: item.signal as QualitativeSubjectiveObservationDetail["signal"] };
      } else {
        if (item.energy === null || item.fatigue === null || item.muscleSoreness === null ||
            item.stress === null || item.sleepQuality === null || item.acuteIllness === null ||
            item.injuryConcern === null) throw new Error("Recovery scored subjective detail is incomplete");
        detail = { type: "subjective", energy: item.energy, fatigue: item.fatigue,
          muscleSoreness: item.muscleSoreness, stress: item.stress,
          sleepQuality: item.sleepQuality, acuteIllness: item.acuteIllness,
          injuryConcern: item.injuryConcern };
      }
    }
    return {
      id: row.id,
      personId: row.personId,
      kind: row.kind,
      observedFrom: row.observedFrom?.toISOString() ?? null,
      observedUntil: row.observedUntil?.toISOString() ?? null,
      temporalPrecision: row.temporalPrecision,
      localDate: row.localDate,
      timezone: row.timezone,
      quality: row.quality,
      connectionId: row.connectionId,
      consentId: row.consentId,
      dedupeKey: row.dedupeKey,
      sourceReference: toSourceReference(source),
      detail,
      supersedesId: row.supersedesId,
      correctionReason: row.correctionReason,
      createdAt: row.createdAt.toISOString()
    };
  }

  private visibleObservation(transaction: DatabaseTransaction) {
    return or(
      isNull(recoveryObservations.connectionId),
      notExists(
        transaction
          .select({ id: recoveryConnections.id })
          .from(recoveryConnections)
          .where(and(
            eq(recoveryConnections.id, recoveryObservations.connectionId),
            eq(recoveryConnections.personId, recoveryObservations.personId),
            sql`${recoveryConnections.erasureRequestedAt} IS NOT NULL`
          ))
      )
    );
  }

  public registerPolicyVersion(input: RegisterRecoveryPolicyVersion): Promise<string> {
    return this.database.db.transaction(async (transaction) => {
      const insertedPolicy = await transaction.insert(recoveryAssessmentPolicies).values({ key: input.policyKey, name: input.policyName }).onConflictDoNothing().returning();
      const policy = insertedPolicy[0] ?? await transaction.query.recoveryAssessmentPolicies.findFirst({ where: eq(recoveryAssessmentPolicies.key, input.policyKey) });
      if (!policy) throw new Error("Recovery policy conflict did not resolve");
      const inserted = await transaction.insert(recoveryAssessmentPolicyVersions).values({
        policyId: policy.id,
        version: input.version,
        effectiveFrom: new Date(input.effectiveFrom),
        effectiveUntil: input.effectiveUntil ? new Date(input.effectiveUntil) : null,
        analysisWindowDays: input.analysisWindowDays,
        minimumObservations: input.minimumObservations,
        sufficientObservations: input.sufficientObservations,
        insufficientConfidenceCap: input.insufficientConfidenceCap.toFixed(3),
        poorQualityConfidenceCap: input.poorQualityConfidenceCap.toFixed(3),
        targetSleepMinutes: input.targetSleepMinutes,
        fatigueWeight: input.fatigueWeight.toFixed(3),
        sorenessWeight: input.sorenessWeight.toFixed(3),
        stressWeight: input.stressWeight.toFixed(3),
        lowEnergyWeight: input.lowEnergyWeight.toFixed(3),
        lowSleepQualityWeight: input.lowSleepQualityWeight.toFixed(3),
        sleepDeficitWeight: input.sleepDeficitWeight.toFixed(3),
        externalSetWeight: input.externalSetWeight.toFixed(3),
        bodyweightSetWeight: input.bodyweightSetWeight.toFixed(3),
        assistedSetWeight: input.assistedSetWeight.toFixed(3),
        moderateRiskThreshold: input.moderateRiskThreshold.toFixed(3),
        highRiskThreshold: input.highRiskThreshold.toFixed(3)
      }).onConflictDoNothing().returning();
      const row = inserted[0] ?? await transaction.query.recoveryAssessmentPolicyVersions.findFirst({
        where: and(eq(recoveryAssessmentPolicyVersions.policyId, policy.id), eq(recoveryAssessmentPolicyVersions.version, input.version))
      });
      if (!row) throw new Error("Recovery policy version conflict did not resolve");
      return row.id;
    });
  }

  public createAssessment(personId: string, input: CreateRecoveryAssessment): Promise<CreatedRecoveryAssessment> {
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, personId);
      const asOf = new Date(input.asOf);
      if (Number.isNaN(asOf.valueOf())) throw new DomainValidationError("Assessment asOf is invalid");
      const policy = await transaction.query.recoveryAssessmentPolicyVersions.findFirst({
        where: and(
          eq(recoveryAssessmentPolicyVersions.id, input.policyVersionId),
          lte(recoveryAssessmentPolicyVersions.effectiveFrom, asOf),
          or(isNull(recoveryAssessmentPolicyVersions.effectiveUntil), gte(recoveryAssessmentPolicyVersions.effectiveUntil, asOf))
        )
      });
      if (!policy) throw new NotFoundError("Effective Recovery policy version was not found");
      const windowStart = new Date(asOf.valueOf() - policy.analysisWindowDays * 86_400_000);
      const successor = alias(recoveryObservations, "assessment_observation_successor");
      const roots = await transaction.select({ observation: recoveryObservations })
        .from(recoveryObservations)
        .leftJoin(recoveryConsents, eq(recoveryObservations.consentId, recoveryConsents.id))
        .where(and(
          eq(recoveryObservations.personId, personId),
          this.visibleObservation(transaction),
          gte(recoveryObservations.observedUntil, windowStart),
          lte(recoveryObservations.observedUntil, asOf),
          notExists(transaction.select({ id: successor.id }).from(successor).where(eq(successor.supersedesId, recoveryObservations.id))),
          or(isNull(recoveryObservations.consentId), isNull(recoveryConsents.retainUntil), gte(recoveryConsents.retainUntil, asOf))
        )).orderBy(asc(recoveryObservations.observedUntil));
      const observations = (await Promise.all(roots.map((item) => this.hydrateObservation(transaction, item.observation))))
        .filter((item) => item.detail.type !== "metric" || item.detail.metric !== "garmin_post_activity_recovery_time");
      const observationEvidence: RecoveryObservationEvidence[] = observations.map((item) => ({ id: item.id, quality: item.quality, detail: item.detail }));

      const workoutSuccessor = alias(workoutSessions, "recovery_workout_successor");
      const trainingRows = await transaction.select({
        sessionId: workoutSessions.id,
        loadBasis: performedExercises.loadBasis,
        setCount: sql<number>`count(${performedSets.id})::int`
      }).from(workoutSessions)
        .innerJoin(performedExercises, eq(workoutSessions.id, performedExercises.sessionId))
        .innerJoin(performedSets, eq(performedExercises.id, performedSets.performedExerciseId))
        .where(and(
          eq(workoutSessions.personId, personId),
          eq(workoutSessions.completionState, "completed"),
          gte(workoutSessions.occurredAt, windowStart),
          lte(workoutSessions.occurredAt, asOf),
          notExists(transaction.select({ id: workoutSuccessor.id }).from(workoutSuccessor).where(eq(workoutSuccessor.supersedesId, workoutSessions.id)))
        )).groupBy(workoutSessions.id, performedExercises.loadBasis);
      const sessionIds = [...new Set(trainingRows.map((row) => row.sessionId))].sort();
      const counts = (basis: "external_weight" | "body_weight" | "assisted") => trainingRows.filter((row) => row.loadBasis === basis).reduce((sum, row) => sum + Number(row.setCount), 0);
      const parameters = this.policyParameters(policy);
      const evaluation = evaluateRecovery(parameters, observationEvidence, {
        sessionIds,
        externalSetCount: counts("external_weight"),
        bodyweightSetCount: counts("body_weight"),
        assistedSetCount: counts("assisted")
      });
      const evidenceChecksum = createHash("sha256").update(JSON.stringify({
        policyVersionId: policy.id,
        observations: observations.map((item) => item.id).sort(),
        sessions: sessionIds,
        windowStart: windowStart.toISOString(),
        asOf: asOf.toISOString()
      })).digest("hex");
      const inserted = await transaction.insert(recoveryAssessments).values({
        personId,
        policyVersionId: policy.id,
        asOf,
        windowStart,
        windowEnd: asOf,
        localDate: deriveLocalDate(asOf, input.timezone),
        timezone: input.timezone,
        readinessScore: evaluation.readinessScore.toFixed(3),
        riskLevel: evaluation.riskLevel,
        confidence: evaluation.confidence.toFixed(3),
        dataQuality: evaluation.dataQuality,
        hardStop: evaluation.hardStop,
        evidenceChecksum,
        calculationSnapshot: evaluation.calculation,
        dedupeKey: input.dedupeKey
      }).onConflictDoNothing().returning();
      let assessment = inserted[0];
      if (!assessment) {
        assessment = await transaction.query.recoveryAssessments.findFirst({
          where: and(eq(recoveryAssessments.personId, personId), or(
            eq(recoveryAssessments.dedupeKey, input.dedupeKey),
            and(eq(recoveryAssessments.policyVersionId, policy.id), eq(recoveryAssessments.evidenceChecksum, evidenceChecksum))
          ))
        });
        if (!assessment) throw new ConflictError("Recovery assessment conflict did not resolve");
        return { created: false, assessment: await this.hydrateAssessment(transaction, assessment) };
      }
      if (observations.length) {
        await transaction.insert(recoveryAssessmentObservationEvidence).values(observations.map((item) => ({ assessmentId: assessment!.id, observationId: item.id, personId })));
      }
      if (sessionIds.length) {
        await transaction.insert(recoveryAssessmentTrainingEvidence).values(sessionIds.map((sessionId) => ({ assessmentId: assessment!.id, workoutSessionId: sessionId, personId })));
      }
      return { created: true, assessment: await this.hydrateAssessment(transaction, assessment) };
    });
  }

  private policyParameters(row: typeof recoveryAssessmentPolicyVersions.$inferSelect): RecoveryPolicyParameters {
    return {
      analysisWindowDays: row.analysisWindowDays,
      minimumObservations: row.minimumObservations,
      sufficientObservations: row.sufficientObservations,
      insufficientConfidenceCap: Number(row.insufficientConfidenceCap),
      poorQualityConfidenceCap: Number(row.poorQualityConfidenceCap),
      targetSleepMinutes: row.targetSleepMinutes,
      fatigueWeight: Number(row.fatigueWeight),
      sorenessWeight: Number(row.sorenessWeight),
      stressWeight: Number(row.stressWeight),
      lowEnergyWeight: Number(row.lowEnergyWeight),
      lowSleepQualityWeight: Number(row.lowSleepQualityWeight),
      sleepDeficitWeight: Number(row.sleepDeficitWeight),
      externalSetWeight: Number(row.externalSetWeight),
      bodyweightSetWeight: Number(row.bodyweightSetWeight),
      assistedSetWeight: Number(row.assistedSetWeight),
      moderateRiskThreshold: Number(row.moderateRiskThreshold),
      highRiskThreshold: Number(row.highRiskThreshold)
    };
  }

  public async findAssessment(personId: string, id: string): Promise<RecoveryAssessment | null> {
    return this.database.db.transaction(async (transaction) => {
      const rows = await transaction.select().from(recoveryAssessments).where(and(
        eq(recoveryAssessments.id, id),
        eq(recoveryAssessments.personId, personId),
        this.visibleAssessment(transaction)
      )).limit(1);
      return rows[0] ? this.hydrateAssessment(transaction, rows[0]) : null;
    });
  }

  public listAssessments(personId: string, limit: number): Promise<RecoveryAssessmentList> {
    return this.database.db.transaction(async (transaction) => {
      const rows = await transaction.select().from(recoveryAssessments).where(and(
        eq(recoveryAssessments.personId, personId),
        this.visibleAssessment(transaction)
      )).orderBy(desc(recoveryAssessments.asOf), desc(recoveryAssessments.id)).limit(limit);
      return { items: await this.hydrateAssessments(transaction, rows) };
    });
  }

  /** {@inheritDoc RecoveryStore.listAssessmentsForLocalDate} */
  public listAssessmentsForLocalDate(personId: string, localDate: string): Promise<readonly RecoveryAssessment[]> {
    return this.database.db.transaction(async (transaction) => {
      const rows = await transaction.select().from(recoveryAssessments).where(and(
        eq(recoveryAssessments.personId, personId),
        eq(recoveryAssessments.localDate, localDate),
        this.visibleAssessment(transaction)
      )).orderBy(desc(recoveryAssessments.asOf), desc(recoveryAssessments.id));
      return this.hydrateAssessments(transaction, rows);
    });
  }

  /** {@inheritDoc RecoveryStore.listAssessmentsForLocalDateRange} */
  public listAssessmentsForLocalDateRange(personId: string, from: string, to: string): Promise<readonly RecoveryAssessment[]> {
    return this.database.db.transaction(async (transaction) => {
      const rows = await transaction.select().from(recoveryAssessments).where(and(
        eq(recoveryAssessments.personId, personId),
        gte(recoveryAssessments.localDate, from),
        lte(recoveryAssessments.localDate, to),
        this.visibleAssessment(transaction)
      )).orderBy(desc(recoveryAssessments.localDate), desc(recoveryAssessments.asOf), desc(recoveryAssessments.id));
      return this.hydrateAssessments(transaction, rows);
    });
  }

  private async hydrateAssessment(transaction: DatabaseTransaction, row: RecoveryAssessmentRow): Promise<RecoveryAssessment> {
    return (await this.hydrateAssessments(transaction, [row]))[0]!;
  }

  private async hydrateAssessments(transaction: DatabaseTransaction, rows: RecoveryAssessmentRow[]): Promise<RecoveryAssessment[]> {
    const observations = new Map<string, string[]>();
    const sessions = new Map<string, string[]>();
    function group(target: Map<string, string[]>, evidence: { parent: string; id: string }[]) {
      for (const { parent, id } of evidence) {
        const bucket = target.get(parent) ?? [];
        bucket.push(id);
        target.set(parent, bucket);
      }
    }
    const observation = recoveryAssessmentObservationEvidence;
    const workout = recoveryAssessmentTrainingEvidence;
    for (let offset = 0; offset < rows.length; offset += 2000) {
      const ids = rows.slice(offset, offset + 2000).map(row => row.id);
      group(observations, await transaction.select({ parent: observation.assessmentId, id: observation.observationId })
        .from(observation).where(inArray(observation.assessmentId, ids)).orderBy(asc(observation.observationId)));
      group(sessions, await transaction.select({ parent: workout.assessmentId, id: workout.workoutSessionId })
        .from(workout).where(inArray(workout.assessmentId, ids)).orderBy(asc(workout.workoutSessionId)));
    }
    return rows.map(row => this.serializeAssessment(row, observations.get(row.id) ?? [], sessions.get(row.id) ?? []));
  }

  private serializeAssessment(row: RecoveryAssessmentRow, observationIds: string[], workoutSessionIds: string[]): RecoveryAssessment {
    return {
      id: row.id,
      personId: row.personId,
      policyVersionId: row.policyVersionId,
      asOf: row.asOf.toISOString(),
      windowStart: row.windowStart.toISOString(),
      windowEnd: row.windowEnd.toISOString(),
      localDate: row.localDate,
      timezone: row.timezone,
      readinessScore: Number(row.readinessScore),
      riskLevel: row.riskLevel,
      confidence: Number(row.confidence),
      dataQuality: row.dataQuality,
      hardStop: row.hardStop,
      evidenceChecksum: row.evidenceChecksum,
      observationIds,
      workoutSessionIds,
      calculation: row.calculationSnapshot,
      dedupeKey: row.dedupeKey,
      createdAt: row.createdAt.toISOString()
    };
  }

  private visibleAssessment(transaction: DatabaseTransaction) {
    return notExists(
      transaction
        .select({ id: recoveryAssessmentObservationEvidence.observationId })
        .from(recoveryAssessmentObservationEvidence)
        .innerJoin(
          recoveryObservations,
          and(
            eq(
              recoveryObservations.id,
              recoveryAssessmentObservationEvidence.observationId
            ),
            eq(
              recoveryObservations.personId,
              recoveryAssessmentObservationEvidence.personId
            )
          )
        )
        .innerJoin(
          recoveryConnections,
          and(
            eq(recoveryConnections.id, recoveryObservations.connectionId),
            eq(recoveryConnections.personId, recoveryObservations.personId)
          )
        )
        .where(and(
          eq(
            recoveryAssessmentObservationEvidence.assessmentId,
            recoveryAssessments.id
          ),
          sql`${recoveryConnections.erasureRequestedAt} IS NOT NULL`
        ))
    );
  }

  public requestErasure(
    personId: string,
    connectionId: string,
    idempotencyKey: string,
    reason: RecoveryErasureReason,
    authorityId: string | null
  ): Promise<RecoveryErasureRequest> {
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, personId);
      const existing = await transaction.query.recoveryErasureRequests.findFirst({
        where: and(
          eq(recoveryErasureRequests.personId, personId),
          eq(recoveryErasureRequests.connectionId, connectionId)
        )
      });
      if (existing) return this.toErasureRequest(existing);

      const connection = await transaction.query.recoveryConnections.findFirst({
        where: and(
          eq(recoveryConnections.id, connectionId),
          eq(recoveryConnections.personId, personId)
        )
      });
      if (!connection) throw new NotFoundError("Recovery connection was not found");

      const now = new Date();
      const inserted = await transaction
        .insert(recoveryErasureRequests)
        .values({
          personId,
          connectionId,
          reason,
          idempotencyKey,
          authorityId,
          quarantinedAt: now,
          requestedAt: now,
          nextAttemptAt: now
        })
        .onConflictDoNothing()
        .returning();
      const request = inserted[0] ?? await transaction.query.recoveryErasureRequests.findFirst({
        where: and(
          eq(recoveryErasureRequests.personId, personId),
          eq(recoveryErasureRequests.connectionId, connectionId)
        )
      });
      if (!request) {
        throw new ConflictError("Recovery erasure authority or idempotency key was already used");
      }

      await transaction
        .update(recoveryConnections)
        .set({
          status: "disconnected",
          disconnectedAt: connection.disconnectedAt ?? now,
          erasureRequestedAt: now
        })
        .where(and(
          eq(recoveryConnections.id, connectionId),
          eq(recoveryConnections.personId, personId),
          isNull(recoveryConnections.erasureRequestedAt)
        ));
      await transaction
        .update(recoveryConsents)
        .set({
          status: "revoked",
          revokedAt: now,
          revocationReason: reason === "user_request"
            ? "connection erasure requested"
            : "retention expired"
        })
        .where(and(
          eq(recoveryConsents.connectionId, connectionId),
          eq(recoveryConsents.personId, personId),
          eq(recoveryConsents.status, "active")
        ));
      await transaction.update(integrationConnections).set({
        lifecycle: "disconnected",
        importEnabled: false,
        disconnectedAt: now,
        remoteDisconnectPending: true,
        updatedAt: now
      }).where(and(
        eq(integrationConnections.recoveryConnectionId, connectionId),
        eq(integrationConnections.personId, personId)
      ));
      await quarantineCutoverForErasure(transaction, personId, connectionId);
      await this.eraseConnectedWeightRecommendations(transaction, personId, connectionId);
      return this.toErasureRequest(request);
    });
  }

  public async findErasureRequest(
    personId: string,
    id: string
  ): Promise<RecoveryErasureRequest | null> {
    const row = await this.database.db.query.recoveryErasureRequests.findFirst({
      where: and(
        eq(recoveryErasureRequests.id, id),
        eq(recoveryErasureRequests.personId, personId)
      )
    });
    return row ? this.toErasureRequest(row) : null;
  }

  public async enqueueExpiredRetention(limit: number): Promise<number> {
    const expired = await this.database.db
      .select({
        connectionId: recoveryConsents.connectionId,
        personId: recoveryConsents.personId,
        retainUntil: recoveryConsents.retainUntil
      })
      .from(recoveryConsents)
      .innerJoin(
        recoveryConnections,
        and(
          eq(recoveryConnections.id, recoveryConsents.connectionId),
          eq(recoveryConnections.personId, recoveryConsents.personId)
        )
      )
      .where(and(
        eq(recoveryConsents.status, "active"),
        eq(recoveryConsents.retentionMode, "until"),
        lte(recoveryConsents.retainUntil, new Date()),
        isNull(recoveryConnections.erasureRequestedAt)
      ))
      .orderBy(asc(recoveryConsents.retainUntil), asc(recoveryConsents.id))
      .limit(limit);

    let enqueued = 0;
    const seen = new Set<string>();
    for (const item of expired) {
      if (!item.retainUntil || seen.has(item.connectionId)) continue;
      seen.add(item.connectionId);
      await this.requestErasure(
        item.personId,
        item.connectionId,
        `retention:${item.connectionId}:${item.retainUntil.toISOString()}`,
        "retention_expired",
        null
      );
      enqueued += 1;
    }
    return enqueued;
  }

  public async claimErasure(
    workerId: string,
    leaseMs: number
  ): Promise<RecoveryErasureJob | null> {
    const now = new Date();
    const leaseUntil = new Date(now.getTime() + leaseMs);
    const result = await this.database.pool.query<RecoveryErasureRequestRow>(
      `with candidate as (
         select id
           from recovery_erasure_requests
          where status <> 'completed'
            and journal_accepted_at is not null
            and next_attempt_at <= $1
            and (status = 'pending' or lease_until < $1)
          order by requested_at, id
          for update skip locked
          limit 1
       )
       update recovery_erasure_requests request
          set status = 'processing', lease_owner = $2, lease_until = $3,
              attempt_count = attempt_count + 1, last_failure_code = null
         from candidate
        where request.id = candidate.id
      returning
        request.id,
        request.person_id as "personId",
        request.connection_id as "connectionId",
        request.reason,
        request.idempotency_key as "idempotencyKey",
        request.authority_id as "authorityId",
        request.status,
        request.attempt_count as "attemptCount",
        request.next_attempt_at as "nextAttemptAt",
        request.lease_owner as "leaseOwner",
        request.lease_until as "leaseUntil",
        request.last_failure_code as "lastFailureCode",
        request.requested_at as "requestedAt",
        request.quarantined_at as "quarantinedAt",
        request.completed_at as "completedAt"`,
      [now, workerId, leaseUntil]
    );
    const row = result.rows[0];
    return row
      ? { ...this.toErasureRequest(row), leaseOwner: workerId, personId: row.personId }
      : null;
  }

  public completeErasure(job: RecoveryErasureJob): Promise<void> {
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, job.personId);
      const owned = await transaction.query.recoveryErasureRequests.findFirst({
        where: and(
          eq(recoveryErasureRequests.id, job.id),
          eq(recoveryErasureRequests.status, "processing"),
          eq(recoveryErasureRequests.leaseOwner, job.leaseOwner)
        )
      });
      if (!owned) throw new ConflictError("Recovery erasure lease is no longer owned");

      await this.eraseConnectionGraph(transaction, owned.personId, owned.connectionId);

      const completedAt = new Date();
      const updated = await transaction
        .update(recoveryErasureRequests)
        .set({
          status: "completed",
          leaseOwner: null,
          leaseUntil: null,
          completedAt,
          lastFailureCode: null
        })
        .where(and(
          eq(recoveryErasureRequests.id, job.id),
          eq(recoveryErasureRequests.status, "processing"),
          eq(recoveryErasureRequests.leaseOwner, job.leaseOwner)
        ))
        .returning({ id: recoveryErasureRequests.id });
      if (!updated[0]) throw new ConflictError("Recovery erasure completion lost its lease");
    });
  }

  public async failErasure(
    job: RecoveryErasureJob,
    failureCode: string,
    retryDelayMs: number
  ): Promise<void> {
    await this.database.db
      .update(recoveryErasureRequests)
      .set({
        status: "pending",
        leaseOwner: null,
        leaseUntil: null,
        lastFailureCode: failureCode,
        nextAttemptAt: new Date(Date.now() + retryDelayMs)
      })
      .where(and(
        eq(recoveryErasureRequests.id, job.id),
        eq(recoveryErasureRequests.status, "processing"),
        eq(recoveryErasureRequests.leaseOwner, job.leaseOwner)
      ));
  }

  /** Replays only deny authority: never recreates consent, credentials, or enabled import from a backup. */
  public replayCutoverPolicy(input: IntegrationCutoverRestorePolicy): Promise<void> {
    const policy = parseIntegrationCutoverRestorePolicy(input);
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, policy.personId);
      const person = await transaction.query.persons.findFirst({ where: eq(persons.id, policy.personId) });
      if (!person) return;
      const existing = await transaction.query.integrationCutovers.findFirst({ where: eq(integrationCutovers.id, policy.id) });
      const identity = { id: policy.id, personId: policy.personId, sourceProvider: policy.sourceProvider, targetProvider: policy.targetProvider,
        startsOn: policy.startsOn, timezone: policy.timezone, startsAt: new Date(policy.startsAt), sourceDrainsUntil: new Date(policy.sourceDrainsUntil),
        capabilityVersion: policy.capabilityVersion, acceptedCoverageGaps: [...policy.acceptedCoverageGaps] };
      const incomingHash = immutableCutoverPolicyHash(identity);
      if (existing) {
        const same = existing.personId === policy.personId && immutableCutoverPolicyHash(existing) === incomingHash;
        if (!same && (existing.activatedAt !== null || existing.restoreSuppressed || policy.version <= existing.version)) throw new ConflictError("Restored cutover authority conflicts with the independent journal");
        if (existing.restoreSuppressed && same) return;
      }
      const localReferences: { sourceConnectionId: string | null; targetConnectionId: string | null; sourceRecoveryConnectionId: string | null; targetRecoveryConnectionId: string | null; sourceConsentId: string | null; targetConsentId: string | null } = {
        sourceConnectionId: null, targetConnectionId: null, sourceRecoveryConnectionId: null, targetRecoveryConnectionId: null, sourceConsentId: null, targetConsentId: null
      };
      for (const role of ["source", "target"] as const) {
        const connectionId = policy[`${role}ConnectionId`];
        const recoveryId = policy[`${role}RecoveryConnectionId`];
        const consentId = policy[`${role}ConsentId`];
        if (connectionId) {
          const row = await transaction.query.integrationConnections.findFirst({ where: eq(integrationConnections.id, connectionId) });
          if (row && (row.personId !== policy.personId || row.providerKey !== policy[`${role}Provider`] || (recoveryId !== null && row.recoveryConnectionId !== recoveryId))) throw new ConflictError("Restored cutover connection ownership conflicts");
          if (row) localReferences[`${role}ConnectionId`] = row.id;
        }
        if (recoveryId) {
          const row = await transaction.query.recoveryConnections.findFirst({ where: eq(recoveryConnections.id, recoveryId) });
          if (row && row.personId !== policy.personId) throw new ConflictError("Restored cutover Recovery ownership conflicts");
          if (row) localReferences[`${role}RecoveryConnectionId`] = row.id;
        }
        if (consentId) {
          const row = await transaction.query.recoveryConsents.findFirst({ where: eq(recoveryConsents.id, consentId) });
          if (row && (row.personId !== policy.personId || row.connectionId !== recoveryId)) throw new ConflictError("Restored cutover consent ownership conflicts");
          if (row) localReferences[`${role}ConsentId`] = row.id;
        }
      }
      await transaction.execute(sql`update integration_connections set import_enabled=false,lifecycle='disconnected',disconnected_at=clock_timestamp(),
        credential_key_id=null,credential_nonce=null,credential_ciphertext=null,credential_tag=null,remote_disconnect_pending=false,lease_owner=null,lease_until=null,
        historical_import_status=case when historical_import_status='running' then 'failed'::integration_historical_import_status else historical_import_status end,
        historical_failure_code=case when historical_import_status='running' then 'authorization_required'::integration_sync_failure else historical_failure_code end,
        historical_next_attempt_at=case when historical_import_status='running' then null else historical_next_attempt_at end,
        historical_claim_token=null,historical_claim_until=null,updated_at=clock_timestamp()
        where person_id=${policy.personId} and provider_key in ('intervals_icu','garmin_personal')`);
      await transaction.execute(sql`update recovery_consents set status='revoked',revoked_at=clock_timestamp(),revocation_reason='Independent journal cutover restore suppression'
        where person_id=${policy.personId} and connection_id in(select recovery_connection_id from integration_connections where person_id=${policy.personId} and provider_key in ('intervals_icu','garmin_personal')) and status='active'`);
      await transaction.execute(sql`update recovery_connections set status='disconnected',disconnected_at=clock_timestamp()
        where person_id=${policy.personId} and id in(select recovery_connection_id from integration_connections where person_id=${policy.personId} and provider_key in ('intervals_icu','garmin_personal'))`);
      const values = { ...identity, ...localReferences, state: policy.state, version: Math.max(policy.version, existing?.version ?? 0) + 1,
        restoreSuppressed: true, activatedAt: policy.activatedAt ? new Date(policy.activatedAt) : null,
        policyJournalHash: null, policyJournalAt: null, actorPersonId: null, failureCode: "restore_suppressed",
        createdAt: new Date(policy.createdAt), updatedAt: sql`clock_timestamp()`, dedupeKey: existing?.dedupeKey ?? `journal-restore:${policy.id}` };
      if (existing) await transaction.update(integrationCutovers).set(values).where(eq(integrationCutovers.id, policy.id));
      else await transaction.insert(integrationCutovers).values(values);
    });
  }

  public replayErasureMarker(marker: RecoveryErasureMarker): Promise<void> {
    return this.database.db.transaction(async (transaction) => {
      await lockPerson(transaction, marker.personId);
      const existing = await transaction.query.recoveryErasureRequests.findFirst({
        where: eq(recoveryErasureRequests.id, marker.id)
      });
      if (existing && (
        existing.personId !== marker.personId ||
        existing.connectionId !== marker.connectionId ||
        existing.reason !== marker.reason ||
        existing.requestedAt.toISOString() !== marker.requestedAt
      )) {
        throw new ConflictError("Recovery erasure marker conflicts with restored state");
      }
      await this.eraseConnectionGraph(transaction, marker.personId, marker.connectionId);
      if (existing && existing.status !== "completed") {
        await transaction
          .update(recoveryErasureRequests)
          .set({
            status: "completed",
            leaseOwner: null,
            leaseUntil: null,
            completedAt: new Date(),
            journalAcceptedAt: existing.journalAcceptedAt ?? new Date(),
            journalCompletedAt: new Date(),
            lastFailureCode: null
          })
          .where(eq(recoveryErasureRequests.id, marker.id));
      }
    });
  }

  /** Removes cached weight-derived health payloads at accepted erasure, before asynchronous raw-fact deletion. */
  private async eraseConnectedWeightRecommendations(transaction: DatabaseTransaction, personId: string, connectionId: string): Promise<void> {
    await transaction.execute(sql`delete from coaching_recommendations where person_id=${personId} and id in(
      select detail.recommendation_id from coaching_daily_assessment_details detail
      where detail.person_id=${personId} and exists(select 1 from weight_measurements weight
        join integration_connections connection on connection.id=weight.integration_connection_id and connection.person_id=weight.person_id
        where weight.person_id=${personId} and connection.recovery_connection_id=${connectionId}
          and detail.used_facts->'weightMeasurementIds' ? weight.id::text))`);
  }

  private async eraseConnectionGraph(
    transaction: DatabaseTransaction,
    personId: string,
    connectionId: string
  ): Promise<void> {
    await quarantineCutoverForErasure(transaction, personId, connectionId);
    const sourceRows = await transaction
      .select({ id: recoveryObservations.sourceReferenceId })
      .from(recoveryObservations)
      .where(and(
        eq(recoveryObservations.personId, personId),
        eq(recoveryObservations.connectionId, connectionId)
      ));

    await transaction.execute(sql`
      delete from coaching_daily_completion_assessments
       where person_id = ${personId}
         and id in (
           select result.assessment_id
             from coaching_daily_completion_results result
             join recovery_observations observation
               on observation.id = result.recovery_observation_id
              and observation.person_id = result.person_id
            where result.person_id = ${personId}
              and observation.connection_id = ${connectionId}
           union
           select result.assessment_id
             from coaching_daily_completion_results result
             join integration_activity_facts activity
               on activity.id = result.external_activity_id
              and activity.person_id = result.person_id
             join integration_connections integration_connection
               on integration_connection.id = activity.connection_id
              and integration_connection.person_id = activity.person_id
            where result.person_id = ${personId}
              and integration_connection.recovery_connection_id = ${connectionId}
         )
    `);

    await transaction.execute(sql`
      delete from coaching_recommendations
       where person_id = ${personId}
         and id in (
           select evidence.recommendation_id
             from coaching_daily_assessment_training_evidence evidence
             join integration_activity_facts activity
               on activity.id = evidence.activity_id
              and activity.person_id = evidence.person_id
             join integration_connections integration_connection
               on integration_connection.id = activity.connection_id
              and integration_connection.person_id = activity.person_id
            where evidence.person_id = ${personId}
              and integration_connection.recovery_connection_id = ${connectionId}
         )
    `);

    await transaction.execute(sql`
      delete from coaching_recommendations
       where person_id = ${personId}
         and id in (
           select daily_evidence.recommendation_id
             from coaching_daily_assessment_assessment_evidence daily_evidence
             join recovery_assessment_observation_evidence assessment_evidence
               on assessment_evidence.assessment_id = daily_evidence.assessment_id
              and assessment_evidence.person_id = daily_evidence.person_id
             join recovery_observations observation
               on observation.id = assessment_evidence.observation_id
              and observation.person_id = assessment_evidence.person_id
            where daily_evidence.person_id = ${personId}
              and observation.connection_id = ${connectionId}
         )
    `);

    await transaction.execute(sql`
      delete from coaching_recommendations
       where person_id = ${personId}
         and id in (
           select evidence.recommendation_id
             from coaching_daily_assessment_recovery_evidence evidence
            where evidence.person_id = ${personId}
              and evidence.observation_id in (
                select id from recovery_observations
                 where person_id = ${personId} and connection_id = ${connectionId}
              )
         )
    `);

    await transaction.execute(sql`
      delete from coaching_recommendation_decisions
       where recommendation_id in (
         select evidence.recommendation_id
           from coaching_recommendation_recovery_evidence evidence
           join recovery_assessment_observation_evidence assessment_evidence
             on assessment_evidence.assessment_id = evidence.recovery_assessment_id
          where assessment_evidence.person_id = ${personId}
            and assessment_evidence.observation_id in (
              select id from recovery_observations
               where person_id = ${personId} and connection_id = ${connectionId}
            )
       )
    `);
    await transaction.execute(sql`
      delete from coaching_recommendations
       where id in (
         select evidence.recommendation_id
           from coaching_recommendation_recovery_evidence evidence
           join recovery_assessment_observation_evidence assessment_evidence
             on assessment_evidence.assessment_id = evidence.recovery_assessment_id
          where assessment_evidence.person_id = ${personId}
            and assessment_evidence.observation_id in (
              select id from recovery_observations
               where person_id = ${personId} and connection_id = ${connectionId}
            )
       )
    `);
    await transaction.execute(sql`
      delete from recovery_assessments
       where person_id = ${personId}
         and id in (
           select assessment_id from recovery_assessment_observation_evidence
            where person_id = ${personId}
              and observation_id in (
                select id from recovery_observations
                 where person_id = ${personId} and connection_id = ${connectionId}
              )
         )
    `);
    await transaction.execute(sql`
      delete from recovery_import_records
       where person_id = ${personId}
         and target_observation_id in (
           select id from recovery_observations
            where person_id = ${personId} and connection_id = ${connectionId}
         )
    `);
    // Erasure cannot make an older account value current again after its cross-connection successor disappears.
    await transaction.execute(sql`with recursive ancestors as (
      select parent.id,parent.supersedes_id,parent.connection_id,parent.withdrawn_at
      from recovery_observations erased join recovery_observations parent on parent.id=erased.supersedes_id and parent.person_id=erased.person_id
      where erased.person_id=${personId} and erased.connection_id=${connectionId}
      union
      select parent.id,parent.supersedes_id,parent.connection_id,parent.withdrawn_at
      from ancestors child join recovery_observations parent on parent.id=child.supersedes_id
      where parent.person_id=${personId} and (child.withdrawn_at is null or child.connection_id=${connectionId})
    ) update recovery_observations retained set withdrawn_at=coalesce(retained.withdrawn_at,clock_timestamp())
      where retained.person_id=${personId} and retained.source='account' and retained.connection_id is distinct from ${connectionId}
        and retained.id in(select id from ancestors)`);
    await transaction.execute(sql`update recovery_observations retained set supersedes_id=null,correction_reason=null
      where retained.person_id=${personId} and retained.connection_id is distinct from ${connectionId}
        and retained.supersedes_id in(select id from recovery_observations where person_id=${personId} and connection_id=${connectionId})`);
    await transaction.execute(sql`
      update recovery_observations
         set supersedes_id = null, correction_reason = null
       where person_id = ${personId} and connection_id = ${connectionId}
    `);
    await transaction.delete(recoveryObservations).where(and(
      eq(recoveryObservations.personId, personId),
      eq(recoveryObservations.connectionId, connectionId)
    ));
    await this.eraseConnectedWeightRecommendations(transaction, personId, connectionId);
    const connectedWeightSourceRows=await transaction.execute(sql`select source_reference_id as id from weight_measurements where person_id=${personId} and integration_connection_id in(select id from integration_connections where recovery_connection_id=${connectionId} and person_id=${personId})`);
    await transaction.execute(sql`update intake_weight_details set measurement_id=null where person_id=${personId} and measurement_id in(select id from weight_measurements where integration_connection_id in(select id from integration_connections where recovery_connection_id=${connectionId} and person_id=${personId}))`);
    await transaction.execute(sql`delete from weight_import_records where person_id=${personId} and target_measurement_id in(select id from weight_measurements where integration_connection_id in(select id from integration_connections where recovery_connection_id=${connectionId} and person_id=${personId}))`);
    await transaction.execute(sql`delete from body_composition_observations where person_id=${personId} and connection_id in(select id from integration_connections where recovery_connection_id=${connectionId} and person_id=${personId})`);
    await transaction.execute(sql`delete from connected_daily_fitness where person_id=${personId} and connection_id in(select id from integration_connections where recovery_connection_id=${connectionId} and person_id=${personId})`);
    await transaction.execute(sql`delete from connected_nutrition_days where person_id=${personId} and connection_id in(select id from integration_connections where recovery_connection_id=${connectionId} and person_id=${personId})`);
    await transaction.execute(sql`delete from coaching_daily_completion_assessments where person_id=${personId} and id in(select assessment_id from coaching_daily_completion_results where person_id=${personId} and weight_measurement_id in(select id from weight_measurements where integration_connection_id in(select id from integration_connections where recovery_connection_id=${connectionId} and person_id=${personId})))`);
    await transaction.execute(sql`update weight_measurements set supersedes_id=null,correction_reason=null where person_id=${personId} and (integration_connection_id in(select id from integration_connections where recovery_connection_id=${connectionId} and person_id=${personId}) or supersedes_id in(select id from weight_measurements where integration_connection_id in(select id from integration_connections where recovery_connection_id=${connectionId} and person_id=${personId})))`);
    await transaction.execute(sql`delete from weight_measurements where person_id=${personId} and integration_connection_id in(select id from integration_connections where recovery_connection_id=${connectionId} and person_id=${personId})`);
    await transaction.delete(recoveryConnections).where(and(
      eq(recoveryConnections.personId, personId),
      eq(recoveryConnections.id, connectionId)
    ));

    for (const sourceId of new Set([...sourceRows.map((row) => row.id), ...connectedWeightSourceRows.rows.map(row=>row.id as string)])) {
      await transaction.execute(sql`
        delete from source_references source
         where source.id = ${sourceId}
           and not exists (select 1 from daily_context_notes where source_reference_id = source.id)
           and not exists (select 1 from weight_measurements where source_reference_id = source.id)
           and not exists (select 1 from body_measurement_sessions where source_reference_id = source.id)
           and not exists (select 1 from physical_goal_versions where source_reference_id = source.id)
           and not exists (select 1 from meals where source_reference_id = source.id)
           and not exists (select 1 from workout_sessions where source_reference_id = source.id)
           and not exists (select 1 from recovery_observations where source_reference_id = source.id)
           and not exists (select 1 from intake_requests where source_reference_id = source.id)
      `);
    }
  }

  private toErasureRequest(row: RecoveryErasureRequestRow): RecoveryErasureRequest {
    return {
      id: row.id,
      connectionId: row.connectionId,
      reason: row.reason,
      status: row.status,
      requestedAt: row.requestedAt.toISOString(),
      completedAt: row.completedAt?.toISOString() ?? null
    };
  }
}
