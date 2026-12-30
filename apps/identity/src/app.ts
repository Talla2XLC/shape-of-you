import { bearerValueMatches, hashBearerValue } from "./authentication/crypto.js";
import { isIP } from "node:net";
import { createHash } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse
} from "node:http";

import type {
  AuthenticationResponseJSON,
  RegistrationResponseJSON
} from "@simplewebauthn/server";
import { z } from "zod";

import {
  IdentityAuthenticationError,
  identityCsrfCookieName,
  identitySessionCookieName,
  type IdentityAuthenticationService
} from "./authentication/service.js";
import type { OAuthBrowserUi } from "./oauth/browser-ui.js";
import type { OAuthRuntime } from "./oauth/runtime.js";

const contentType = "application/json; charset=utf-8";

/** Dependency used by the Identity readiness endpoint. */
export interface IdentityReadinessProbe {
  /** Resolves when required runtime dependencies are available. */
  check(): Promise<void>;
}

/** Dependencies required to create the Identity HTTP server. */
export interface IdentityServerDependencies {
  /** Readiness probe for the service-owned PostgreSQL database. */
  readonly readiness: IdentityReadinessProbe;
  /** Resolve only the deployment-owned edge, never a hostname supplied by a request. */
  readonly edgeAddresses?: () => Promise<readonly string[]>;
  /** Shared credential for internal session and grant checks. */
  readonly serviceKey?: string | undefined;
  /** Optional passkey application service when authentication routes are enabled. */
  readonly authentication?: IdentityAuthenticationService;
  /** Exact browser Origin accepted by every POST route. */
  readonly publicOrigin?: string;
  /** Optional Identity-owned OAuth interaction page. */
  readonly oauthBrowserUi?: OAuthBrowserUi;
  /** Optional OAuth protocol runtime when the full key configuration is present. */
  readonly oauthRuntime?: OAuthRuntime;
  /** Emergency mode serving only OAuth metadata and JWKS while issuance is halted. */
  readonly oauthIssuanceDisabled?: boolean;
}

// Only the configured reverse proxy overwrites X-Real-IP. Direct clients
// and ambiguous forwarded headers retain their socket-based quota.
async function mailSource(request: IncomingMessage, dependencies: IdentityServerDependencies) {
  const peer = request.socket.remoteAddress ?? "unknown";
  const address = request.headers["x-real-ip"];
  if (!dependencies.edgeAddresses || typeof address !== "string" || !isIP(address)) return peer;
  const edge = await dependencies.edgeAddresses();
  return edge.includes(peer) || edge.includes(peer.replace(/^::ffff:/, "")) ? address : peer;
}

function reportUnexpectedRequestError(
  request: IncomingMessage,
  pathname: string,
  error: unknown
): void {
  const rawErrorName = error instanceof Error ? error.name : "NonError";
  const errorName = [
    "Error",
    "NonError",
    "RangeError",
    "SyntaxError",
    "TypeError"
  ].includes(rawErrorName)
    ? rawErrorName
    : "UnknownError";
  const rawCode = typeof error === "object" && error !== null && "code" in error
    ? (error as { readonly code?: unknown }).code
    : undefined;
  const errorCode = typeof rawCode === "string" && /^[0-9A-Z]{5}$/u.test(rawCode)
    ? rawCode
    : undefined;
  const fingerprintSource = error instanceof Error
    ? `${error.name}:${error.message}`
    : typeof error;
  const route = pathname
    .replace(/[A-Za-z0-9_-]{43}/gu, ":credential")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/giu, ":id")
    .slice(0, 256);
  process.stderr.write(
    `${JSON.stringify({
      level: "error",
      message: "Identity request failed",
      method: request.method ?? "UNKNOWN",
      route,
      errorName,
      ...(errorCode ? { errorCode } : {}),
      fingerprint: createHash("sha256").update(fingerprintSource).digest("hex").slice(0, 16)
    })}\n`
  );
}

