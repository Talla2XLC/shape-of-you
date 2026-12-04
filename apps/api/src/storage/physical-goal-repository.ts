import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  and,
  asc,
  desc,
  eq,
  max,
  sql
} from "drizzle-orm";

import type {
  CreatePhysicalGoal,
  CreatePhysicalGoalVersion,
  ListPhysicalGoalsQuery,
  PhysicalGoal,
  PhysicalGoalCriterionInput,
  PhysicalGoalHistory,
  PhysicalGoalList,
  PhysicalGoalTransition,
  PhysicalGoalVersion,
  SaveConfirmedPhysicalGoal,
  SavedConfirmedPhysicalGoal,
  TransitionConfirmedPhysicalGoal,
  TransitionedConfirmedPhysicalGoal
} from "@shape-of-you/contracts";

import type { DatabaseContext } from "../database/context.js";
import {
  physicalGoalCriteria,
  physicalGoals,
  physicalGoalVersions,
  sourceReferences,
  type PhysicalGoalRow,
  type PhysicalGoalVersionRow,
  type SourceReferenceRow
} from "../database/schema.js";
import {
  ConflictError,
  DomainValidationError,
  NotFoundError
} from "../domain/errors.js";
import {
  toPhysicalGoal,
  toPhysicalGoalVersion,
  PhysicalGoalCommandConflict,
  validatePhysicalGoalVersionInput
} from "../domain/physical-goal.js";
import {
  discardUnusedSourceReference,
  ensureSourceReference,
  lockPersonEvidenceMutation,
  type DatabaseTransaction
} from "./source-reference-repository.js";

interface JoinedVersion {
  readonly version: PhysicalGoalVersionRow;
  readonly sourceReference: SourceReferenceRow;
}

/** Result of idempotent goal or version creation. */
export interface CreatePhysicalGoalResult {
  readonly created: boolean;
  readonly goal: PhysicalGoal;
}

/** Persistence contract for versioned PhysicalGoal plans. */
export interface PhysicalGoalStore {
  /** Atomically activates the confirmed version or returns the original immutable version on exact replay. */
  saveConfirmed(personId: string, input: SaveConfirmedPhysicalGoal): Promise<SavedConfirmedPhysicalGoal>;
  /** Performs a terminal transition or confirms an already reached expected state. */
  transitionConfirmed(personId: string, input: TransitionConfirmedPhysicalGoal): Promise<TransitionedConfirmedPhysicalGoal>;
  create(
    personId: string,
    input: CreatePhysicalGoal
  ): Promise<CreatePhysicalGoalResult>;
  addVersion(
    personId: string,
    id: string,
    input: CreatePhysicalGoalVersion
  ): Promise<CreatePhysicalGoalResult>;
  activate(
    personId: string,
    id: string,
    version: number,
    input: PhysicalGoalTransition
  ): Promise<PhysicalGoal>;
  complete(
    personId: string,
    id: string,
    input: PhysicalGoalTransition
  ): Promise<PhysicalGoal>;
  cancel(
    personId: string,
    id: string,
    input: PhysicalGoalTransition
  ): Promise<PhysicalGoal>;
  findById(personId: string, id: string): Promise<PhysicalGoal | null>;
  history(
    personId: string,
    id: string
  ): Promise<PhysicalGoalHistory | null>;
  list(
    personId: string,
    status?: ListPhysicalGoalsQuery["status"]
  ): Promise<PhysicalGoalList>;
}

const mcpGoalSource = "shape_of_you_mcp_physical_goal";
const mcpGoalKeyPrefix = "physical-goal:mcp:";

function criterionValues(criteria: readonly PhysicalGoalCriterionInput[]) {
  return criteria.map(({ metric, mode, direction, targetValue, minimumValue, maximumValue, unit }) =>
    [metric, mode, direction, targetValue, minimumValue, maximumValue, unit]);
}

function rejectReservedGoalSource(input: CreatePhysicalGoalVersion): void {
  if (input.sourceReference.externalSystem === mcpGoalSource) {
    throw new DomainValidationError("This source is reserved for confirmed MCP goal saves");
  }
}

