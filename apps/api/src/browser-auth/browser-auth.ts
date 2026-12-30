import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";

import { jwtVerify, SignJWT, createRemoteJWKSet, type JWTPayload } from "jose";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import { BrowserLogoutSchema, type JournalHintSchema } from "@shape-of-you/contracts";
import type { BrowserSessions } from "./session-store.js";
import type { AuthorizedPerson } from "../storage/identity-subject-mapping-repository.js";
import type { RecoveryErasureRequest } from "@shape-of-you/contracts";
import { ApplicationError } from "../domain/errors.js";
import type { RequestPersonContext } from "../application/person-context.js";
import { assertAllowedIdentityTokenKid } from "../identity/assert-allowed-token-kid.js";

const sessionCookieName = "__Host-shape_of_you_api_session";
const csrfCookieName = "__Host-shape_of_you_api_csrf";
const transactionCookieName = "__Host-shape_of_you_api_oauth";
const transactionTtlSeconds = 600;
const sessionTtlSeconds = 3600;
const defaultReturnTo = "/progress";
const maxReturnToLength = 2_048;

/** Verified browser authority suitable for the request Person context. */
export interface BrowserSession {
  readonly version?: string;
  readonly view?: string;
  readonly language?: "en" | "ru";
  readonly personId: string;
  readonly subject: string;
  readonly roles: readonly string[];
}

/** Dependencies for the API-owned browser OAuth boundary. */
export interface BrowserAuthOptions {
  readonly sessions: BrowserSessions;
  readonly origin: string;
  readonly issuer: string;
  readonly jwksUri: string;
  readonly resource: string;
  readonly clientId: string;
  readonly cookieKeys: readonly string[];
  readonly deniedIdentityKids?: ReadonlySet<string>;
  readonly resolveAuthorizedPersons: (issuer: string, subject: string) => Promise<readonly AuthorizedPerson[]>;
  readonly requestRecoveryErasure: (input: {
    readonly personId: string;
    readonly connectionId: string;
    readonly idempotencyKey: string;
    readonly authorityId: string;
  }) => Promise<RecoveryErasureRequest>;
}

interface SignInTransactionClaims {
  readonly kind: "sign_in";
  readonly returnTo: string;
  readonly state: string;
  readonly verifier: string;
}

interface RecoveryErasureTransactionClaims {
  readonly kind: "recovery_erasure";
  readonly authorityId: string;
  readonly connectionId: string;
  readonly idempotencyKey: string;
  readonly personId: string;
  readonly returnTo: string;
  readonly startedAt: number;
  readonly state: string;
  readonly subject: string;
  readonly verifier: string;
}

type TransactionClaims = SignInTransactionClaims | RecoveryErasureTransactionClaims;

/**
 * Registers top-level OAuth navigation and validates API-owned browser cookies.
 *
 * It never accepts Identity cookies directly or exposes OAuth tokens to JavaScript.
 */
export class BrowserAuth {
  private readonly key: Uint8Array;
  private readonly verificationKeys: readonly Uint8Array[];
  private readonly jwks;
  private readonly origin: URL;

  public constructor(private readonly options: BrowserAuthOptions) {
    this.verificationKeys = options.cookieKeys.map((key) => new TextEncoder().encode(key));
    this.key = this.verificationKeys[0]!;
    this.jwks = createRemoteJWKSet(new URL(options.jwksUri));
    this.origin = new URL(options.origin);
  }