const challengeSchema = z.object({ challengeId: z.string().uuid() });
const languageSchema = z.enum(["en", "ru"]);
const registrationVerificationSchema = challengeSchema.extend({
  language: languageSchema.optional(),
  label: z.string().trim().min(1).max(200).optional(),
  response: z.object({ id: z.string().min(1) }).passthrough()
});
const authenticationVerificationSchema = challengeSchema.extend({
  oauthInteractionCredential: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional(),
  response: z.object({ id: z.string().min(1) }).passthrough()
});
const passkeyRenameSchema = z.object({ label: z.string().trim().min(1).max(200) });
const totpSetupSchema = z.object({
  loginHandle: z.string().trim().min(3).max(64).optional()
});
const totpCodeSchema = z.object({ code: z.string().regex(/^\d{6}$/) });
const addressSchema=z.object({address:z.string().trim().max(254).email().toLowerCase()}).strict();
const emailVerificationSchema=totpCodeSchema.extend({id:z.string().uuid(),nonce:z.string().regex(/^[A-Za-z0-9_-]{43}$/)}).strict();

function writeJson(
  response: ServerResponse,
  statusCode: number,
  body: Readonly<Record<string, unknown>>
): void {
  response.writeHead(statusCode, { "content-type": contentType });
  response.end(JSON.stringify(body));
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += buffer.length;
    if (length > 64 * 1024) {
      throw new IdentityAuthenticationError(413, "payload_too_large", "Request body is too large");
    }
    chunks.push(buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    throw new IdentityAuthenticationError(400, "invalid_json", "Request body must be valid JSON");
  }
}

function deviceName(agent:string) {
  const os = ["iPhone","iPad","Android","Windows","Macintosh","Linux"].find(value=>agent.includes(value));
  const browser = /Edg\//.test(agent)?"Edge":/Firefox|FxiOS/.test(agent)?"Firefox":/Chrome|CriOS/.test(agent)?"Chrome":/Safari/.test(agent)?"Safari":null;
  return [os,browser].filter(Boolean).join(" · ") || undefined;
}

function requestAuthority(request: IncomingMessage) {
  return {
    confirmation: typeof request.headers["x-passkey-confirmation"] === "string" ? request.headers["x-passkey-confirmation"] : undefined,
    authorization: request.headers.authorization,
    cookie: request.headers.cookie,
    csrfToken:
      typeof request.headers["x-csrf-token"] === "string"
        ? request.headers["x-csrf-token"]
        : undefined
  };
}

