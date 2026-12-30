import { randomBytes, randomUUID } from "node:crypto";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { runMigrations } from "../src/database/migrate.js";
import { createBrowserSessions } from "../src/browser-auth/session-store.js";

let container:StartedPostgreSqlContainer;
let pool:Pool;
const personId="00000000-0000-4000-8000-000000000001";
const random=()=>randomBytes(32).toString("base64url");
const config={
  issuer:"https://identity.example.test", client:"local", serviceKey:random(), keys:[random()],
  resolve:async()=>[{personId,roles:["owner"] as const}]
};
beforeAll(async()=>{
  container=await new PostgreSqlContainer("postgres:17-alpine").start();
  process.env.PERSON_CONTEXT_MODE="synthetic";
  process.env.SYNTHETIC_PERSON_ID=personId;
  await runMigrations(container.getConnectionUri());
  pool=new Pool({connectionString:container.getConnectionUri()});
});
afterAll(async()=>{await pool?.end();await container?.stop();});
afterEach(()=>{ vi.unstubAllGlobals(); });

it("declines legacy snapshot cookies before requesting Identity authority", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const legacy = [random(), random(), random()].join(".");
  expect(await createBrowserSessions(pool, config).read(legacy)).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

it("rejects removed bindings even when the logout notification never arrives",async()=>{
  const handle=random(),csrf=random(),subject=randomUUID(),sid=randomUUID();
  let active=true;
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json({active,language:"ru",revision:4})));
  const store=createBrowserSessions(pool,config);
  await store.create(handle,csrf,{personId,subject,sid},3600);
  const initial=await store.read(handle);
  expect(initial?.language).toBe("ru");
  expect(await store.read(handle,random())).toBeNull();
  const rotated=createBrowserSessions(pool,{...config,keys:[random(),...config.keys]});
  expect((await rotated.read(handle,csrf))?.view===initial?.view).toBe(true);
  expect(await createBrowserSessions(pool,{...config,keys:[random()]}).read(handle)).toBeNull();
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(`with imported as (
      insert into source_references (person_id, channel, external_system, external_record_id, checksum)
      values ($1, 'google_sheets', 'journal-test', '2026-08-21', 'fixture-checksum') returning id
    ) insert into weight_measurements (
      person_id, measured_at, local_date, timezone, weight_kg, source, source_reference_id, dedupe_key
    ) select $1, '2026-08-21T06:00:00Z', '2026-08-21', 'UTC', 82.125, 'google_sheets', id, 'fixture:1'
      from imported`, [personId]);
    expect((await store.read(handle))?.version === initial?.version).toBe(true);
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
  expect((await store.read(handle))?.version!==initial?.version).toBe(true);
  active=false;
  expect(await store.read(handle)).toBeNull();
  active=true;
  expect(await store.read(handle)).toBeNull();
});

it("isolates stale notifications and retries pending sign-outs without restoring access",async()=>{
  const handle=random(),csrf=random(),subject=randomUUID(),sid=randomUUID(),event=randomUUID();
  let offline=false;
  vi.stubGlobal("fetch",vi.fn(async(_url,options)=>{
    if(offline) throw new Error("Offline");
    return Response.json({active:!JSON.parse(options.body).close,language:"en",revision:0});
  }));
  const store=createBrowserSessions(pool,config);
  await store.create(handle,csrf,{personId,subject,sid},3600);
  await store.invalidate(subject,randomUUID(),event);
  await store.invalidate(subject,sid,event);
  expect((await store.read(handle))?.language).toBe("en");
  offline=true;
  await expect(store.read(handle)).rejects.toThrow();
  await expect(store.close(handle,csrf)).rejects.toThrow();
  offline=false;
  await expect(store.read(handle)).rejects.toThrow();
  await store.retryPending?.();
  expect(await store.read(handle)).toBeNull();
});

it("does not follow a changed Person mapping",async()=>{
  const handle=random(),csrf=random(),subject=randomUUID(),sid=randomUUID();
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json({active:true,language:"en",revision:0})));
  const store=createBrowserSessions(pool,config);
  await store.create(handle,csrf,{personId,subject,sid},3600);
  const remapped=createBrowserSessions(pool,{...config,resolve:async()=>[{personId:randomUUID(),roles:["owner"]}]});
  expect(await remapped.read(handle)).toBeNull();
  expect(await store.read(handle)).toBeNull();
});