  public register(fastify: FastifyInstance): void {
    const sessions=this.options.sessions;
    let retrying=false;
    const retry=setInterval(async()=>{
      if(retrying || !sessions.retryPending) return;
      retrying=true;
      try { await sessions.retryPending(); }
      catch { fastify.log.warn("Session cleanup deferred"); }
      finally { retrying=false; }
    },30000);
    retry.unref();
    const streams=new Set<FastifyReply["raw"]>();
    fastify.addHook("preClose",async()=>{
      clearInterval(retry);
      for(const stream of streams) stream.end();
    });
    fastify.get("/browser-auth/sign-in", async (request, reply) => {
      const state = randomToken();
      const verifier = randomToken();
      const returnTo = safeReturnTo(readQuery(request, "returnTo"), this.origin);
      const transaction = await this.sign(
        { kind: "sign_in", returnTo, state, verifier },
        transactionTtlSeconds,
        "oauth-transaction"
      );
      setCookie(reply, transactionCookieName, transaction, { httpOnly: true, maxAge: transactionTtlSeconds });
      const authorize = this.authorizationUrl(state, verifier);
      reply.redirect(authorize.toString());
    });

    fastify.post("/browser-auth/recovery-erasure/start", async (request, reply) => {
      const session = await this.requireWrite(request);
      const connectionId = readBodyUuid(request, "connectionId");
      if (!connectionId) {
        reply.code(400).send({ statusCode: 400, error: "BAD_REQUEST", message: "Recovery connection is invalid" });
        return;
      }
      const state = randomToken();
      const verifier = randomToken();
      const authorityId = randomUuid();
      const transaction = await this.sign(
        {
          kind: "recovery_erasure",
          authorityId,
          connectionId,
          idempotencyKey: `browser-erasure:${authorityId}`,
          personId: session.personId,
          returnTo: `/privacy`,
          startedAt: Date.now(),
          state,
          subject: session.subject,
          verifier
        },
        transactionTtlSeconds,
        "oauth-transaction"
      );
      setCookie(reply, transactionCookieName, transaction, { httpOnly: true, maxAge: transactionTtlSeconds });
      const authorize = this.authorizationUrl(state, verifier);
      authorize.searchParams.set("prompt", "login");
      authorize.searchParams.set("max_age", "0");
      reply.code(200).send({ authorizationUrl: authorize.toString() });
    });

    fastify.get("/browser-auth/callback", async (request, reply) => {
      const code = readQuery(request, "code");
      const state = readQuery(request, "state");
      const transaction = await this.readTransaction(request);
      if (!code || !state || !transaction || !safeEqual(state, transaction.state)) {
        reply.code(401).send({ statusCode: 401, error: "UNAUTHORIZED", message: "Browser authorization was not accepted" });
        return;
      }
      clearCookie(reply, transactionCookieName);
      try {
        const token = await this.exchangeCode(code, transaction.verifier);
        assertAllowedIdentityTokenKid(
          token,
          this.options.deniedIdentityKids ?? new Set()
        );
        const { payload } = await jwtVerify(token, this.jwks, {
          issuer: this.options.issuer,
          audience: this.options.clientId,
          algorithms: ["ES256"]
        });
        if (!payload.sub) throw new BrowserAuthorizationError("Browser authorization was not accepted");
        if (transaction.kind === "recovery_erasure") {
          const session = await this.requireRead(request);
          const amr = Array.isArray(payload.amr)
            ? payload.amr.filter((item): item is string => typeof item === "string")
            : [];
          const startedAtSeconds = Math.floor(transaction.startedAt / 1_000);
          if (
            !session.roles.some(role=>role==="owner" || role==="editor") ||
            payload.sub !== transaction.subject ||
            session.subject !== transaction.subject ||
            session.personId !== transaction.personId ||
            typeof payload.auth_time !== "number" ||
            payload.auth_time < startedAtSeconds - 5 ||
            !amr.includes("passkey")
          ) {
            throw new BrowserAuthorizationError("Fresh passkey confirmation was not accepted");
          }
          const erasure = await this.options.requestRecoveryErasure({
            personId: transaction.personId,
            connectionId: transaction.connectionId,
            idempotencyKey: transaction.idempotencyKey,
            authorityId: transaction.authorityId
          });
          const target = new URL(transaction.returnTo, this.origin);
          target.searchParams.set("erasureRequestId", erasure.id);
          reply.redirect(target.toString());
          return;
        }
        const persons = await this.options.resolveAuthorizedPersons(this.options.issuer, payload.sub);
        if (persons.length !== 1) {
          reply.redirect(new URL("/access-required", this.origin).toString());
          return;
        }
        const person = persons[0]!;
        if (typeof payload.sid !== "string" || !payload.sid || payload.sid.length > 200) throw new BrowserAuthorizationError("Session binding required");
        const session = randomToken();
        const csrf = randomToken();
        try {
          await this.options.sessions.create(session,csrf,{ subject:payload.sub, sid:payload.sid, personId:person.personId },sessionTtlSeconds);
        } catch {
          reply.code(503).send({ error:"SESSION_UNAVAILABLE" });
          return;
        }
        setCookie(reply, sessionCookieName, session, { httpOnly: true, maxAge: sessionTtlSeconds });
        setCookie(reply, csrfCookieName, csrf, { httpOnly: false, maxAge: sessionTtlSeconds });
        reply.redirect(new URL(transaction.returnTo, this.origin).toString());
      } catch (error) {
        if (error instanceof BrowserAuthorizationError) {
          reply.code(error.statusCode).send({ statusCode: error.statusCode, error: error.code, message: error.message });
          return;
        }
        reply.code(401).send({ statusCode: 401, error: "UNAUTHORIZED", message: "Browser authorization was not accepted" });
      }
    });

    fastify.post("/browser-auth/sign-out", async (request, reply) => {
      const handle = readCookie(request.headers.cookie, sessionCookieName);
      const csrf = this.csrf(request);
      if (!handle || !csrf) return reply.code(401).send();
      try {
        if (!await this.options.sessions.close(handle,csrf) && await this.options.sessions.read(handle)) return reply.code(401).send();
      } catch { return reply.code(503).send(); }
      clearCookie(reply, sessionCookieName);
      clearCookie(reply, csrfCookieName);
      reply.code(204).send();
    });

    fastify.post<{ Body: { logout_token: string } }>("/browser-auth/backchannel-logout",
      { schema: { body: BrowserLogoutSchema } }, async (request,reply) => {
        if (request.headers.origin) return reply.code(403).send();
        try {
          const token = request.body.logout_token;
          assertAllowedIdentityTokenKid(token,this.options.deniedIdentityKids ?? new Set());
          const { payload } = await jwtVerify(token,this.jwks,{ issuer:this.options.issuer,
            audience:this.options.clientId, algorithms:["ES256"], maxTokenAge:"2m",
            requiredClaims:["exp","jti","sid","sub","iat","events"] });
          const event = (payload.events as Record<string,unknown>)?.["http://schemas.openid.net/event/backchannel-logout"];
          if (!event || typeof event !== "object" || Array.isArray(event) || "nonce" in payload ||
              typeof payload.sid !== "string" || !payload.sub || !payload.jti || !/^[a-f0-9-]{36}$/.test(payload.jti)) {
            return reply.code(400).send();
          }
          await this.options.sessions.invalidate(payload.sub,payload.sid,payload.jti);
          return reply.code(200).header("cache-control","no-store").send({});
        } catch { return reply.code(400).send(); }
      });
    fastify.get("/browser-auth/events", async (request,reply) => {
      if (request.headers.origin && request.headers.origin !== this.origin.origin) return reply.code(403).send();
      const initial = await this.requireRead(request);
      if(streams.size>=256) return reply.code(503).send();
      reply.hijack();
      const stream = reply.raw;
      streams.add(stream);
      stream.writeHead(200,{"content-type":"text/event-stream","cache-control":"no-store","x-accel-buffering":"no"});
      const emit = (value: typeof JournalHintSchema.enum[number]) => stream.write("data: " + value + "\n\n");
      stream.write("retry: 5000\nid: "+initial.version+"\nevent: snapshot\ndata: "+initial.version+"\n\n");
      let timer: NodeJS.Timeout;
      const tick = async () => {
        if (stream.destroyed) return;
        try {
          const current = await this.requireRead(request);
          if (stream.destroyed) return;
          if (current.version !== initial.version) {
            emit("refresh");
            stream.end();
            return;
          }
          if (!stream.write(": ok\n\n")) { stream.end(); return; }
          timer=setTimeout(tick,3500);
        } catch (error) {
          if (!stream.destroyed) {
            emit(error instanceof BrowserAuthorizationError ? "ended" : "unavailable");
            stream.end();
          }
        }
      };
      timer=setTimeout(tick,3500);
      stream.once("close",()=>{clearTimeout(timer);streams.delete(stream);});
    });
    fastify.get("/browser-auth/session", async (request, reply) => {
      reply.header("cache-control", "no-store");
      try {
        const session = await this.requireRead(request);
        reply.header("content-language", session.language ?? "en");
        if (session.version) reply.header("x-journal-version",session.version);
        if (session.view) reply.header("x-journal-view",session.view);
        reply.code(204).send();
      } catch (error) {
        if (error instanceof BrowserAuthorizationError) {
          reply.code(401).send();
          return;
        }
        throw error;
      }
    });
  }