function confirmedGoalContent(input: SaveConfirmedPhysicalGoal): CreatePhysicalGoalVersion {
  const { intent, effectiveFrom, targetDate, criteria, idempotencyKey } = input;
  const target = input.action === "create" ? null : [input.id, input.expectedLockVersion];
  const fingerprint = createHash("sha256").update(JSON.stringify([
    input.action, target, intent, effectiveFrom, targetDate,
    criterionValues(criteria)
  ])).digest("hex");
  return {
    intent, effectiveFrom, targetDate, criteria,
    dedupeKey: `${mcpGoalKeyPrefix}${idempotencyKey}`,
    sourceReference: {
      channel: "manual", externalSystem: mcpGoalSource,
      externalRecordId: `${idempotencyKey}:${fingerprint}`, occurredAt: null
    }
  };
}

/** PostgreSQL implementation of versioned PhysicalGoal persistence. */
export class PhysicalGoalRepository implements PhysicalGoalStore {
  public constructor(private readonly database: DatabaseContext) {}

  /** {@inheritDoc PhysicalGoalStore.saveConfirmed} */
  public saveConfirmed(personId: string, request: SaveConfirmedPhysicalGoal): Promise<SavedConfirmedPhysicalGoal> {
    const input = confirmedGoalContent(request);
    validatePhysicalGoalVersionInput(input);
    return this.database.db.transaction(async transaction => {
      await lockPersonEvidenceMutation(transaction, personId);
      const [previous] = await transaction.select({
        version: physicalGoalVersions, sourceReference: sourceReferences
      }).from(physicalGoalVersions)
        .innerJoin(sourceReferences, eq(sourceReferences.id, physicalGoalVersions.sourceReferenceId))
        .where(and(eq(physicalGoalVersions.personId, personId),
          eq(physicalGoalVersions.source, "manual"), eq(physicalGoalVersions.dedupeKey, input.dedupeKey),
          eq(sourceReferences.externalSystem, mcpGoalSource)))
        .limit(1);
      if (previous) {
        const savedVersion = await this.hydrateVersion(previous, transaction);
        if (previous.sourceReference.externalRecordId !== input.sourceReference.externalRecordId ||
          savedVersion.intent !== input.intent || savedVersion.effectiveFrom !== input.effectiveFrom ||
          savedVersion.targetDate !== input.targetDate ||
          !isDeepStrictEqual(criterionValues(savedVersion.criteria), criterionValues(input.criteria))) {
          throw new PhysicalGoalCommandConflict("idempotency_key_reused");
        }
        const goal = await this.lockGoal(transaction, personId, previous.version.goalId);
        return {
          outcome: "replayed",
          savedVersion,
          goal: await this.hydrateGoal(goal, transaction)
        };
      }

      let goal: PhysicalGoalRow;
      let versionNumber = 1;
      if (request.action === "create") {
        const [created] = await transaction.insert(physicalGoals)
          .values({ personId, source: "manual", dedupeKey: input.dedupeKey })
          .onConflictDoNothing().returning();
        if (!created) throw new PhysicalGoalCommandConflict("idempotency_key_reused");
        goal = created;
      } else {
        goal = await this.lockGoal(transaction, personId, request.id);
        if (goal.lockVersion !== request.expectedLockVersion) throw new PhysicalGoalCommandConflict("stale_goal");
        if (goal.status === "completed" || goal.status === "cancelled") throw new PhysicalGoalCommandConflict("terminal_goal");
        versionNumber = await this.nextVersionNumber(transaction, goal.id);
      }
      const { row: source } = await ensureSourceReference(transaction, personId, input.sourceReference);
      const version = await this.insertVersion(transaction, goal, versionNumber, input, source.id);
      const active = await this.activateVersion(transaction, goal, version.id);
      if (!active.currentVersion) throw new Error("Committed goal version could not be read");
      return { outcome: "saved", savedVersion: active.currentVersion, goal: active };
    });
  }

  /** {@inheritDoc PhysicalGoalStore.transitionConfirmed} */
  public transitionConfirmed(personId: string, input: TransitionConfirmedPhysicalGoal): Promise<TransitionedConfirmedPhysicalGoal> {
    return this.transitionTerminal(personId, input.id, input, input.action === "complete" ? "completed" : "cancelled", true);
  }

