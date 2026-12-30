import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

import { errors } from "oidc-provider";
import { z } from "zod";

import {
  IdentityAuthenticationError,
  identityCsrfCookieName,
  type IdentityAuthenticationService,
  type OAuthBrowserSession
} from "../authentication/service.js";
import type { OAuthClientStore } from "./client-store.js";
import type { OAuthRuntime } from "./runtime.js";

const interactionPath = /^\/oauth\/interaction\/([A-Za-z0-9_-]{43})(?:\/(login|consent))?$/;
const submissionSchema = z.object({
  action: z.enum(["allow", "deny"]).optional(),
  csrfToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/)
});

/** Dependencies for the minimal same-origin OAuth login and consent page. */
export interface OAuthBrowserUiDependencies {
  readonly authentication: IdentityAuthenticationService;
  readonly clients: OAuthClientStore;
  readonly publicOrigin: string;
  readonly resource: string;
  readonly runtime: OAuthRuntime;
}

/** Handles Identity-owned OAuth interaction HTML and its CSRF-bound submits. */
export class OAuthBrowserUi {
  public constructor(private readonly dependencies: OAuthBrowserUiDependencies) {}

  /** Returns whether the request matched and was handled as an OAuth interaction. */
  public async handle(
    request: IncomingMessage,
    response: ServerResponse,
    pathname: string
  ): Promise<boolean> {
    const match = pathname.match(interactionPath);
    if (!match) return false;
    response.setHeader("cache-control", "no-store");
    const interactionCredential = match[1]!;
    const actionRoute = match[2];
    try {
      if ((request.method ?? "GET") === "GET" && actionRoute === undefined) {
        await this.render(request, response, interactionCredential);
        return true;
      }
      if (
        (request.method ?? "GET") === "POST" &&
        (actionRoute === "login" || actionRoute === "consent")
      ) {
        if (request.headers.origin !== this.dependencies.publicOrigin) {
          throw new IdentityAuthenticationError(403, "invalid_origin", "Request Origin is not allowed");
        }
        await this.submit(request, response, interactionCredential, actionRoute);
        return true;
      }
    } catch (error) {
      if (!(error instanceof errors.SessionNotFound)) throw error;
      writeUnavailableInteraction(response, browserLanguage(request));
      return true;
    }
    response.writeHead(405, { allow: actionRoute ? "POST" : "GET" });
    response.end();
    return true;
  }

  private async render(
    request: IncomingMessage,
    response: ServerResponse,
    interactionCredential: string
  ): Promise<void> {
    const details = await this.dependencies.runtime.interactionDetails(request, response);
    if (details.uid !== interactionCredential) throw new Error("OAuth interaction cookie mismatch");
    const clientId = requireString(details.params.client_id, "OAuth client id");
    const redirectOrigin = requireRedirectOrigin(details.params.redirect_uri);
    const client = await this.dependencies.clients.findProviderClient(clientId);
    if (!client) throw new Error("OAuth client is unavailable");
    const scopes = splitScope(requireString(details.params.scope, "OAuth scope"));
    const durableConnection =
      await this.dependencies.clients.isRefreshTokenEnabled(clientId);
    const session = await optionalSession(this.dependencies.authentication, request.headers.cookie);
    const csrfToken = readCookie(request.headers.cookie, identityCsrfCookieName);
    const nonce = randomBytes(18).toString("base64url");
    const promptName = details.prompt.name;
    if (promptName !== "login" && promptName !== "consent") {
      throw new Error("OAuth interaction prompt is unsupported");
    }
    const requiresFreshPasskey =
      promptName === "login" &&
      typeof details.params.prompt === "string" &&
      details.params.prompt.split(/\s+/u).includes("login") &&
      (details.params.max_age === 0 || details.params.max_age === "0");
    const html = renderPage({
      language: session?.language ?? browserLanguage(request),
      clientName: typeof client.client_name === "string" ? client.client_name : clientId,
      csrfToken: requiresFreshPasskey ? null : csrfToken,
      interactionCredential,
      nonce,
      prompt: promptName,
      scopes,
      durableConnection,
      session: requiresFreshPasskey ? null : session
    });
    response.writeHead(200, {
      "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' ${redirectOrigin}`,
      "content-type": "text/html; charset=utf-8",
      "referrer-policy": "same-origin",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY"
    });
    response.end(html);
  }