async function handleAuthenticationRequest(
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
  dependencies: IdentityServerDependencies
): Promise<boolean> {
  if (!dependencies.authentication || !dependencies.publicOrigin) return false;
  response.setHeader("cache-control", "no-store");
  const method = request.method ?? "GET";
  if (method==="POST" && ["/v1/internal/browser-session","/v1/internal/grant"].includes(pathname)) {
    const token=request.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43,128})$/)?.[1];
    if (request.headers.origin || !dependencies.serviceKey || !token ||
      !bearerValueMatches(token,hashBearerValue(dependencies.serviceKey))) {
      throw new IdentityAuthenticationError(403,"forbidden","Not authorized");
    }
    if(pathname==="/v1/internal/grant") {
      const body=z.object({subject:z.string().uuid(),grant:z.string().uuid()}).strict().parse(await readJson(request));
      writeJson(response,200,await dependencies.authentication.grantActive(body.subject,body.grant));
      return true;
    }
    const body=z.object({issuer:z.literal(dependencies.publicOrigin),client:z.string().min(1).max(200),
      subject:z.string().uuid(),sid:z.string().min(1).max(200),close:z.boolean()}).strict().parse(await readJson(request));
    writeJson(response,200,await dependencies.authentication.browserStatus(body));
    return true;
  }
  if (["POST", "PATCH", "DELETE"].includes(method) && request.headers.origin !== dependencies.publicOrigin) {
    throw new IdentityAuthenticationError(403, "invalid_origin", "Request Origin is not allowed");
  }
  if (method==="POST" && pathname==="/v1/security/confirm") {
    const body=z.object({ purpose:z.string().min(1).max(100), assertion:authenticationVerificationSchema.optional() }).strict().parse(await readJson(request));
    const auth=requestAuthority(request);
    writeJson(response,200,body.assertion
      ? await dependencies.authentication.confirmAction(auth,body.purpose,body.assertion.challengeId,body.assertion.response as unknown as AuthenticationResponseJSON)
      : await dependencies.authentication.beginConfirmation(auth,body.purpose));
    return true;
  }
  if (method === "POST" && pathname === "/v1/webauthn/registration/options") {
    const result = await dependencies.authentication.createRegistrationOptions(
      requestAuthority(request)
    );
    writeJson(response, 200, result);
    return true;
  }
  if (method === "POST" && pathname === "/v1/webauthn/registration/verify") {
    const body = registrationVerificationSchema.parse(await readJson(request));
    const result = await dependencies.authentication.verifyRegistration({
      authority: requestAuthority(request),
      challengeId: body.challengeId,
      label: body.label,
      language: body.language,
      response: body.response as unknown as RegistrationResponseJSON
    });
    writeJson(response, 201, result);
    return true;
  }
  if (method === "POST" && pathname === "/v1/webauthn/authentication/options") {
    const result = await dependencies.authentication.createAuthenticationOptions();
    writeJson(response, 200, result);
    return true;
  }
  if (method === "POST" && pathname === "/v1/webauthn/authentication/verify") {
    const body = authenticationVerificationSchema.parse(await readJson(request));
    const result = await dependencies.authentication.verifyAuthentication({
      challengeId: body.challengeId,
      device: deviceName(request.headers["user-agent"] ?? ""),
      oauthInteractionCredential: body.oauthInteractionCredential,
      response: body.response as unknown as AuthenticationResponseJSON
    });
    response.setHeader("set-cookie", [result.cookie, result.csrfCookie]);
    writeJson(response, 200, result.body);
    return true;
  }
  if (method === "GET" && pathname === "/v1/profile") {
    response.setHeader("cache-control", "no-store");
    writeJson(response, 200, await dependencies.authentication.currentProfile(requestAuthority(request)));
    return true;
  }
  if (method === "PATCH" && pathname === "/v1/security/language") {
    const body = z.object({ language: languageSchema }).strict().parse(await readJson(request));
    writeJson(response, 200, await dependencies.authentication.setLanguage(requestAuthority(request), body.language));
    return true;
  }
  if (method === "GET" && pathname === "/v1/security/passkeys") {
    writeJson(response, 200, await dependencies.authentication.listPasskeys(requestAuthority(request)));
    return true;
  }
  const passkeyMatch = pathname.match(/^\/v1\/security\/passkeys\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/);
  if (method === "PATCH" && passkeyMatch) {
    const body = passkeyRenameSchema.parse(await readJson(request));
    writeJson(response, 200, await dependencies.authentication.renamePasskey(requestAuthority(request), passkeyMatch[1]!, body.label));
    return true;
  }
  if (method === "DELETE" && passkeyMatch) {
    const result = await dependencies.authentication.revokePasskey(requestAuthority(request), passkeyMatch[1]!);
    if (result.currentSessionRevoked) response.setHeader("set-cookie", expiredIdentityCookies());
    writeJson(response, 200, result);
    return true;
  }
  if (method === "GET" && pathname === "/v1/security/sessions") {
    writeJson(response, 200, await dependencies.authentication.listSessions(requestAuthority(request)));
    return true;
  }
  const sessionMatch = pathname.match(/^\/v1\/security\/sessions\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/);
  if (method === "DELETE" && pathname === "/v1/security/sessions/all") {
    const result=await dependencies.authentication.revokeSession(requestAuthority(request),"all");
    response.setHeader("set-cookie",expiredIdentityCookies());
    writeJson(response,200,result);
    return true;
  }
  if (method === "DELETE" && sessionMatch) {
    const result = await dependencies.authentication.revokeSession(requestAuthority(request), sessionMatch[1]!);
    if (result.currentSessionRevoked) response.setHeader("set-cookie", expiredIdentityCookies());
    writeJson(response, 200, result);
    return true;
  }
  if (method === "POST" && pathname === "/v1/security/totp/setup") {
    const body = totpSetupSchema.parse(await readJson(request));
    writeJson(response, 201, await dependencies.authentication.createTotpSetup(requestAuthority(request), body.loginHandle));
    return true;
  }
  if (method === "POST" && pathname === "/v1/security/totp/verify") {
    const body = totpCodeSchema.parse(await readJson(request));
    writeJson(response, 200, await dependencies.authentication.confirmTotpSetup(requestAuthority(request), body.code));
    return true;
  }
  if(method==="GET" && pathname==="/v1/security/recovery"){
    writeJson(response,200,await dependencies.authentication.recoveryState(requestAuthority(request)));
    return true;
  }
  if(method==="POST" && (pathname==="/v1/security/email" || pathname==="/v1/recovery/email")){
    const {address}=addressSchema.parse(await readJson(request));
    writeJson(response,202,await dependencies.authentication.sendEmail(address, await mailSource(request, dependencies),
      pathname.startsWith("/v1/security/")?requestAuthority(request):undefined));
    return true;
  }
  if(method==="POST" && (pathname==="/v1/security/email/verify" || pathname==="/v1/recovery/email/verify")){
    const body=emailVerificationSchema.parse(await readJson(request));
    writeJson(response,200,await dependencies.authentication.verifyEmail(body,
      pathname.startsWith("/v1/security/")?requestAuthority(request):undefined));
    return true;
  }
  if(method==="POST" && pathname==="/v1/security/recovery"){
    const {action}=z.object({action:z.enum(["codes","disable"])}).strict().parse(await readJson(request));
    writeJson(response,200,await dependencies.authentication.manageRecovery(requestAuthority(request),action));
    return true;
  }
  if(method==="POST" && pathname==="/v1/recovery/complete"){
    const input=z.object({id:z.string().uuid(),ticket:z.string().regex(/^[A-Za-z0-9_-]{43}$/),
      method:z.enum(["totp","backup"]),code:z.string().trim().min(6).max(64)}).strict().parse(await readJson(request));
    writeJson(response,200,await dependencies.authentication.completeRecovery(input));
    return true;
  }
  if(method==="POST" && pathname==="/v1/recovery/totp"){
    writeJson(response,401,{error:"authentication_required",message:"Email confirmation required"});
    return true;
  }
  return false;
}