  public create(
    personId: string,
    input: CreatePhysicalGoal
  ): Promise<CreatePhysicalGoalResult> {
    rejectReservedGoalSource(input);
    validatePhysicalGoalVersionInput(input);
    return this.database.db.transaction(async (transaction) => {
      const sourceReference = await ensureSourceReference(
        transaction,
        personId,
        input.sourceReference
      );
      const insertedGoals = await transaction
        .insert(physicalGoals)
        .values({
          personId,
          source: input.sourceReference.channel,
          dedupeKey: input.dedupeKey
        })
        .onConflictDoNothing()
        .returning();
      if (!insertedGoals[0]) {
        await discardUnusedSourceReference(transaction, sourceReference);
        const existing = await transaction.query.physicalGoals.findFirst({
          where: and(
            eq(physicalGoals.personId, personId),
            eq(physicalGoals.source, input.sourceReference.channel),
            eq(physicalGoals.dedupeKey, input.dedupeKey)
          )
        });
        if (!existing) {
          throw new Error("PhysicalGoal conflict did not resolve");
        }
        return {
          created: false,
          goal: await this.hydrateGoal(existing, transaction)
        };
      }

      await this.insertVersion(
        transaction,
        insertedGoals[0],
        1,
        input,
        sourceReference.row.id
      );
      return {
        created: true,
        goal: await this.hydrateGoal(insertedGoals[0], transaction)
      };
    });
  }

  public addVersion(
    personId: string,
    id: string,
    input: CreatePhysicalGoalVersion
  ): Promise<CreatePhysicalGoalResult> {
    rejectReservedGoalSource(input);
    validatePhysicalGoalVersionInput(input);
    return this.database.db.transaction(async (transaction) => {
      const goal = await this.lockGoal(transaction, personId, id);
      if (goal.status === "completed" || goal.status === "cancelled") {
        throw new ConflictError(
          "A terminal PhysicalGoal cannot receive a new version"
        );
      }
      const existing =
        await transaction.query.physicalGoalVersions.findFirst({
          where: and(
            eq(physicalGoalVersions.goalId, id),
            eq(
              physicalGoalVersions.source,
              input.sourceReference.channel
            ),
            eq(physicalGoalVersions.dedupeKey, input.dedupeKey)
          )
        });
      if (existing) {
        return {
          created: false,
          goal: await this.hydrateGoal(goal, transaction)
        };
      }

      const sourceReference = await ensureSourceReference(
        transaction,
        personId,
        input.sourceReference
      );
      await this.insertVersion(
        transaction,
        goal,
        await this.nextVersionNumber(transaction, goal.id),
        input,
        sourceReference.row.id
      );
      return {
        created: true,
        goal: await this.hydrateGoal(goal, transaction)
      };
    });
  }

  public activate(
    personId: string,
    id: string,
    version: number,
    input: PhysicalGoalTransition
  ): Promise<PhysicalGoal> {
    return this.database.db.transaction(async (transaction) => {
      const goal = await this.lockGoal(transaction, personId, id);
      this.assertLockVersion(goal, input.expectedLockVersion);
      if (goal.status === "completed" || goal.status === "cancelled") {
        throw new ConflictError(
          "A terminal PhysicalGoal cannot be activated"
        );
      }
      const selected =
        await transaction.query.physicalGoalVersions.findFirst({
          where: and(
            eq(physicalGoalVersions.goalId, id),
            eq(physicalGoalVersions.personId, personId),
            eq(physicalGoalVersions.version, version)
          )
        });
      if (!selected) {
        throw new NotFoundError("PhysicalGoalVersion was not found");
      }
      return this.activateVersion(transaction, goal, selected.id);
    });
  }

  private async activateVersion(
    transaction: DatabaseTransaction,
    goal: PhysicalGoalRow,
    versionId: string
  ): Promise<PhysicalGoal> {
    const [updated] = await transaction
      .update(physicalGoals)
      .set({
        status: "active",
        currentVersionId: versionId,
        activatedAt: new Date(),
        lockVersion: goal.lockVersion + 1
      })
      .where(and(
        eq(physicalGoals.id, goal.id),
        eq(physicalGoals.personId, goal.personId),
        eq(physicalGoals.lockVersion, goal.lockVersion)
      ))
      .returning();
    if (!updated) throw new ConflictError("PhysicalGoal changed concurrently");
    return this.hydrateGoal(updated, transaction);
  }