  /** Guards every published browser API route and establishes its Person context. */
  public guardApiRoutes(fastify: FastifyInstance, personContext: RequestPersonContext): void {
    fastify.addHook("preHandler", (request, reply, done) => {
      if (!request.url.startsWith("/v1/")) {
        done();
        return;
      }
      reply.header("cache-control","no-store");
      if (request.url.startsWith("/v1/chat-assistant/launch")) {
        reply.header("cache-control", "no-store");
        reply.header("referrer-policy", "no-referrer");
      }
      const authorize = request.method === "GET" || request.method === "HEAD"
        ? this.requireRead(request)
        : this.requireWrite(request);
      void authorize.then((session) => {
        personContext.run(session.personId, done);
      }).catch((error: unknown) => {
        if (error instanceof BrowserAuthorizationError) {
          reply.code(error.statusCode).send({ statusCode: error.statusCode, error: error.code, message: error.message });
          return;
        }
        done(error as Error);
      });
    });
  }

  /** Resolves live authority without extending the login. */
  public async requireRead(request: FastifyRequest): Promise<BrowserSession> {
    return this.authorize(request);
  }

  /** Requires a session-bound CSRF proof as well as an exact browser origin. */
  public async requireWrite(request: FastifyRequest): Promise<BrowserSession> {
    const csrf = this.csrf(request);
    if (!csrf) throw new BrowserAuthorizationError("Browser write was not accepted");
    const session=await this.authorize(request,csrf);
    if(!session.roles.some(role=>role==="owner" || role==="editor")) {
      throw new ApplicationError("Read-only access",403,"FORBIDDEN");
    }
    return session;
  }

