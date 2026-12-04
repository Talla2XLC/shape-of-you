import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer
} from "@testcontainers/postgresql";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";

import { createDatabase } from "../src/database/context.js";
import { runMigrations } from "../src/database/migrate.js";
import { FITNESS_TRACKER_SPREADSHEET_ID } from "../src/import/fitness-tracker-sheets-reader.js";
import { PostgresBodyTargetReader } from "../src/import/postgres-body-target-reader.js";
import { personAccessGrants, users } from "../src/database/schema.js";
import {
  IdentityAccessProvisioningConflictError,
  IdentityAccessProvisioningRepository
} from "../src/storage/identity-access-provisioning-repository.js";
import { IdentitySubjectMappingRepository } from "../src/storage/identity-subject-mapping-repository.js";
import { RecoveryRepository } from "../src/storage/recovery-repository.js";

interface MigrationJournalEntry {
  readonly idx: number;
  readonly tag: string;
  readonly when: number;
}

interface MigrationJournal {
  readonly dialect: string;
  readonly entries: readonly MigrationJournalEntry[];
  readonly version: string;
}

interface AppliedMigration {
  readonly created_at: string;
  readonly hash: string;
}

let container: StartedPostgreSqlContainer;
let priorMigrationsFolder: string;
let expectedMigrations: AppliedMigration[];

const migrationsFolder = new URL("../drizzle/", import.meta.url);
const journal = JSON.parse(
  await readFile(new URL("meta/_journal.json", migrationsFolder), "utf8")
) as MigrationJournal;
const syntheticPersonId = "00000000-0000-4000-8000-000000000001";
const task0063EvidenceIds = [
  "TASK-0063:body:correct",
  "TASK-0063:body:record",
  "TASK-0063:meal:correct",
  "TASK-0063:meal:record",
  "TASK-0063:note:correct",
  "TASK-0063:note:record",
  "TASK-0063:recovery:correct",
  "TASK-0063:recovery:record",
  "TASK-0063:weight:correct",
  "TASK-0063:weight:record",
  "TASK-0063:workout:correct:v2",
  "TASK-0063:workout:record:v2"
] as const;

function databaseUrl(databaseName: string): string {
  const url = new URL(container.getConnectionUri());
  url.pathname = `/${databaseName}`;
  return url.toString();
}

function databaseConfig(url: string) {
  return {
    NODE_ENV: "test" as const,
    HOST: "127.0.0.1",
    PORT: 3_000,
    DATABASE_URL: url,
    LOG_LEVEL: "silent" as const,
    PERSON_CONTEXT_MODE: "synthetic" as const,
    SYNTHETIC_PERSON_ID: syntheticPersonId,
    SHUTDOWN_TIMEOUT_MS: 1_000
  };
}

async function appliedMigrations(url: string): Promise<AppliedMigration[]> {
  const pool = new Pool({ connectionString: url });
  try {
    const result = await pool.query<AppliedMigration>(
      `select hash, created_at::text
         from drizzle.__drizzle_migrations
        order by created_at`
    );
    return result.rows;
  } finally {
    await pool.end();
  }
}

beforeAll(async () => {
  process.env.PERSON_CONTEXT_MODE = "synthetic";
  process.env.SYNTHETIC_PERSON_ID = syntheticPersonId;
  container = await new PostgreSqlContainer("postgres:17-alpine")
    .withDatabase("shape_of_you_migrations_clean")
    .withUsername("shape_of_you")
    .withPassword("shape_of_you")
    .start();
  expectedMigrations = await Promise.all(
    journal.entries.map(async (entry) => {
      const contents = await readFile(
        new URL(`${entry.tag}.sql`, migrationsFolder),
        "utf8"
      );
      return {
        created_at: String(entry.when),
        hash: createHash("sha256").update(contents).digest("hex")
      };
    })
  );
  priorMigrationsFolder = await mkdtemp(
    path.join(tmpdir(), "shape-of-you-migration-prefix-")
  );
  await mkdir(path.join(priorMigrationsFolder, "meta"));
  for (const entry of journal.entries) {
    await cp(
      new URL(`${entry.tag}.sql`, migrationsFolder),
      path.join(priorMigrationsFolder, `${entry.tag}.sql`)
    );
  }
}, 120_000);

afterAll(async () => {
  await container?.stop();
  if (priorMigrationsFolder) {
    await rm(priorMigrationsFolder, { force: true, recursive: true });
  }
});