  public complete(
    personId: string,
    id: string,
    input: PhysicalGoalTransition
  ): Promise<PhysicalGoal> {
    return this.transitionTerminal(personId, id, input, "completed").then(result => result.goal);
  }

  public cancel(
    personId: string,
    id: string,
    input: PhysicalGoalTransition
  ): Promise<PhysicalGoal> {
    return this.transitionTerminal(personId, id, input, "cancelled").then(result => result.goal);
  }

  public async findById(
    personId: string,
    id: string
  ): Promise<PhysicalGoal | null> {
    const goal = await this.database.db.query.physicalGoals.findFirst({
      where: and(
        eq(physicalGoals.id, id),
        eq(physicalGoals.personId, personId)
      )
    });
    return goal ? this.hydrateGoal(goal, this.database.db) : null;
  }

  public async history(
    personId: string,
    id: string
  ): Promise<PhysicalGoalHistory | null> {
    const goal = await this.database.db.query.physicalGoals.findFirst({
      where: and(
        eq(physicalGoals.id, id),
        eq(physicalGoals.personId, personId)
      )
    });
    if (!goal) {
      return null;
    }
    const joined = await this.findVersions(this.database.db, goal.id);
    const versions = await Promise.all(
      joined.map((version) =>
        this.hydrateVersion(version, this.database.db)
      )
    );
    return {
      goal: await this.hydrateGoal(goal, this.database.db),
      versions
    };
  }

  public async list(
    personId: string,
    status?: ListPhysicalGoalsQuery["status"]
  ): Promise<PhysicalGoalList> {
    const rows = await this.database.db.query.physicalGoals.findMany({
      where: and(
        eq(physicalGoals.personId, personId),
        status ? eq(physicalGoals.status, status) : undefined
      ),
      orderBy: [desc(physicalGoals.createdAt), desc(physicalGoals.id)]
    });
    return {
      items: await Promise.all(
        rows.map((row) => this.hydrateGoal(row, this.database.db))
      )
    };
  }

  private async transitionTerminal(
    personId: string,
    id: string,
    input: PhysicalGoalTransition,
    status: "completed" | "cancelled",
    confirmExisting = false
  ): Promise<TransitionedConfirmedPhysicalGoal> {
    return this.database.db.transaction(async (transaction) => {
      const goal = await this.lockGoal(transaction, personId, id);
      if (confirmExisting && goal.status === status && goal.lockVersion === input.expectedLockVersion + 1) {
        return { outcome: "already_in_state", goal: await this.hydrateGoal(goal, transaction) };
      }
      if (confirmExisting && goal.lockVersion !== input.expectedLockVersion) throw new PhysicalGoalCommandConflict("stale_goal");
      this.assertLockVersion(goal, input.expectedLockVersion);
      if (goal.status === "completed" || goal.status === "cancelled") {
        if (confirmExisting) throw new PhysicalGoalCommandConflict("terminal_goal");
        throw new ConflictError("PhysicalGoal is already terminal");
      }
      if (status === "completed" && goal.status !== "active") {
        if (confirmExisting) throw new PhysicalGoalCommandConflict("goal_not_active");
        throw new ConflictError(
          "Only an active PhysicalGoal can be completed"
        );
      }
      const now = new Date();
      const updated = await transaction
        .update(physicalGoals)
        .set({
          status,
          completedAt: status === "completed" ? now : null,
          cancelledAt: status === "cancelled" ? now : null,
          lockVersion: goal.lockVersion + 1
        })
        .where(
          and(
            eq(physicalGoals.id, id),
            eq(physicalGoals.lockVersion, goal.lockVersion)
          )
        )
        .returning();
      if (!updated[0]) {
        throw new ConflictError("PhysicalGoal changed concurrently");
      }
      return { outcome: "transitioned", goal: await this.hydrateGoal(updated[0], transaction) };
    });
  }