  private csrf(request: FastifyRequest) {
    const header = request.headers["x-csrf-token"];
    const expected = readCookie(request.headers.cookie, csrfCookieName);
    return request.headers.origin === this.origin.origin && typeof header === "string" &&
      expected && safeEqual(header,expected) ? header : null;
  }

  private async authorize(request: FastifyRequest, csrf?: string) {
    const raw = readCookie(request.headers.cookie, sessionCookieName);
    const session = raw && await this.options.sessions.read(raw,csrf).catch(() => {
      throw new ApplicationError("Session status unavailable",503,"SESSION_UNAVAILABLE");
    });
    if (!session) throw new BrowserAuthorizationError("Browser sign-in is required");
    return session;
  }

  private async readTransaction(request: FastifyRequest): Promise<TransactionClaims | null> {
    const raw = readCookie(request.headers.cookie, transactionCookieName);
    if (!raw) return null;
    try {
      const payload = await this.verifyApiToken(raw);
      if (payload.sub !== "oauth-transaction" || typeof payload.state !== "string" || typeof payload.verifier !== "string") return null;
      if (payload.kind === "recovery_erasure") {
        return typeof payload.authorityId === "string" &&
          typeof payload.connectionId === "string" &&
          typeof payload.idempotencyKey === "string" &&
          typeof payload.personId === "string" &&
          typeof payload.startedAt === "number" &&
          typeof payload.subject === "string"
          ? {
              kind: "recovery_erasure",
              authorityId: payload.authorityId,
              connectionId: payload.connectionId,
              idempotencyKey: payload.idempotencyKey,
              personId: payload.personId,
              returnTo: "/privacy",
              startedAt: payload.startedAt,
              state: payload.state,
              subject: payload.subject,
              verifier: payload.verifier
            }
          : null;
      }
      return {
        kind: "sign_in",
        returnTo: safeReturnTo(
          typeof payload.returnTo === "string" ? payload.returnTo : null,
          this.origin
        ),
        state: payload.state,
        verifier: payload.verifier
      };
    } catch { return null; }
  }