function expiredIdentityCookies(): readonly string[] {
  return [
    `${identitySessionCookieName}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax`,
    `${identityCsrfCookieName}=; Path=/; Max-Age=0; Secure; SameSite=Lax`
  ];
}

/**
 * Creates the Identity HTTP server without opening a network listener.
 *
 * Liveness remains dependency-free while readiness verifies the service-owned
 * PostgreSQL database. OAuth/OIDC routes are attached in a later increment
 * behind the accepted protocol adapter.
 *
 * @param dependencies - Runtime dependencies used by HTTP handlers.
 * @returns An unstarted Node.js HTTP server owned by the caller.
 */
export function createIdentityServer(
  dependencies: IdentityServerDependencies
): Server {
  return createServer((request, response) => {
    const method = request.method ?? "GET";
    const pathname = new URL(request.url ?? "/", "http://identity.local").pathname;

    if (method === "GET" && pathname === "/live") {
      writeJson(response, 200, { status: "alive" });
      return;
    }

    if (dependencies.oauthIssuanceDisabled) {
      const publicMetadataPath =
        pathname === "/.well-known/openid-configuration" ||
        pathname === "/.well-known/oauth-authorization-server" ||
        pathname === "/oauth/jwks";
      if (method === "GET" && publicMetadataPath && dependencies.oauthRuntime) {
        dependencies.oauthRuntime.handleProviderRequest(request, response, pathname);
        return;
      }
      response.setHeader("cache-control", "no-store");
      writeJson(response, 503, { error: "temporarily_unavailable" });
      return;
    }

    if (method === "GET" && pathname === "/ready") {
      void dependencies.readiness.check().then(
        () => {
          writeJson(response, 200, { status: "ready" });
        },
        () => {
          writeJson(response, 503, { status: "not_ready" });
        }
      );
      return;
    }

    if (dependencies.oauthRuntime?.ownsProviderPath(pathname)) {
      dependencies.oauthRuntime.handleProviderRequest(request, response, pathname);
      return;
    }

    void Promise.resolve()
      .then(async () => {
        if (
          dependencies.oauthBrowserUi &&
          await dependencies.oauthBrowserUi.handle(request, response, pathname)
        ) {
          return true;
        }
        return handleAuthenticationRequest(request, response, pathname, dependencies);
      })
      .then((handled) => {
        if (!handled && !response.writableEnded) {
          writeJson(response, 404, {
            error: "not_found",
            message: "Route not found"
          });
        }
      })
      .catch((error: unknown) => {
        if (response.writableEnded) return;
        if (error instanceof IdentityAuthenticationError) {
          writeJson(response, error.statusCode, {
            error: error.code,
            message: error.message
          });
          return;
        }
        if (error instanceof z.ZodError) {
          writeJson(response, 400, {
            error: "invalid_request",
            message: "Request body is invalid"
          });
          return;
        }
        reportUnexpectedRequestError(request, pathname, error);
        writeJson(response, 500, {
          error: "internal_error",
          message: "Internal server error"
        });
      });
  });
}