  private async submit(
    request: IncomingMessage,
    response: ServerResponse,
    interactionCredential: string,
    route: "login" | "consent"
  ): Promise<void> {
    const body = submissionSchema.parse(await readSubmission(request));
    const details = await this.dependencies.runtime.interactionDetails(request, response);
    if (details.uid !== interactionCredential || details.prompt.name !== route) {
      throw new IdentityAuthenticationError(400, "invalid_oauth_interaction", "OAuth interaction is invalid");
    }
    const session = await this.dependencies.authentication.bindOAuthInteractionSession(
      {
        cookie: request.headers.cookie,
        csrfToken: body.csrfToken
      },
      interactionCredential
    );
    if (route === "login") {
      await this.dependencies.runtime.finishInteraction(request, response, {
        login: {
          accountId: session.accountId,
          acr: session.acr,
          amr: [...session.amr],
          remember: true,
          ts: Math.floor(session.authenticatedAt.getTime() / 1_000)
        }
      });
      return;
    }
    if (body.action === "deny") {
      await this.completeConsent(request, response, session.language, {
        error: "access_denied",
        error_description: "End-user denied access"
      });
      return;
    }
    if (body.action !== "allow") {
      throw new IdentityAuthenticationError(400, "invalid_request", "Consent decision is required");
    }
    const clientId = requireString(details.params.client_id, "OAuth client id");
    const scopes = splitScope(requireString(details.params.scope, "OAuth scope"));
    const grantId = await this.dependencies.runtime.grantConsentScopes({
      accountId: session.accountId,
      clientId,
      existingGrantId: details.grantId,
      scopes
    });
    await this.completeConsent(request, response, session.language, {
      consent: { grantId }
    });
  }

  private async completeConsent(
    request: IncomingMessage,
    response: ServerResponse,
    language: "en" | "ru",
    result: Parameters<OAuthRuntime["saveBrowserConsent"]>[2]
  ): Promise<void> {
    const returnTo = await this.dependencies.runtime.saveBrowserConsent(request, response, result);
    const resume = new URL(returnTo, this.dependencies.publicOrigin);
    if (
      resume.origin !== this.dependencies.publicOrigin ||
      (returnTo !== resume.href && returnTo !== resume.pathname) ||
      resume.username || resume.password || resume.search || resume.hash ||
      !/^\/oauth\/authorize\/[A-Za-z0-9_-]{43}$/.test(resume.pathname)
    ) throw new Error("OAuth provider resume URL is invalid");
    const nonce = randomBytes(18).toString("base64url");
    response.writeHead(200, {
      "cache-control": "no-store",
      "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
      "content-type": "text/html; charset=utf-8",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY"
    });
    response.end(`<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>Shape of You</title></head><body><p>${language === "ru" ? "Возвращаемся в приложение…" : "Returning to your app…"}</p><a href="${escapeHtml(resume.href)}">${language === "ru" ? "Продолжить" : "Continue"}</a><script nonce="${nonce}">location.replace(${JSON.stringify(resume.href)})</script></body></html>`);
  }
}

function browserLanguage(request: IncomingMessage): "en" | "ru" {
  return /^ru(?:[-,;]|$)/iu.test(request.headers["accept-language"] ?? "") ? "ru" : "en";
}

function writeUnavailableInteraction(response: ServerResponse, language: "en" | "ru"): void {
  const title = language === "ru" ? "Запрос недоступен" : "Connection request unavailable";
  const message = language === "ru"
    ? "Запрос устарел или недоступен. Вернитесь в приложение и начните подключение заново."
    : "This authorization request has expired or is no longer available. Return to the app and start the connection again.";
  response.writeHead(410, {
    "cache-control": "no-store",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    "content-type": "text/html; charset=utf-8",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY"
  });
  response.end(`<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="color-scheme" content="light dark"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Shape of You</title></head><body><main><h1>${title}</h1><p>${message}</p></main></body></html>`);
}

async function optionalSession(
  authentication: IdentityAuthenticationService,
  cookie: string | undefined
): Promise<OAuthBrowserSession | null> {
  try {
    return await authentication.getOAuthBrowserSession({ cookie });
  } catch (error) {
    if (error instanceof IdentityAuthenticationError && error.statusCode === 401) return null;
    throw error;
  }
}