  private async exchangeCode(code: string, verifier: string): Promise<string> {
    const response = await fetch(new URL("/oauth/token", this.options.issuer), {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: this.callbackUrl(), client_id: this.options.clientId, code_verifier: verifier })
    });
    const body = await response.json().catch(() => ({})) as { id_token?: unknown };
    if (!response.ok || typeof body.id_token !== "string") throw new BrowserAuthorizationError("Browser authorization was not accepted");
    return body.id_token;
  }

  private callbackUrl(): string { return new URL("/api/browser-auth/callback", this.origin).toString(); }

  private authorizationUrl(state: string, verifier: string): URL {
    const authorize = new URL("/oauth/authorize", this.options.issuer);
    authorize.searchParams.set("client_id", this.options.clientId);
    authorize.searchParams.set("redirect_uri", this.callbackUrl());
    authorize.searchParams.set("response_type", "code");
    authorize.searchParams.set("scope", "openid");
    authorize.searchParams.set("resource", this.options.resource);
    authorize.searchParams.set("state", state);
    authorize.searchParams.set("code_challenge", sha256Base64Url(verifier));
    authorize.searchParams.set("code_challenge_method", "S256");
    return authorize;
  }

  private async verifyApiToken(raw: string): Promise<JWTPayload> {
    let lastError: unknown;
    for (const key of this.verificationKeys) {
      try {
        const { payload } = await jwtVerify(raw, key, {
          issuer: this.options.origin,
          audience: this.options.origin,
          algorithms: ["HS256"]
        });
        return payload;
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError ?? new Error("No browser session verification key is configured");
  }

  private sign(payload: Record<string, unknown>, ttl: number, purpose: string): Promise<string> {
    return new SignJWT(payload).setProtectedHeader({ alg: "HS256", typ: "JWT" }).setIssuer(this.options.origin).setAudience(this.options.origin).setSubject(purpose).setIssuedAt().setExpirationTime(`${ttl}s`).sign(this.key);
  }
}

/** Bounded failure returned instead of falling back to a synthetic Person. */
export class BrowserAuthorizationError extends ApplicationError {
  public constructor(message: string) {
    super(message, 401, "UNAUTHORIZED");
    this.name = "BrowserAuthorizationError";
  }
}

function randomToken(): string { return randomBytes(32).toString("base64url"); }
function randomUuid(): string { return randomUUID(); }
function sha256Base64Url(value: string): string { return createHash("sha256").update(value).digest("base64url"); }
function safeEqual(left: string, right: string): boolean { const a = Buffer.from(left); const b = Buffer.from(right); return a.length === b.length && timingSafeEqual(a, b); }
function safeReturnTo(value: string | null, origin: URL): string {
  if (
    !value ||
    value.length > maxReturnToLength ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    value.includes("#") ||
    /[\u0000-\u001f\u007f]/u.test(value)
  ) {
    return defaultReturnTo;
  }
  try {
    const target = new URL(value, origin);
    return target.origin === origin.origin
      ? `${target.pathname}${target.search}`
      : defaultReturnTo;
  } catch {
    return defaultReturnTo;
  }
}
function readCookie(header: string | undefined, name: string): string | null { const pair = header?.split(";").map((item) => item.trim()).find((item) => item.startsWith(`${name}=`)); return pair ? decodeURIComponent(pair.slice(name.length + 1)) : null; }
function readQuery(request: FastifyRequest, name: string): string | null { const value = (request.query as Record<string, unknown>)[name]; return typeof value === "string" ? value : null; }
function readBodyUuid(request: FastifyRequest, name: string): string | null { const value = (request.body as Record<string, unknown> | null)?.[name]; return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value) ? value : null; }
function setCookie(reply: FastifyReply, name: string, value: string, options: { httpOnly: boolean; maxAge: number }): void { appendCookie(reply, `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${options.maxAge}; Secure; SameSite=Lax${options.httpOnly ? "; HttpOnly" : ""}`); }
function clearCookie(reply: FastifyReply, name: string): void { appendCookie(reply, `${name}=; Path=/; Max-Age=0; Secure; SameSite=Lax; HttpOnly`); }
function appendCookie(reply: FastifyReply, value: string): void { const current = reply.getHeader("set-cookie"); reply.header("set-cookie", [...(Array.isArray(current) ? current : current ? [String(current)] : []), value]); }