describe("API migration chain", () => {
  it("keeps every generated PostgreSQL identifier within 63 bytes", async () => {
    const overlongIdentifiers: string[] = [];

    for (const entry of journal.entries) {
      const contents = await readFile(
        new URL(`${entry.tag}.sql`, migrationsFolder),
        "utf8"
      );
      for (const match of contents.matchAll(/"((?:""|[^"])*)"/g)) {
        const identifier = match[1]!.replaceAll('""', '"');
        const byteLength = Buffer.byteLength(identifier, "utf8");
        if (byteLength > 63) {
          overlongIdentifiers.push(
            `${entry.tag}: ${byteLength} ${identifier}`
          );
        }
      }
    }

    expect(overlongIdentifiers).toEqual([]);
  });

  it("keeps legacy Recovery delivery generations fail-closed until a worker confirms them", async () => {
    const migration = await readFile(
      new URL("20260919112031_task0120_consent_scoped_recovery_delivery.sql", migrationsFolder),
      "utf8"
    );

    expect(migration).toContain('ADD COLUMN "consent_id" uuid');
    expect(migration).toContain('ADD COLUMN "confirmed_consent_id" uuid');
    expect(migration).toContain('ADD COLUMN "confirmed_delivery_id" uuid');
    expect(migration).toContain('integration_recovery_fact_delivery_fk');
    expect(migration).not.toContain('ADD CONSTRAINT "integration_inbox_delivery_uq"');
    expect(migration).not.toMatch(/update\s+"?integration_(?:inbox|recovery_facts)/iu);
    expect(migration).not.toMatch(/(?:consent_id|confirmed_consent_id|confirmed_delivery_id)"?\s+uuid\s+(?:default|not null)/iu);
  });

  it("applies the full journal cleanly and idempotently", async () => {
    const url = container.getConnectionUri();

    await runMigrations(url);
    expect(await appliedMigrations(url)).toEqual(expectedMigrations);

    await runMigrations(url);
    expect(await appliedMigrations(url)).toEqual(expectedMigrations);

    const database = createDatabase(databaseConfig(url));
    const userId = "00000000-0000-4000-8000-000000000101";
    try {
      await database.db.insert(users).values({ id: userId });
      await database.db.insert(personAccessGrants).values({
        personId: syntheticPersonId,
        userId,
        role: "owner"
      });
      const mappings = new IdentitySubjectMappingRepository(database);
      await expect(
        mappings.bind("https://identity.example.test", "account-1", userId)
      ).resolves.toBe("created");
      await expect(
        mappings.bind("https://identity.example.test", "account-1", userId)
      ).resolves.toBe("existing");
      await expect(
        mappings.resolveAuthorizedPersons(
          "https://identity.example.test",
          "account-1"
        )
      ).resolves.toEqual([{ personId: syntheticPersonId, roles: ["owner"] }]);
      await database.db
        .update(personAccessGrants)
        .set({ status: "revoked", revokedAt: new Date() })
        .where(eq(personAccessGrants.userId, userId));
      await expect(
        mappings.resolveAuthorizedPersons(
          "https://identity.example.test",
          "account-1"
        )
      ).resolves.toEqual([]);
    } finally {
      await database.pool.end();
    }
  });

  it("provisions one complete Identity access shape idempotently", async () => {
    const database = createDatabase(databaseConfig(container.getConnectionUri()));
    const repository = new IdentityAccessProvisioningRepository(database);
    const mappings = new IdentitySubjectMappingRepository(database);
    const issuer = "https://identity.provisioning.example.test";
    const subject = "provisioning-subject";
    let userId: string | undefined;
    let personId: string | undefined;
    try {
      const created = await repository.provisionOwnerAccess(issuer, subject);
      userId = created.userId;
      personId = created.personId;
      expect(created.status).toBe("created");
      await expect(repository.provisionOwnerAccess(issuer, subject)).resolves.toEqual({
        personId,
        status: "existing",
        userId
      });
      await expect(
        mappings.resolveAuthorizedPersons(issuer, subject)
      ).resolves.toEqual([{ personId, roles: ["owner"] }]);

      const rows = await database.pool.query<{
        grant_count: string;
        mapping_count: string;
        person_count: string;
        user_count: string;
      }>(
        `select
           (select count(*)::text from users where id = $1) as user_count,
           (select count(*)::text from persons where id = $2 and kind = 'real') as person_count,
           (select count(*)::text from person_access_grants where user_id = $1 and status = 'active') as grant_count,
           (select count(*)::text from identity_subject_mappings where issuer = $3 and subject = $4) as mapping_count`,
        [userId, personId, issuer, subject]
      );
      expect(rows.rows[0]).toEqual({
        grant_count: "1",
        mapping_count: "1",
        person_count: "1",
        user_count: "1"
      });
    } finally {
      if (userId && personId) {
        await database.pool.query(
          "delete from identity_subject_mappings where issuer = $1 and subject = $2",
          [issuer, subject]
        );
        await database.pool.query("delete from person_access_grants where user_id = $1", [
          userId
        ]);
        await database.pool.query("delete from persons where id = $1", [personId]);
        await database.pool.query("delete from users where id = $1", [userId]);
      }
      await database.pool.end();
    }
  });

  it("ensures concurrent subjects share the sole real Person without implicit restore", async () => {
    const database = createDatabase(databaseConfig(container.getConnectionUri()));
    const repository = new IdentityAccessProvisioningRepository(database);
    const mappings = new IdentitySubjectMappingRepository(database);
    const issuer = "https://identity.sole-person.example.test";
    const subjects = ["sole-person-subject-1", "sole-person-subject-2"] as const;
    const userIds: string[] = [];
    let personId: string | undefined;
    try {
      const results = await Promise.all(
        subjects.map((subject) =>
          repository.ensureSolePersonOwnerAccess(issuer, subject)
        )
      );
      expect(results.map((result) => result.status).sort()).toEqual([
        "created",
        "linked"
      ]);
      expect(new Set(results.map((result) => result.personId)).size).toBe(1);
      expect(new Set(results.map((result) => result.userId)).size).toBe(2);
      personId = results[0]!.personId;
      userIds.push(...results.map((result) => result.userId));

      for (const subject of subjects) {
        await expect(repository.inspectOwnerAccess(issuer, subject)).resolves.toEqual({
          status: "active"
        });
        await expect(
          mappings.resolveAuthorizedPersons(issuer, subject)
        ).resolves.toEqual([{ personId, roles: ["owner"] }]);
      }
      await expect(
        repository.ensureSolePersonOwnerAccess(issuer, subjects[0])
      ).resolves.toMatchObject({ personId, status: "existing" });

      await repository.revokeOwnerAccess(issuer, subjects[0]);
      await expect(repository.inspectOwnerAccess(issuer, subjects[0])).resolves.toEqual({
        status: "revoked"
      });
      await expect(
        repository.ensureSolePersonOwnerAccess(issuer, subjects[0])
      ).rejects.toBeInstanceOf(IdentityAccessProvisioningConflictError);
      await repository.restoreOwnerAccess(issuer, subjects[0]);
      await expect(repository.inspectOwnerAccess(issuer, subjects[0])).resolves.toEqual({
        status: "active"
      });
      await expect(repository.inspectOwnerAccess(issuer, "unknown-subject")).resolves.toEqual({
        status: "unbound"
      });
    } finally {
      await database.pool.query(
        "delete from identity_subject_mappings where issuer = $1",
        [issuer]
      );
      if (userIds.length > 0) {
        await database.pool.query(
          "delete from person_access_grants where user_id = any($1::uuid[])",
          [userIds]
        );
        await database.pool.query("delete from users where id = any($1::uuid[])", [
          userIds
        ]);
      }
      if (personId) {
        await database.pool.query("delete from persons where id = $1", [personId]);
      }
      await database.pool.end();
    }
  });

  it("rejects sole-Person ensure when real Person state is archived or ambiguous", async () => {
    const database = createDatabase(databaseConfig(container.getConnectionUri()));
    const repository = new IdentityAccessProvisioningRepository(database);
    const issuer = "https://identity.sole-person-conflict.example.test";
    const archivedPersonId = "00000000-0000-4000-8000-000000000451";
    const secondPersonId = "00000000-0000-4000-8000-000000000452";
    try {
      await database.pool.query(
        "insert into persons (id, kind, status) values ($1, 'real', 'archived')",
        [archivedPersonId]
      );
      await expect(
        repository.ensureSolePersonOwnerAccess(issuer, "archived-subject")
      ).rejects.toBeInstanceOf(IdentityAccessProvisioningConflictError);
      await database.pool.query("update persons set status = 'active' where id = $1", [
        archivedPersonId
      ]);
      await database.pool.query(
        "insert into persons (id, kind, status) values ($1, 'real', 'active')",
        [secondPersonId]
      );
      await expect(
        repository.ensureSolePersonOwnerAccess(issuer, "ambiguous-subject")
      ).rejects.toBeInstanceOf(IdentityAccessProvisioningConflictError);
      await expect(repository.inspectOwnerAccess(issuer, "ambiguous-subject")).resolves.toEqual({
        status: "unbound"
      });
    } finally {
      await database.pool.query("delete from persons where id = any($1::uuid[])", [
        [archivedPersonId, secondPersonId]
      ]);
      await database.pool.end();
    }
  });

  it("rejects partial and ambiguous Identity access without repairing it", async () => {
    const database = createDatabase(databaseConfig(container.getConnectionUri()));
    const repository = new IdentityAccessProvisioningRepository(database);
    const mappings = new IdentitySubjectMappingRepository(database);
    const issuer = "https://identity.conflict.example.test";
    const subject = "partial-subject";
    const userId = "00000000-0000-4000-8000-000000000301";
    try {
      await database.db.insert(users).values({ id: userId });
      await mappings.bind(issuer, subject, userId);

      await expect(repository.provisionOwnerAccess(issuer, subject)).rejects.toBeInstanceOf(
        IdentityAccessProvisioningConflictError
      );
      const state = await database.pool.query<{
        grant_count: string;
        mapping_count: string;
        person_count: string;
      }>(
        `select
           (select count(*)::text from person_access_grants where user_id = $1) as grant_count,
           (select count(*)::text from identity_subject_mappings where issuer = $2 and subject = $3) as mapping_count,
           (select count(*)::text from persons p join person_access_grants g on g.person_id = p.id where g.user_id = $1) as person_count`,
        [userId, issuer, subject]
      );
      expect(state.rows[0]).toEqual({
        grant_count: "0",
        mapping_count: "1",
        person_count: "0"
      });
    } finally {
      await database.pool.query(
        "delete from identity_subject_mappings where issuer = $1 and subject = $2",
        [issuer, subject]
      );
      await database.pool.query("delete from users where id = $1", [userId]);
      await database.pool.end();
    }
  });

  it("revokes and restores Identity access idempotently with append-only history", async () => {
    const database = createDatabase(databaseConfig(container.getConnectionUri()));
    const repository = new IdentityAccessProvisioningRepository(database);
    const mappings = new IdentitySubjectMappingRepository(database);
    const issuer = "https://identity.lifecycle.example.test";
    const subject = "lifecycle-subject";
    let userId: string | undefined;
    let personId: string | undefined;
    try {
      const provisioned = await repository.provisionOwnerAccess(issuer, subject);
      userId = provisioned.userId;
      personId = provisioned.personId;

      const revokeResults = await Promise.all([
        repository.revokeOwnerAccess(issuer, subject),
        repository.revokeOwnerAccess(issuer, subject)
      ]);
      expect(revokeResults.map((result) => result.status).sort()).toEqual([
        "existing",
        "revoked"
      ]);
      expect(new Set(revokeResults.map((result) => result.grantId)).size).toBe(1);
      const revokedGrantId = revokeResults[0]!.grantId;
      await expect(
        mappings.resolveAuthorizedPersons(issuer, subject)
      ).resolves.toEqual([]);

      const restoreResults = await Promise.all([
        repository.restoreOwnerAccess(issuer, subject),
        repository.restoreOwnerAccess(issuer, subject)
      ]);
      expect(restoreResults.map((result) => result.status).sort()).toEqual([
        "existing",
        "restored"
      ]);
      expect(new Set(restoreResults.map((result) => result.grantId)).size).toBe(1);
      const restored = restoreResults[0]!;
      expect(restored).toMatchObject({
        personId,
        userId
      });
      expect(restored.grantId).not.toBe(revokedGrantId);
      await expect(
        mappings.resolveAuthorizedPersons(issuer, subject)
      ).resolves.toEqual([{ personId, roles: ["owner"] }]);

      const rows = await database.pool.query<{
        active_count: string;
        grant_count: string;
        revoked_count: string;
      }>(
        `select count(*)::text as grant_count,
                count(*) filter (where status = 'active')::text as active_count,
                count(*) filter (where status = 'revoked')::text as revoked_count
           from person_access_grants
          where user_id = $1`,
        [userId]
      );
      expect(rows.rows[0]).toEqual({
        active_count: "1",
        grant_count: "2",
        revoked_count: "1"
      });
    } finally {
      if (userId && personId) {
        await database.pool.query(
          "delete from identity_subject_mappings where issuer = $1 and subject = $2",
          [issuer, subject]
        );
        await database.pool.query(
          "delete from person_access_grants where user_id = $1",
          [userId]
        );
        await database.pool.query("delete from persons where id = $1", [personId]);
        await database.pool.query("delete from users where id = $1", [userId]);
      }
      await database.pool.end();
    }
  });

  it("rejects unsafe Identity access lifecycle states without mutation", async () => {
    const database = createDatabase(databaseConfig(container.getConnectionUri()));
    const repository = new IdentityAccessProvisioningRepository(database);
    const issuer = "https://identity.lifecycle-conflict.example.test";
    const subject = "lifecycle-conflict-subject";
    let userId: string | undefined;
    let personId: string | undefined;
    try {
      await expect(
        repository.revokeOwnerAccess(issuer, subject)
      ).rejects.toBeInstanceOf(IdentityAccessProvisioningConflictError);
      await expect(
        repository.restoreOwnerAccess(issuer, subject)
      ).rejects.toBeInstanceOf(IdentityAccessProvisioningConflictError);

      const provisioned = await repository.provisionOwnerAccess(issuer, subject);
      userId = provisioned.userId;
      personId = provisioned.personId;
      await database.pool.query(
        `insert into person_access_grants
           (person_id, user_id, role, status)
         values ($1, $2, 'viewer', 'active')`,
        [personId, userId]
      );
      await expect(
        repository.revokeOwnerAccess(issuer, subject)
      ).rejects.toBeInstanceOf(IdentityAccessProvisioningConflictError);
      const activeBeforeCleanup = await database.pool.query<{ count: string }>(
        `select count(*)::text as count
           from person_access_grants
          where user_id = $1 and status = 'active'`,
        [userId]
      );
      expect(activeBeforeCleanup.rows[0]?.count).toBe("2");

      await database.pool.query(
        "delete from person_access_grants where user_id = $1 and role = 'viewer'",
        [userId]
      );
      await repository.revokeOwnerAccess(issuer, subject);
      await database.pool.query(
        "update persons set status = 'archived' where id = $1",
        [personId]
      );
      await expect(
        repository.restoreOwnerAccess(issuer, subject)
      ).rejects.toBeInstanceOf(IdentityAccessProvisioningConflictError);
      const activeAfterConflict = await database.pool.query<{ count: string }>(
        `select count(*)::text as count
           from person_access_grants
          where user_id = $1 and status = 'active'`,
        [userId]
      );
      expect(activeAfterConflict.rows[0]?.count).toBe("0");
    } finally {
      if (userId && personId) {
        await database.pool.query(
          "delete from identity_subject_mappings where issuer = $1 and subject = $2",
          [issuer, subject]
        );
        await database.pool.query(
          "delete from person_access_grants where user_id = $1",
          [userId]
        );
        await database.pool.query("delete from persons where id = $1", [personId]);
        await database.pool.query("delete from users where id = $1", [userId]);
      }
      await database.pool.end();
    }
  });

  it.each(journal.entries.slice(0, -1).map((entry, index) => ({
    prefixLength: index + 1,
    tag: entry.tag
  })))("upgrades journal prefix $prefixLength ($tag) through the production runner", async ({ prefixLength }) => {
    const adminPool = new Pool({ connectionString: container.getConnectionUri() });
    try {
      const databaseName = `shape_of_you_migration_prefix_${prefixLength}`;
      await adminPool.query(`create database ${databaseName}`);
      const url = databaseUrl(databaseName);
      const prefixJournal: MigrationJournal = {
        ...journal,
        entries: journal.entries.slice(0, prefixLength)
      };
      await writeFile(
        path.join(priorMigrationsFolder, "meta", "_journal.json"),
        JSON.stringify(prefixJournal)
      );

      const prefixDatabase = createDatabase(databaseConfig(url));
      try {
        await migrate(prefixDatabase.db, {
          migrationsFolder: priorMigrationsFolder
        });
      } finally {
        await prefixDatabase.pool.end();
      }

      expect(await appliedMigrations(url)).toEqual(
        expectedMigrations.slice(0, prefixLength)
      );
      await runMigrations(url);
      expect(await appliedMigrations(url)).toEqual(expectedMigrations);
      await runMigrations(url);
      expect(await appliedMigrations(url)).toEqual(expectedMigrations);
    } finally {
      await adminPool.end();
    }
  });

  it("preserves existing Coaching rules and records the observed revision as the migration baseline", async () => {
    const databaseName = "shape_of_you_coaching_settings_upgrade";
    const adminPool = new Pool({ connectionString: container.getConnectionUri() });
    try {
      await adminPool.query(`create database ${databaseName}`);
    } finally {
      await adminPool.end();
    }

    const url = databaseUrl(databaseName);
    const migrationIndex = journal.entries.findIndex(entry => entry.tag === "20261204132846_coaching_settings");
    expect(migrationIndex).toBeGreaterThan(0);
    await writeFile(path.join(priorMigrationsFolder, "meta", "_journal.json"), JSON.stringify({
      ...journal, entries: journal.entries.slice(0, migrationIndex)
    }));
    const database = createDatabase(databaseConfig(url));
    try {
      await migrate(database.db, { migrationsFolder: priorMigrationsFolder });
      const personId = "00000000-0000-4000-8000-000000000731";
      await database.pool.query("insert into persons (id, kind, status) values ($1, 'real', 'active')", [personId]);
      await database.pool.query(
        `insert into adaptive_coaching_rules (person_id, revision, mode, strength_sessions_min, strength_sessions_max,
             moderate_aerobic_minutes_target, gradual_aerobic_build, preserve_program)
         values ($1, 7, 'adaptive', 2, 3, 150, true, true)`, [personId]
      );
      await runMigrations(url);
      const profile = await database.pool.query(
        "select revision, strength_sessions_min, strength_sessions_max, preferences from adaptive_coaching_rules where person_id = $1", [personId]
      );
      expect(profile.rows).toEqual([{ revision: 7, strength_sessions_min: 2, strength_sessions_max: 3, preferences: {} }]);
      const history = await database.pool.query(
        'select revision, source, "before", "after" from coaching_settings_journal where person_id = $1', [personId]
      );
      expect(history.rows).toEqual([{
        revision: 7, source: "migration", before: null,
        after: { revision: 7, adaptiveRules: { mode: "adaptive", strengthSessionsMin: 2, strengthSessionsMax: 3,
          moderateAerobicMinutesTarget: 150, gradualAerobicBuild: true, preserveProgram: true }, preferences: {} }
      }]);
      await expect(database.pool.query(
        "update adaptive_coaching_rules set revision = 8 where person_id = $1", [personId]
      )).rejects.toMatchObject({ constraint: "coach_settings_revision_has_journal" });
      await expect(database.pool.query(
        "update adaptive_coaching_rules set mode = null where person_id = $1", [personId]
      )).rejects.toMatchObject({ constraint: "adaptive_coaching_rules_complete_block" });
    } finally {
      await database.pool.end();
    }
  });

  it("backfills v1 daily evidence before Recovery erasure removes the legacy snapshot", async () => {
    const databaseName = "shape_of_you_daily_evidence_upgrade";
    const adminPool = new Pool({ connectionString: container.getConnectionUri() });
    await adminPool.query(`create database ${databaseName}`);
    await adminPool.end();
    const url = databaseUrl(databaseName);
    const prefixFolder = await mkdtemp(path.join(tmpdir(), "shape-of-you-daily-evidence-prefix-"));
    await mkdir(path.join(prefixFolder, "meta"));
    try {
      const migrationIndex = journal.entries.findIndex(
        ({ tag }) => tag === "20260917090235_bored_malice"
      );
      expect(migrationIndex).toBeGreaterThan(0);
      const prefixEntries = journal.entries.slice(0, migrationIndex);
      for (const entry of prefixEntries) {
        await cp(
          new URL(`${entry.tag}.sql`, migrationsFolder),
          path.join(prefixFolder, `${entry.tag}.sql`)
        );
      }
      await writeFile(
        path.join(prefixFolder, "meta", "_journal.json"),
        JSON.stringify({ ...journal, entries: prefixEntries })
      );

      const database = createDatabase(databaseConfig(url));
      await migrate(database.db, { migrationsFolder: prefixFolder });
      const personId = "00000000-0000-4000-8000-000000000711";
      const providerId = "00000000-0000-4000-8000-000000000712";
      const connectionId = "00000000-0000-4000-8000-000000000713";
      const consentId = "00000000-0000-4000-8000-000000000714";
      const integrationId = "00000000-0000-4000-8000-000000000715";
      const activityId = "00000000-0000-4000-8000-000000000716";
      const sourceId = "00000000-0000-4000-8000-000000000717";
      const observationId = "00000000-0000-4000-8000-000000000718";
      const assessmentPolicyId = "00000000-0000-4000-8000-000000000719";
      const assessmentPolicyVersionId = "00000000-0000-4000-8000-000000000720";
      const assessmentId = "00000000-0000-4000-8000-000000000721";
      const coachingPolicyId = "00000000-0000-4000-8000-000000000722";
      const coachingPolicyVersionId = "00000000-0000-4000-8000-000000000723";
      const recommendationId = "00000000-0000-4000-8000-000000000724";
      try {
        await database.pool.query("insert into persons (id) values ($1)", [personId]);
        await database.pool.query(
          "insert into recovery_providers (id, key, name) values ($1, 'legacy-upgrade', 'Legacy upgrade')",
          [providerId]
        );
        await database.pool.query(
          `insert into recovery_connections (id, person_id, provider_id, dedupe_key)
           values ($1, $2, $3, 'legacy-upgrade')`,
          [connectionId, personId, providerId]
        );
        await database.pool.query(
          `insert into recovery_consents
             (id, person_id, connection_id, purpose, retention_mode)
           values ($1, $2, $3, 'Legacy upgrade regression', 'indefinite')`,
          [consentId, personId, connectionId]
        );
        await database.pool.query(
          `insert into integration_connections
             (id, person_id, recovery_connection_id, consent_id, provider_key,
              external_user_id)
           values ($1, $2, $3, $4, 'intervals_icu', 'legacy-athlete')`,
          [integrationId, personId, connectionId, consentId]
        );
        await database.pool.query(
          `insert into integration_activity_facts
             (id, connection_id, person_id, provider_identity, normalized_checksum,
              occurred_at, local_date, timezone, name, duration_seconds,
              training_load, source_provider, garmin_attributed)
           values ($1, $2, $3, 'legacy-activity', $4, '2026-09-16T06:00:00Z',
              '2026-09-16', 'UTC', 'Legacy activity', 3600, 80,
              'intervals_icu', true)`,
          [activityId, integrationId, personId, "1".repeat(64)]
        );
        await database.pool.query(
          `insert into source_references
             (id, person_id, channel, contains_sensitive_data)
           values ($1, $2, 'account', true)`,
          [sourceId, personId]
        );
        await database.pool.query(
          `insert into recovery_observations
             (id, person_id, kind, observed_from, observed_until, local_date,
              timezone, quality, source, source_reference_id, connection_id,
              consent_id, dedupe_key)
           values ($1, $2, 'metric', '2026-09-16T05:00:00Z',
              '2026-09-16T05:00:00Z', '2026-09-16', 'UTC', 'reliable', 'account',
              $3, $4, $5, 'legacy-observation')`,
          [observationId, personId, sourceId, connectionId, consentId]
        );
        await database.pool.query(
          `insert into recovery_assessment_policies (id, key, name)
           values ($1, 'legacy-upgrade', 'Legacy upgrade')`,
          [assessmentPolicyId]
        );
        await database.pool.query(
          `insert into recovery_assessment_policy_versions
             (id, policy_id, version, effective_from, analysis_window_days,
              minimum_observations, sufficient_observations,
              insufficient_confidence_cap, poor_quality_confidence_cap,
              target_sleep_minutes, fatigue_weight, soreness_weight, stress_weight,
              low_energy_weight, low_sleep_quality_weight, sleep_deficit_weight,
              external_set_weight, bodyweight_set_weight, assisted_set_weight,
              moderate_risk_threshold, high_risk_threshold)
           values ($1, $2, 1, '2026-01-01T00:00:00Z', 7, 1, 2,
              0.5, 0.5, 480, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 4)`,
          [assessmentPolicyVersionId, assessmentPolicyId]
        );
        await database.pool.query(
          `insert into recovery_assessments
             (id, person_id, policy_version_id, as_of, window_start, window_end,
              local_date, timezone, readiness_score, risk_level, confidence,
              data_quality, hard_stop, evidence_checksum, calculation_snapshot,
              dedupe_key)
           values ($1, $2, $3, '2026-09-16T08:00:00Z', '2026-09-09T08:00:00Z',
              '2026-09-16T08:00:00Z', '2026-09-16', 'UTC', 70, 'low', 0.8,
              'sufficient', false, $4, '{}'::jsonb, 'legacy-assessment')`,
          [assessmentId, personId, assessmentPolicyVersionId, "2".repeat(64)]
        );
        await database.pool.query(
          `insert into recovery_assessment_observation_evidence
             (assessment_id, observation_id, person_id)
           values ($1, $2, $3)`,
          [assessmentId, observationId, personId]
        );
        await database.pool.query(
          `insert into coaching_policies (id, key, name)
           values ($1, 'daily-assessment', 'Daily assessment')`,
          [coachingPolicyId]
        );
        await database.pool.query(
          `insert into coaching_policy_versions
             (id, policy_id, version, effective_from, recommendation_ttl_minutes,
              minimum_confidence, high_risk_load_factor, repetition_reduction)
           values ($1, $2, 1, '2026-09-14T00:00:00Z', 1440, 0.5, 0.8, 1)`,
          [coachingPolicyVersionId, coachingPolicyId]
        );
        await database.pool.query(
          `insert into coaching_recommendations
             (id, person_id, kind, policy_version_id, as_of, expires_at,
              evidence_checksum, explanation, dedupe_key)
           values ($1, $2, 'daily_next_action', $3, '2026-09-16T08:00:00Z',
              '2026-09-17T08:00:00Z', $4, 'Legacy snapshot', 'legacy-daily')`,
          [recommendationId, personId, coachingPolicyVersionId, "3".repeat(64)]
        );
        await database.pool.query(
          `insert into coaching_daily_assessment_details
             (recommendation_id, person_id, local_date, timezone, status,
              confidence, policy_version, used_facts, missing_important_data,
              reasons, recommended_action, alternatives, limitations)
           values ($1, $2, '2026-09-16', 'UTC', 'caution', 0.7,
              'daily-assessment-v1', $3::jsonb, '{}'::text[], '{}'::text[],
              $4::jsonb, '[]'::jsonb, ARRAY['not_medical_advice'])`,
          [
            recommendationId,
            personId,
            JSON.stringify({
              recoveryObservationIds: [],
              recoveryAssessmentIds: [assessmentId],
              workoutSessionIds: [],
              externalActivityIds: [activityId],
              mealIds: [],
              weightMeasurementIds: [],
              activeTrainingProgramVersionId: null,
              coveragePolicyVersion: "profile-data-coverage-v1",
              coverageReadiness: {},
              summary: {}
            }),
            JSON.stringify({
              type: "recovery_first",
              text: "Keep the load conservative.",
              trainingProgramVersionId: null
            })
          ]
        );
      } finally {
        await database.pool.end();
      }

      await runMigrations(url);
      const upgraded = createDatabase(databaseConfig(url));
      try {
        const links = await upgraded.pool.query<{
          assessment_count: string;
          training_count: string;
        }>(
          `select
             (select count(*)::text from coaching_daily_assessment_assessment_evidence
               where recommendation_id = $1) as assessment_count,
             (select count(*)::text from coaching_daily_assessment_training_evidence
               where recommendation_id = $1) as training_count`,
          [recommendationId]
        );
        expect(links.rows[0]).toEqual({ assessment_count: "1", training_count: "1" });

        await new RecoveryRepository(upgraded).replayErasureMarker({
          id: "00000000-0000-4000-8000-000000000725",
          personId,
          connectionId,
          reason: "retention_expired",
          requestedAt: "2026-09-17T00:00:00.000Z"
        });
        const remaining = await upgraded.pool.query<{ count: string }>(
          "select count(*)::text as count from coaching_recommendations where id = $1",
          [recommendationId]
        );
        expect(remaining.rows[0]?.count).toBe("0");
      } finally {
        await upgraded.pool.end();
      }
    } finally {
      await rm(prefixFolder, { force: true, recursive: true });
    }
  }, 120_000);

  it("classifies only the exact TASK-0063 evidence set as operational", async () => {
    const databaseName = "shape_of_you_evidence_purpose_upgrade";
    const adminPool = new Pool({ connectionString: container.getConnectionUri() });
    await adminPool.query(`create database ${databaseName}`);
    await adminPool.end();
    const url = databaseUrl(databaseName);
    const prefixFolder = await mkdtemp(path.join(tmpdir(), "shape-of-you-evidence-prefix-"));
    await mkdir(path.join(prefixFolder, "meta"));
    try {
      const migrationIndex = journal.entries.findIndex(
        ({ tag }) => tag === "20260913195201_dusty_albert_cleary"
      );
      expect(migrationIndex).toBeGreaterThan(0);
      const prefixEntries = journal.entries.slice(0, migrationIndex);
      for (const entry of prefixEntries) {
        await cp(new URL(`${entry.tag}.sql`, migrationsFolder), path.join(prefixFolder, `${entry.tag}.sql`));
      }
      await writeFile(
        path.join(prefixFolder, "meta", "_journal.json"),
        JSON.stringify({ ...journal, entries: prefixEntries })
      );
      const database = createDatabase(databaseConfig(url));
      await migrate(database.db, { migrationsFolder: prefixFolder });
      const personId = "00000000-0000-4000-8000-000000000091";
      await database.pool.query("insert into persons (id) values ($1)", [personId]);
      await database.pool.query(
        `insert into source_references
           (person_id, channel, external_system, external_record_id)
         select $1, 'import', 'shape-of-you-staging-canary', marker
           from unnest($2::text[]) marker`,
        [personId, task0063EvidenceIds]
      );
      await database.pool.query(
        `insert into source_references
           (person_id, channel, external_system, external_record_id)
         values ($1, 'import', 'shape-of-you-staging-canary',
           'task-0068-confirmed-write-canary-20260827')`,
        [personId]
      );
      await database.pool.end();

      await runMigrations(url);
      const verification = new Pool({ connectionString: url });
      const purposes = await verification.query<{ evidence_purpose: string; count: string }>(
        `select evidence_purpose::text, count(*)::text count
           from source_references
          where person_id = $1
          group by evidence_purpose
          order by evidence_purpose`,
        [personId]
      );
      expect(purposes.rows).toEqual([
        { evidence_purpose: "operational_verification", count: "12" },
        { evidence_purpose: "person_context", count: "1" }
      ]);
      await verification.end();
    } finally {
      await rm(prefixFolder, { force: true, recursive: true });
    }
  }, 120_000);

  it.each([
    {
      caseName: "incomplete",
      databaseName: "shape_of_you_evidence_purpose_reject_partial",
      markers: [task0063EvidenceIds[0]]
    },
    {
      caseName: "extended",
      databaseName: "shape_of_you_evidence_purpose_reject_extended",
      markers: [...task0063EvidenceIds, "TASK-0063:unexpected"]
    }
  ])("rejects an $caseName TASK-0063 evidence set before reclassification", async ({
    databaseName,
    markers
  }) => {
    const adminPool = new Pool({ connectionString: container.getConnectionUri() });
    await adminPool.query(`create database ${databaseName}`);
    await adminPool.end();
    const url = databaseUrl(databaseName);
    const prefixFolder = await mkdtemp(path.join(tmpdir(), "shape-of-you-evidence-reject-prefix-"));
    await mkdir(path.join(prefixFolder, "meta"));
    try {
      const migrationIndex = journal.entries.findIndex(
        ({ tag }) => tag === "20260913195201_dusty_albert_cleary"
      );
      const prefixEntries = journal.entries.slice(0, migrationIndex);
      for (const entry of prefixEntries) {
        await cp(new URL(`${entry.tag}.sql`, migrationsFolder), path.join(prefixFolder, `${entry.tag}.sql`));
      }
      await writeFile(
        path.join(prefixFolder, "meta", "_journal.json"),
        JSON.stringify({ ...journal, entries: prefixEntries })
      );
      const database = createDatabase(databaseConfig(url));
      await migrate(database.db, { migrationsFolder: prefixFolder });
      const personId = "00000000-0000-4000-8000-000000000092";
      await database.pool.query("insert into persons (id) values ($1)", [personId]);
      await database.pool.query(
        `insert into source_references
           (person_id, channel, external_system, external_record_id)
         select $1, 'import', 'shape-of-you-staging-canary', marker
           from unnest($2::text[]) marker`,
        [personId, markers]
      );
      await database.pool.end();

      await expect(runMigrations(url)).rejects.toThrow(
        "TASK-0063 operational evidence backfill found an incomplete or unexpected marker set"
      );
      const verification = new Pool({ connectionString: url });
      const column = await verification.query<{ column_name: string }>(
        `select column_name from information_schema.columns
          where table_name = 'source_references' and column_name = 'evidence_purpose'`
      );
      expect(column.rows).toEqual([]);
      await verification.end();
    } finally {
      await rm(prefixFolder, { force: true, recursive: true });
    }
  }, 120_000);

  it("backfills existing Meal item amounts without changing their values", async () => {
    const databaseName = "shape_of_you_meal_amount_evidence_upgrade";
    const adminPool = new Pool({ connectionString: container.getConnectionUri() });
    await adminPool.query(`create database ${databaseName}`);
    await adminPool.end();
    const url = databaseUrl(databaseName);
    const prefixFolder = await mkdtemp(path.join(tmpdir(), "shape-of-you-meal-amount-prefix-"));
    await mkdir(path.join(prefixFolder, "meta"));
    try {
      const amountMigrationIndex = journal.entries.findIndex(
        ({ tag }) => tag === "20260830135757_complex_dragon_man"
      );
      expect(amountMigrationIndex).toBeGreaterThan(0);
      const prefixEntries = journal.entries.slice(0, amountMigrationIndex);
      for (const entry of prefixEntries) {
        await cp(
          new URL(`${entry.tag}.sql`, migrationsFolder),
          path.join(prefixFolder, `${entry.tag}.sql`)
        );
      }
      await writeFile(
        path.join(prefixFolder, "meta", "_journal.json"),
        JSON.stringify({ ...journal, entries: prefixEntries })
      );
      const database = createDatabase(databaseConfig(url));
      await migrate(database.db, { migrationsFolder: prefixFolder });
      const personId = "00000000-0000-4000-8000-000000000081";
      const sourceReferenceId = "00000000-0000-4000-8000-000000000082";
      const mealId = "00000000-0000-4000-8000-000000000083";
      await database.pool.query(
        "insert into persons (id) values ($1)",
        [personId]
      );
      await database.pool.query(
        `insert into source_references
           (id, person_id, channel, contains_sensitive_data)
         values ($1, $2, 'manual', true)`,
        [sourceReferenceId, personId]
      );
      await database.pool.query(
        `insert into meals
           (id, person_id, occurred_at, temporal_precision, local_date,
            timezone, kind, source, source_reference_id, dedupe_key)
         values ($1, $2, '2026-08-30T10:00:00Z', 'instant', '2026-08-30',
           'Europe/Moscow', 'lunch', 'manual', $3, 'migration:meal-amount')`,
        [mealId, personId, sourceReferenceId]
      );
      await database.pool.query(
        `insert into meal_items
           (meal_id, position, label, quantity, unit, calories_kcal,
            protein_g, fat_g, carbs_g)
         values ($1, 1, 'Legacy meal item', 250, 'g', 300, 20, 10, 30)`,
        [mealId]
      );
      await database.pool.end();

      await runMigrations(url);
      const verification = new Pool({ connectionString: url });
      const result = await verification.query<{
        amount_kind: string;
        quantity: string;
        unit: string;
        calories_kcal: string;
        carbs_g: string;
        fiber_g: string | null;
        alcohol_g: string | null;
        carbs_basis: string | null;
      }>(
        `select amount_kind, quantity::text, unit::text, calories_kcal::text,
                carbs_g::text, fiber_g::text, alcohol_g::text, carbs_basis::text
           from meal_items where meal_id = $1`,
        [mealId]
      );
      expect(result.rows[0]).toEqual({
        amount_kind: "quantified",
        quantity: "250.000",
        unit: "g",
        calories_kcal: "300.000",
        carbs_g: "30.000",
        fiber_g: null,
        alcohol_g: null,
        carbs_basis: null
      });
      await expect(
        verification.query(
          "update meal_items set amount_kind = 'unknown' where meal_id = $1",
          [mealId]
        )
      ).rejects.toMatchObject({ code: "23514" });
      await verification.end();
    } finally {
      await rm(prefixFolder, { force: true, recursive: true });
    }
  }, 120_000);

  it("preserves an existing Weight instant when adding temporal precision", async () => {
    const databaseName = "shape_of_you_weight_precision_upgrade";
    const adminPool = new Pool({ connectionString: container.getConnectionUri() });
    await adminPool.query(`create database ${databaseName}`);
    await adminPool.end();
    const url = databaseUrl(databaseName);
    const prefixFolder = await mkdtemp(path.join(tmpdir(), "shape-of-you-weight-prefix-"));
    await mkdir(path.join(prefixFolder, "meta"));
    try {
      const weightMigrationIndex = journal.entries.findIndex(
        ({ tag }) => tag === "20260823095404_powerful_monster_badoon"
      );
      const prefixEntries = journal.entries.slice(0, weightMigrationIndex);
      for (const entry of prefixEntries) {
        await cp(
          new URL(`${entry.tag}.sql`, migrationsFolder),
          path.join(prefixFolder, `${entry.tag}.sql`)
        );
      }
      await writeFile(
        path.join(prefixFolder, "meta", "_journal.json"),
        JSON.stringify({ ...journal, entries: prefixEntries })
      );
      const database = createDatabase(databaseConfig(url));
      await migrate(database.db, { migrationsFolder: prefixFolder });
      const source = await database.pool.query<{ id: string }>(
        `insert into source_references (person_id, channel)
         values ($1, 'manual') returning id`,
        [syntheticPersonId]
      );
      await database.pool.query(
        `insert into weight_measurements (
           person_id, measured_at, local_date, timezone, weight_kg, source,
           source_reference_id, dedupe_key
         ) values ($1, '2026-08-20T06:00:00Z', '2026-08-20', 'UTC', 82,
           'manual', $2, 'migration:precision')`,
        [syntheticPersonId, source.rows[0]!.id]
      );
      await database.pool.end();

      await runMigrations(url);
      const verification = new Pool({ connectionString: url });
      const result = await verification.query<{
        measured_at: string;
        temporal_precision: string;
      }>(
        `select measured_at::text, temporal_precision
           from weight_measurements where dedupe_key = 'migration:precision'`
      );
      expect(result.rows[0]).toEqual({
        measured_at: "2026-08-20 06:00:00+00",
        temporal_precision: "instant"
      });
      await verification.end();
    } finally {
      await rm(prefixFolder, { force: true, recursive: true });
    }
  }, 120_000);

  it("preserves existing Body and Meal instants when adding temporal precision", async () => {
    const databaseName = "shape_of_you_body_precision_upgrade";
    const adminPool = new Pool({ connectionString: container.getConnectionUri() });
    await adminPool.query(`create database ${databaseName}`);
    await adminPool.end();
    const url = databaseUrl(databaseName);
    const prefixFolder = await mkdtemp(path.join(tmpdir(), "shape-of-you-body-prefix-"));
    await mkdir(path.join(prefixFolder, "meta"));
    try {
      const remediationIndex = journal.entries.findIndex(
        (entry) => entry.tag === "20260826144733_remediate_nutrition_brand_provenance"
      );
      expect(remediationIndex).toBeGreaterThan(0);
      const prefixEntries = journal.entries.slice(0, remediationIndex);
      for (const entry of prefixEntries) {
        await cp(
          new URL(`${entry.tag}.sql`, migrationsFolder),
          path.join(prefixFolder, `${entry.tag}.sql`)
        );
      }
      await writeFile(
        path.join(prefixFolder, "meta", "_journal.json"),
        JSON.stringify({ ...journal, entries: prefixEntries })
      );
      const database = createDatabase(databaseConfig(url));
      await migrate(database.db, { migrationsFolder: prefixFolder });
      const source = await database.pool.query<{ id: string }>(
        `insert into source_references (
           person_id, channel, external_system, external_record_id, checksum
         ) values ($1, 'google_sheets', $2, 'legacy-body', 'legacy-checksum')
         returning id`,
        [
          syntheticPersonId,
          `google_sheets:${FITNESS_TRACKER_SPREADSHEET_ID}:303`
        ]
      );
      const session = await database.pool.query<{ id: string }>(
        `insert into body_measurement_sessions (
           person_id, measured_at, local_date, timezone, source,
           source_reference_id, dedupe_key
         ) values ($1, '2026-08-20T06:00:00Z', '2026-08-20', 'UTC',
           'google_sheets', $2, 'migration:body-precision') returning id`,
        [syntheticPersonId, source.rows[0]!.id]
      );
      await database.pool.query(
        `insert into body_measurement_values (session_id, metric, value, unit)
         values ($1, 'waist', 81, 'cm')`,
        [session.rows[0]!.id]
      );
      await expect(new PostgresBodyTargetReader(
        database.pool,
        FITNESS_TRACKER_SPREADSHEET_ID,
        303
      ).readTarget(syntheticPersonId)).resolves.toEqual([
        expect.objectContaining({ temporalPrecision: "instant" })
      ]);
      const mealSource = await database.pool.query<{ id: string }>(
        `insert into source_references (
           person_id, channel, external_system, external_record_id, checksum
         ) values ($1, 'manual', null, null, null) returning id`,
        [syntheticPersonId]
      );
      await database.pool.query(
        `insert into meals (
           person_id, occurred_at, local_date, timezone, kind, source,
           source_reference_id, dedupe_key
         ) values ($1, '2026-08-20T12:00:00Z', '2026-08-20', 'UTC', 'lunch',
           'manual', $2, 'migration:meal-precision')`,
        [syntheticPersonId, mealSource.rows[0]!.id]
      );
      await database.pool.end();

      await runMigrations(url);
      const verification = new Pool({ connectionString: url });
      const result = await verification.query<{
        measured_at: string;
        temporal_precision: string;
      }>(
        `select measured_at::text, temporal_precision
           from body_measurement_sessions
          where dedupe_key = 'migration:body-precision'`
      );
      expect(result.rows[0]).toEqual({
        measured_at: "2026-08-20 06:00:00+00",
        temporal_precision: "instant"
      });
      const meal = await verification.query<{
        occurred_at: string;
        temporal_precision: string;
      }>(
        `select occurred_at::text, temporal_precision from meals
          where dedupe_key = 'migration:meal-precision'`
      );
      expect(meal.rows[0]).toEqual({
        occurred_at: "2026-08-20 12:00:00+00",
        temporal_precision: "instant"
      });
      await verification.end();
    } finally {
      await rm(prefixFolder, { force: true, recursive: true });
    }
  }, 120_000);

  it("corrects exact Brand and Food sheet provenance without replacing facts or old evidence", async () => {
    const databaseName = "shape_of_you_brand_provenance_upgrade";
    const adminPool = new Pool({ connectionString: container.getConnectionUri() });
    await adminPool.query(`create database ${databaseName}`);
    await adminPool.end();
    const url = databaseUrl(databaseName);
    const prefixFolder = await mkdtemp(path.join(tmpdir(), "shape-of-you-brand-prefix-"));
    await mkdir(path.join(prefixFolder, "meta"));
    try {
      const remediationIndex = journal.entries.findIndex(
        (entry) => entry.tag === "20260826144733_remediate_nutrition_brand_provenance"
      );
      expect(remediationIndex).toBeGreaterThan(0);
      const prefixEntries = journal.entries.slice(0, remediationIndex);
      for (const entry of prefixEntries) {
        await cp(
          new URL(`${entry.tag}.sql`, migrationsFolder),
          path.join(prefixFolder, `${entry.tag}.sql`)
        );
      }
      await writeFile(
        path.join(prefixFolder, "meta", "_journal.json"),
        JSON.stringify({ ...journal, entries: prefixEntries })
      );
      const database = createDatabase(databaseConfig(url));
      await migrate(database.db, { migrationsFolder: prefixFolder });
      const brandSource = await database.pool.query<{ id: string }>(
        `insert into nutrition_catalog_sources (key, name)
         values ($1, 'Authoritative Brand source') returning id`,
        [`fitness_tracker:${FITNESS_TRACKER_SPREADSHEET_ID}:2000000008:brand`]
      );
      const brandRecord = await database.pool.query<{ id: string }>(
        `insert into nutrition_catalog_source_records
           (source_id, external_record_id, fetched_at, checksum, parser_version,
            status)
         values ($1, 'brand-source-id', now(), 'brand-checksum',
           'fitness-tracker-nutrition-v1', 'matched') returning id`,
        [brandSource.rows[0]!.id]
      );
      const brand = await database.pool.query<{ id: string }>(
        `insert into nutrition_brands (visibility, owner_person_id)
         values ('private', $1) returning id`,
        [syntheticPersonId]
      );
      const version = await database.pool.query<{ id: string }>(
        `insert into nutrition_brand_versions
           (brand_id, version, name, source_record_id)
         values ($1, 1, 'Brand', $2) returning id`,
        [brand.rows[0]!.id, brandRecord.rows[0]!.id]
      );
      await database.pool.query(
        "update nutrition_brands set current_version_id = $1 where id = $2",
        [version.rows[0]!.id, brand.rows[0]!.id]
      );
      const foodSource = await database.pool.query<{ id: string }>(
        `insert into nutrition_catalog_sources (key, name)
         values ($1, 'Inverted Food source') returning id`,
        [`fitness_tracker:${FITNESS_TRACKER_SPREADSHEET_ID}:2000000008:food`]
      );
      const foodRecord = await database.pool.query<{ id: string }>(
        `insert into nutrition_catalog_source_records
           (source_id, external_record_id, fetched_at, checksum, parser_version,
            status)
         values ($1, 'food-source-id', now(), 'food-checksum',
           'fitness-tracker-nutrition-v1', 'matched') returning id`,
        [foodSource.rows[0]!.id]
      );
      const food = await database.pool.query<{ id: string }>(
        `insert into nutrition_foods (visibility, owner_person_id)
         values ('private', $1) returning id`,
        [syntheticPersonId]
      );
      const foodVersion = await database.pool.query<{ id: string }>(
        `insert into nutrition_food_versions
           (food_id, version, name, reference_quantity, reference_unit,
            calories_kcal, protein_g, fat_g, carbs_g, source_record_id)
         values ($1, 1, 'Food', 1, 'serving', 100, 10, 5, 12, $2)
         returning id`,
        [food.rows[0]!.id, foodRecord.rows[0]!.id]
      );
      await database.pool.query(
        "update nutrition_foods set current_version_id = $1 where id = $2",
        [foodVersion.rows[0]!.id, food.rows[0]!.id]
      );
      await database.pool.end();

      await runMigrations(url);
      await runMigrations(url);
      const verification = new Pool({ connectionString: url });
      const brandResult = await verification.query<{
        brand_id: string;
        brand_version_id: string;
        correct_records: string;
        inverted_records: string;
        source_key: string;
        checksum: string;
      }>(
        `select
           brand.id brand_id, version.id brand_version_id,
           (select count(*)::text from nutrition_catalog_source_records r
             join nutrition_catalog_sources s on s.id = r.source_id
            where s.key = $1 and r.external_record_id = 'brand-source-id') correct_records,
           (select count(*)::text from nutrition_catalog_source_records r
             join nutrition_catalog_sources s on s.id = r.source_id
            where s.key = $2 and r.external_record_id = 'brand-source-id') inverted_records,
           s.key source_key, r.checksum
         from nutrition_brands brand
         join nutrition_brand_versions version on version.id = brand.current_version_id
         join nutrition_catalog_source_records r on r.id = version.source_record_id
         join nutrition_catalog_sources s on s.id = r.source_id
        where brand.id = $3`,
        [
          `fitness_tracker:${FITNESS_TRACKER_SPREADSHEET_ID}:2000000008:brand`,
          `fitness_tracker:${FITNESS_TRACKER_SPREADSHEET_ID}:2000000006:brand`,
          brand.rows[0]!.id
        ]
      );
      expect(brandResult.rows[0]).toEqual({
        brand_id: brand.rows[0]!.id,
        brand_version_id: version.rows[0]!.id,
        correct_records: "1",
        inverted_records: "1",
        source_key: `fitness_tracker:${FITNESS_TRACKER_SPREADSHEET_ID}:2000000008:brand`,
        checksum: "brand-checksum"
      });
      const foodResult = await verification.query<{
        food_id: string;
        food_version_id: string;
        correct_records: string;
        inverted_records: string;
        source_key: string;
        checksum: string;
      }>(
        `select
           food.id food_id, version.id food_version_id,
           (select count(*)::text from nutrition_catalog_source_records r
             join nutrition_catalog_sources s on s.id = r.source_id
            where s.key = $1 and r.external_record_id = 'food-source-id') correct_records,
           (select count(*)::text from nutrition_catalog_source_records r
             join nutrition_catalog_sources s on s.id = r.source_id
            where s.key = $2 and r.external_record_id = 'food-source-id') inverted_records,
           s.key source_key, r.checksum
         from nutrition_foods food
         join nutrition_food_versions version on version.id = food.current_version_id
         join nutrition_catalog_source_records r on r.id = version.source_record_id
         join nutrition_catalog_sources s on s.id = r.source_id
        where food.id = $3`,
        [
          `fitness_tracker:${FITNESS_TRACKER_SPREADSHEET_ID}:2000000006:food`,
          `fitness_tracker:${FITNESS_TRACKER_SPREADSHEET_ID}:2000000008:food`,
          food.rows[0]!.id
        ]
      );
      expect(foodResult.rows[0]).toEqual({
        food_id: food.rows[0]!.id,
        food_version_id: foodVersion.rows[0]!.id,
        correct_records: "1",
        inverted_records: "1",
        source_key: `fitness_tracker:${FITNESS_TRACKER_SPREADSHEET_ID}:2000000006:food`,
        checksum: "food-checksum"
      });
      await verification.end();
    } finally {
      await rm(prefixFolder, { force: true, recursive: true });
    }
  }, 120_000);

  it("fails closed when exact corrected provenance conflicts with current evidence", async () => {
    const databaseName = "shape_of_you_catalog_provenance_conflict";
    const adminPool = new Pool({ connectionString: container.getConnectionUri() });
    await adminPool.query(`create database ${databaseName}`);
    await adminPool.end();
    const url = databaseUrl(databaseName);
    const prefixFolder = await mkdtemp(path.join(tmpdir(), "shape-of-you-catalog-prefix-"));
    await mkdir(path.join(prefixFolder, "meta"));
    try {
      const correctionIndex = journal.entries.findIndex(
        (entry) => entry.tag === "20260827074000_correct_fitness_tracker_catalog_sheet_ids"
      );
      expect(correctionIndex).toBeGreaterThan(0);
      const prefixEntries = journal.entries.slice(0, correctionIndex);
      for (const entry of prefixEntries) {
        await cp(
          new URL(`${entry.tag}.sql`, migrationsFolder),
          path.join(prefixFolder, `${entry.tag}.sql`)
        );
      }
      await writeFile(
        path.join(prefixFolder, "meta", "_journal.json"),
        JSON.stringify({ ...journal, entries: prefixEntries })
      );
      const database = createDatabase(databaseConfig(url));
      await migrate(database.db, { migrationsFolder: prefixFolder });
      const wrongSource = await database.pool.query<{ id: string }>(
        `insert into nutrition_catalog_sources (key, name)
         values ($1, 'Inverted Food source') returning id`,
        [`fitness_tracker:${FITNESS_TRACKER_SPREADSHEET_ID}:2000000008:food`]
      );
      const correctSource = await database.pool.query<{ id: string }>(
        `insert into nutrition_catalog_sources (key, name)
         values ($1, 'Authoritative Food source') returning id`,
        [`fitness_tracker:${FITNESS_TRACKER_SPREADSHEET_ID}:2000000006:food`]
      );
      const wrongRecord = await database.pool.query<{ id: string }>(
        `insert into nutrition_catalog_source_records
           (source_id, external_record_id, fetched_at, checksum, parser_version,
            status)
         values ($1, 'conflicting-food', now(), 'current-checksum',
           'fitness-tracker-nutrition-v1', 'matched') returning id`,
        [wrongSource.rows[0]!.id]
      );
      await database.pool.query(
        `insert into nutrition_catalog_source_records
           (source_id, external_record_id, fetched_at, checksum, parser_version,
            status)
         values ($1, 'conflicting-food', now(), 'different-checksum',
           'fitness-tracker-nutrition-v1', 'matched')`,
        [correctSource.rows[0]!.id]
      );
      const food = await database.pool.query<{ id: string }>(
        `insert into nutrition_foods (visibility, owner_person_id)
         values ('private', $1) returning id`,
        [syntheticPersonId]
      );
      const version = await database.pool.query<{ id: string }>(
        `insert into nutrition_food_versions
           (food_id, version, name, reference_quantity, reference_unit,
            calories_kcal, protein_g, fat_g, carbs_g, source_record_id)
         values ($1, 1, 'Conflicting Food', 1, 'serving', 100, 10, 5, 12, $2)
         returning id`,
        [food.rows[0]!.id, wrongRecord.rows[0]!.id]
      );
      await database.pool.query(
        "update nutrition_foods set current_version_id = $1 where id = $2",
        [version.rows[0]!.id, food.rows[0]!.id]
      );
      await database.pool.end();

      await expect(runMigrations(url)).rejects.toThrow(
        "Conflicting exact Food provenance already exists"
      );
      const verification = new Pool({ connectionString: url });
      const result = await verification.query<{ source_key: string }>(
        `select source.key source_key
           from nutrition_foods food
           join nutrition_food_versions version on version.id = food.current_version_id
           join nutrition_catalog_source_records record on record.id = version.source_record_id
           join nutrition_catalog_sources source on source.id = record.source_id
          where food.id = $1`,
        [food.rows[0]!.id]
      );
      expect(result.rows[0]?.source_key).toBe(
        `fitness_tracker:${FITNESS_TRACKER_SPREADSHEET_ID}:2000000008:food`
      );
      await verification.end();
    } finally {
      await rm(prefixFolder, { force: true, recursive: true });
    }
  }, 120_000);
});