  private async lockGoal(
    transaction: DatabaseTransaction,
    personId: string,
    id: string
  ): Promise<PhysicalGoalRow> {
    await transaction.execute(
      sql`select id from ${physicalGoals}
          where ${physicalGoals.id} = ${id}
            and ${physicalGoals.personId} = ${personId}
          for update`
    );
    const goal = await transaction.query.physicalGoals.findFirst({
      where: and(
        eq(physicalGoals.id, id),
        eq(physicalGoals.personId, personId)
      )
    });
    if (!goal) {
      throw new NotFoundError("PhysicalGoal was not found");
    }
    return goal;
  }

  private assertLockVersion(
    goal: PhysicalGoalRow,
    expected: number
  ): void {
    if (goal.lockVersion !== expected) {
      throw new ConflictError("PhysicalGoal changed concurrently");
    }
  }

  private async nextVersionNumber(transaction: DatabaseTransaction, goalId: string): Promise<number> {
    const [existing] = await transaction.select({ version: max(physicalGoalVersions.version) })
      .from(physicalGoalVersions).where(eq(physicalGoalVersions.goalId, goalId));
    return (existing?.version ?? 0) + 1;
  }

  private async insertVersion(
    transaction: DatabaseTransaction,
    goal: PhysicalGoalRow,
    version: number,
    input: CreatePhysicalGoal | CreatePhysicalGoalVersion,
    sourceReferenceId: string
  ): Promise<PhysicalGoalVersionRow> {
    const inserted = await transaction
      .insert(physicalGoalVersions)
      .values({
        goalId: goal.id,
        personId: goal.personId,
        version,
        intent: input.intent,
        effectiveFrom: input.effectiveFrom,
        targetDate: input.targetDate,
        source: input.sourceReference.channel,
        sourceReferenceId,
        dedupeKey: input.dedupeKey
      })
      .returning();
    if (!inserted[0]) {
      throw new Error("PhysicalGoalVersion insert did not return a row");
    }
    if (input.criteria.length > 0) {
      await transaction.insert(physicalGoalCriteria).values(
        input.criteria.map((criterion, index) => ({
          goalVersionId: inserted[0]!.id,
          position: index + 1,
          metric: criterion.metric,
          mode: criterion.mode,
          direction: criterion.direction,
          targetValue:
            criterion.targetValue === null
              ? null
              : criterion.targetValue.toFixed(3),
          minimumValue:
            criterion.minimumValue === null
              ? null
              : criterion.minimumValue.toFixed(3),
          maximumValue:
            criterion.maximumValue === null
              ? null
              : criterion.maximumValue.toFixed(3),
          unit: criterion.unit
        }))
      );
    }
    return inserted[0];
  }

  private async hydrateGoal(
    goal: PhysicalGoalRow,
    query: DatabaseContext["db"]
  ): Promise<PhysicalGoal> {
    const versions = await this.findVersions(query, goal.id);
    if (!versions[0]) {
      throw new Error("PhysicalGoal has no version");
    }
    const serialized = await Promise.all(
      versions.map((version) => this.hydrateVersion(version, query))
    );
    const latest = serialized.at(-1);
    if (!latest) {
      throw new Error("PhysicalGoal has no latest version");
    }
    const current =
      serialized.find(
        (version) => version.id === goal.currentVersionId
      ) ?? null;
    return toPhysicalGoal(goal, current, latest);
  }

  private async findVersions(
    query: DatabaseContext["db"],
    goalId: string
  ): Promise<JoinedVersion[]> {
    return query
      .select({
        version: physicalGoalVersions,
        sourceReference: sourceReferences
      })
      .from(physicalGoalVersions)
      .innerJoin(
        sourceReferences,
        eq(
          physicalGoalVersions.sourceReferenceId,
          sourceReferences.id
        )
      )
      .where(eq(physicalGoalVersions.goalId, goalId))
      .orderBy(asc(physicalGoalVersions.version));
  }

  private async hydrateVersion(
    joined: JoinedVersion,
    query: DatabaseContext["db"]
  ): Promise<PhysicalGoalVersion> {
    const criteria = await query
      .select()
      .from(physicalGoalCriteria)
      .where(
        eq(physicalGoalCriteria.goalVersionId, joined.version.id)
      )
      .orderBy(asc(physicalGoalCriteria.position));
    return toPhysicalGoalVersion(
      joined.version,
      criteria,
      joined.sourceReference
    );
  }
}