/** Reads a bounded JSON or native-form OAuth interaction submission. */
async function readSubmission(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += buffer.length;
    if (length > 16 * 1_024) throw new IdentityAuthenticationError(413, "payload_too_large", "Request body is too large");
    chunks.push(buffer);
  }
  const body = Buffer.concat(chunks).toString("utf8");
  const contentType = request.headers["content-type"]?.split(";", 1)[0]?.trim();
  if (contentType === "application/x-www-form-urlencoded") {
    return Object.fromEntries(new URLSearchParams(body));
  }
  if (contentType !== "application/json") {
    throw new IdentityAuthenticationError(415, "unsupported_media_type", "Request body type is not supported");
  }
  try {
    return JSON.parse(body) as unknown;
  } catch {
    throw new IdentityAuthenticationError(400, "invalid_json", "Request body must be valid JSON");
  }
}

function renderPage(input: {
  readonly language: "en" | "ru";
  readonly clientName: string;
  readonly csrfToken: string | null;
  readonly interactionCredential: string;
  readonly nonce: string;
  readonly prompt: "login" | "consent";
  readonly scopes: readonly string[];
  readonly durableConnection: boolean;
  readonly session: OAuthBrowserSession | null;
}): string {
  const ru = input.language === "ru";
  const client = escapeHtml(input.clientName);
  const title = input.prompt === "login"
    ? ru ? "Вход" : "Sign in"
    : ru ? "Подтвердите доступ" : "Authorize access";
  const description = input.prompt === "login"
    ? ru ? `Войдите в ${client} через аккаунт Shape of You.` : `Continue to ${client} with your Shape of You account.`
    : ru ? `${client} запрашивает доступ` : `${client} requests the following access:`;
  const visibleScopes = input.durableConnection
    ? [...new Set([...input.scopes, "offline_access"])]
    : input.scopes;
  const scopeItems = input.prompt === "consent"
    ? `<ul>${visibleScopes.map((scope) => `<li>${escapeHtml(scopeLabel(scope, ru))}</li>`).join("")}</ul>`
    : "";
  const authenticatedAction = input.session && input.csrfToken
    ? input.prompt === "login"
      ? `<button id="continue" type="button">${ru ? "Продолжить как" : "Continue as"} ${escapeHtml(input.session.displayName)}</button>`
      : `<form id="consent" method="post" action="/oauth/interaction/${escapeHtml(input.interactionCredential)}/consent"><input type="hidden" name="csrfToken" value="${escapeHtml(input.csrfToken)}"><button name="action" value="allow" type="submit">${ru ? "Разрешить" : "Allow"}</button><button name="action" value="deny" type="submit" class="secondary">${ru ? "Отклонить" : "Deny"}</button></form>`
    : `<button id="passkey" type="button">${ru ? "Войти с ключом доступа" : "Sign in with a passkey"}</button>`;
  return `<!doctype html>
<html lang="${input.language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Shape of You</title>
<style nonce="${input.nonce}">*{box-sizing:border-box}body{font:16px system-ui,sans-serif;background:#faf6ef;color:#341f32;margin:0;display:grid;min-height:100vh;place-items:center}.card{background:#fffdfa;border:1px solid #e8dfd8;border-radius:26px;max-width:480px;padding:clamp(20px,5vw,36px);width:calc(100% - 32px);overflow-wrap:anywhere}h1{margin:0 0 12px;font-size:30px;letter-spacing:-.04em}p{line-height:1.5}ul{padding-left:22px;line-height:1.7}button{background:#341f32;color:#fff;border:0;border-radius:24px;cursor:pointer;font:inherit;font-weight:650;margin:8px 8px 0 0;padding:12px 18px}.secondary{background:#f3eae4;color:#341f32}.error{color:#942516}.error:empty{display:none}@media(prefers-color-scheme:dark){body{background:#201820;color:#fff6ee}.card{background:#302431;border-color:#51404c}button{background:#ffb397;color:#24141e}.secondary{background:#51404c;color:white}.error{color:#ffb397}}</style></head>
<body><main class="card"><h1>${title}</h1><p>${description}</p>${scopeItems}<p id="error" class="error" role="alert"></p>${authenticatedAction}</main>
<script nonce="${input.nonce}">
const interaction=${JSON.stringify(input.interactionCredential)};const prompt=${JSON.stringify(input.prompt)};let csrf=${JSON.stringify(input.csrfToken)};
const from64=v=>Uint8Array.from(atob(v.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(v.length/4)*4,'=')),c=>c.charCodeAt(0));
const to64=v=>btoa(String.fromCharCode(...new Uint8Array(v))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
const fail=()=>{document.getElementById('error').textContent=${JSON.stringify(ru ? "Не удалось подтвердить вход. Попробуйте ещё раз." : "Could not confirm sign-in. Please try again.")}};
async function submit(route,action){const r=await fetch('/oauth/interaction/'+interaction+'/'+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({csrfToken:csrf,action}),redirect:'follow'});if(r.redirected){location.assign(r.url);return}if(!r.ok)throw new Error('Authorization request failed')}
async function passkey(){const o=await fetch('/v1/webauthn/authentication/options',{method:'POST'}).then(r=>r.json());const p=o.options;p.challenge=from64(p.challenge);if(p.allowCredentials)p.allowCredentials=p.allowCredentials.map(x=>({...x,id:from64(x.id)}));const c=await navigator.credentials.get({publicKey:p});const response={id:c.id,rawId:to64(c.rawId),type:c.type,response:{authenticatorData:to64(c.response.authenticatorData),clientDataJSON:to64(c.response.clientDataJSON),signature:to64(c.response.signature),userHandle:c.response.userHandle?to64(c.response.userHandle):undefined},clientExtensionResults:c.getClientExtensionResults(),authenticatorAttachment:c.authenticatorAttachment};const r=await fetch('/v1/webauthn/authentication/verify',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({challengeId:o.challengeId,...(prompt==='consent'?{oauthInteractionCredential:interaction}:{}),response})});const body=await r.json();if(!r.ok)throw new Error(body.message||'Passkey sign-in failed');csrf=body.csrfToken;if(prompt==='consent'){location.reload();return}await submit('login')}
document.getElementById('passkey')?.addEventListener('click',()=>passkey().catch(fail));document.getElementById('continue')?.addEventListener('click',()=>submit('login').catch(fail));
let consentPending=false;document.getElementById('consent')?.addEventListener('submit',event=>{if(consentPending){event.preventDefault();return}consentPending=true});
</script></body></html>`;
}

