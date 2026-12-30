import { createHash, createHmac } from "node:crypto";
import type { Pool } from "pg";
import type { BrowserSession } from "./browser-auth.js";
import type { AuthorizedPerson } from "../storage/identity-subject-mapping-repository.js";

interface Binding {
  subject: string;
  sid: string;
  personId: string;
}
interface RecordRow extends Binding {
  digest: string;
  csrfDigest: string;
  closing: boolean;
  revision: string;
}

/** A closed binding returns null. Infrastructure failures reject, never authorize. */
export interface BrowserSessions {
  create(handle: string, csrf: string, binding: Binding, ttl: number): Promise<void>;
  read(handle: string, csrf?: string): Promise<BrowserSession | null>;
  close(handle: string, csrf: string): Promise<boolean>;
  /** Retries committed local sign-outs without restoring access while Identity is offline. */
  retryPending?(): Promise<void>;
  invalidate(subject: string, sid: string, eventId: string): Promise<void>;
}

const hash = (value: string) => createHash("sha256").update(value).digest("hex");

/** Creates the API-owned store. Keys never leave the process except the scoped service credential sent to Identity. */
export function createBrowserSessions(pool: Pool, config: {
  issuer: string;
  client: string;
  serviceKey: string | undefined;
  keys: readonly string[];
  resolve: (issuer: string, subject: string) => Promise<readonly AuthorizedPerson[]>;
}): BrowserSessions {
  const digest = (key: string, handle: string) => createHmac("sha256", key).update(handle).digest("hex");
  async function lookup(handle: string, csrf?: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(handle)) return null;
    const result = await pool.query<RecordRow>(
      `select b.digest, b.subject, b.sid, b.person_id as "personId", b.csrf_digest as "csrfDigest", b.closing,
          coalesce(j.revision::text, 'initial') as revision from browser_logins b
       left join journal_revisions j on j.person_id=b.person_id
       where b.digest=any($1::text[]) and issuer=$2 and client=$3 and expires_at>now()`,
      [config.keys.map(key => digest(key,handle)),config.issuer,config.client]);
    const row = result.rows[0];
    return row && (csrf === undefined || row.csrfDigest === hash(csrf)) ? row : null;
  }
  async function check(binding: Binding, close = false) {
    const url = new URL("/v1/internal/browser-session", config.issuer);
    if (!config.serviceKey || url.protocol !== "https:") throw new Error("Identity unavailable");
    const response = await fetch(url, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(3000),
      headers: { authorization: "Bearer " + config.serviceKey, "content-type": "application/json" },
      body: JSON.stringify({ issuer: config.issuer, client: config.client, subject: binding.subject, sid: binding.sid, close })
    });
    if (response.status !== 200) throw new Error("Identity unavailable");
    const result = await response.json() as { active?: boolean; language?: "ru" | "en"; revision?: number };
    if (result.active === false) return null;
    if (result.active !== true || !["en","ru"].includes(result.language ?? "") || !Number.isSafeInteger(result.revision)) {
      throw new Error("Invalid Identity response");
    }
    return { language: result.language!, revision: result.revision! };
  }
  async function finishClose(row:RecordRow) {
    if (await check(row,true)) throw new Error("Unconfirmed sign-out");
    await pool.query("delete from browser_logins where digest=$1",[row.digest]);
  }
  return {
    async retryPending() {
      const pending=await pool.query<RecordRow>(
        "select digest,subject,sid from browser_logins where closing and issuer=$1 and client=$2 order by expires_at limit 4",
        [config.issuer,config.client]);
      await Promise.allSettled(pending.rows.map(finishClose));
      await pool.query("delete from browser_logins where not closing and expires_at<=now()");
    },
    async create(handle, csrf, binding, ttl) {
      if (!await check(binding)) throw new Error("Inactive login");
      await pool.query(`insert into browser_logins (digest, csrf_digest, issuer, client, subject, sid, person_id, expires_at)
        values ($1,$2,$3,$4,$5,$6,$7,now()+$8 * interval '1 second')`,
        [digest(config.keys[0]!, handle),hash(csrf),config.issuer,config.client,binding.subject,binding.sid,binding.personId,ttl]);
    },
    async read(handle, csrf) {
      const row = await lookup(handle,csrf);
      if (!row) return null;
      if (row.closing) throw new Error("Pending sign-out");
      const active = await check(row);
      const people = active ? await config.resolve(config.issuer,row.subject) : [];
      if (!active || people.length!==1 || people[0]!.personId !== row.personId) {
        await pool.query("delete from browser_logins where digest=$1",[row.digest]);
        return null;
      }
      return { subject:row.subject,personId:row.personId,roles:people[0]!.roles,language:active.language,
        version: hash(row.digest + ":" + active.revision + ":" + row.revision),
        view: hash("view:" + row.digest) };
    },
    async close(handle, csrf) {
      const row = await lookup(handle,csrf);
      if (!row) return false;
      await pool.query("update browser_logins set closing=true where digest=$1",[row.digest]);
      await finishClose(row);
      return true;
    },
    async invalidate(subject,sid,eventId) {
      await pool.query(`with receipt as (
          insert into browser_logout_receipts(event_id) values ($1) on conflict do nothing returning event_id
        ) delete from browser_logins where subject=$2 and sid=$3 and issuer=$4 and client=$5 and exists (select 1 from receipt)`,
        [eventId,subject,sid,config.issuer,config.client]);
      await pool.query("delete from browser_logout_receipts where created_at<now()-interval '1 day'");
    }
  };
}