function scopeLabel(scope: string, ru: boolean): string {
  return {
    "body-measurement:write": ru ? "Записывать параметры тела" : "Record body measurements",
    "daily-context-note:write": ru ? "Добавлять заметки за день" : "Record daily context notes",
    "daily-recommendation-feedback:write": ru ? "Сохранять отзывы о рекомендациях за день" : "Record feedback on daily recommendations",
    "meal:write": ru ? "Записывать приёмы пищи" : "Record meals",
    "nutrition-target:write": ru ? "Обновлять дневную цель по клетчатке" : "Update your daily fiber target",
    "coaching-rules:write": ru ? "Изменять персональные правила тренера" : "Update your adaptive coaching rules",
    "physical-goals:write": ru ? "Управлять целями физической формы" : "Save and manage your physical goals",
    "offline_access": ru ? "Поддерживать подключение активным" : "Keep this connection active",
    "openid": ru ? "Выполнять вход" : "Sign you in",
    "person:read": ru ? "Читать профиль" : "Read your profile",
    "person-timezone:write": ru ? "Обновлять текущий часовой пояс" : "Update your current timezone",
    "recovery:write": ru ? "Записывать данные восстановления" : "Record recovery observations",
    "weight:write": ru ? "Записывать вес" : "Record weight",
    "workout:write": ru ? "Записывать тренировки" : "Record workouts"
  }[scope] ?? scope;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
  })[character]!);
}

function readCookie(header: string | undefined, name: string): string | null {
  for (const part of header?.split(";") ?? []) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value) throw new Error(`${label} is invalid`);
  return value;
}

/** Returns the CSP source origin of the provider-validated redirect URI. */
function requireRedirectOrigin(value: unknown): string {
  const redirectUri = requireString(value, "OAuth redirect URI");
  const origin = new URL(redirectUri).origin;
  if (origin === "null") throw new Error("OAuth redirect URI origin is invalid");
  return origin;
}

function splitScope(value: string): string[] {
  const scopes = [...new Set(value.split(" ").filter(Boolean))].sort();
  if (scopes.length === 0) throw new Error("OAuth scope set is empty");
  return scopes;
}
