import { accountScope } from "./session-scope";
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON
} from "@simplewebauthn/browser";

/** Browser projection of one active passkey returned by Identity. */
export interface PasskeySummary {
  readonly id: string;
  readonly label: string | null;
  readonly deviceType: string;
  readonly backedUp: boolean;
  readonly createdAt: string;
  readonly lastUsedAt: string | null;
}

/** Server-owned active passkey state for the authenticated account. */
export interface PasskeyList {
  readonly passkeys: readonly PasskeySummary[];
  readonly currentCredentialId: string | null;
}

/** Browser projection of one active Identity session. */
export interface SessionSummary {
  readonly device?: string | null;
  readonly id: string;
  readonly credentialId: string | null;
  readonly authenticatedAt: string;
  readonly lastActivityAt: string;
  readonly expiresAt: string;
  readonly current: boolean;
}

/** Server-owned active session state for the authenticated account. */
export interface SessionList {
  readonly sessions: readonly SessionSummary[];
}

/** Registration challenge and WebAuthn creation options issued by Identity. */
export interface RegistrationOptionsResult {
  readonly challengeId: string;
  readonly options: PublicKeyCredentialCreationOptionsJSON;
}

/** Authentication challenge and WebAuthn request options issued by Identity. */
export interface AuthenticationOptionsResult {
  readonly challengeId: string;
  readonly options: PublicKeyCredentialRequestOptionsJSON;
}

/** Result of revoking a passkey or session through Identity. */
export interface MutationResult {
  readonly revoked: boolean;
  readonly currentSessionRevoked: boolean;
}

/**
 * Bounded Identity HTTP failure safe for client-side control flow.
 *
 * @remarks The error intentionally retains only status and stable error code; backend
 * messages and protocol details are never copied into the browser error surface.
 */
export class IdentityApiError extends Error {
  /**
   * Creates a bounded Identity API error.
   *
   * @param status - HTTP response status.
   * @param code - Stable backend error code used for allowlisted UI mapping.
   */
  public constructor(
    public readonly status: number,
    public readonly code: string
  ) {
    super("Identity request was not accepted");
    this.name = "IdentityApiError";
  }
}

type Fetcher = (
  input: string | URL | Request,
  init?: RequestInit
) => Promise<Response>;

/**
 * Creates a same-origin client for the published Identity browser contracts.
 *
 * @param fetcher - Fetch implementation, replaceable by deterministic tests.
 * @param protectedView - Bind account management to the login which opened it.
 * @returns Typed operations for WebAuthn, passkeys, and sessions.
 * @throws {IdentityApiError} When Identity rejects a request or returns an error status.
 * @remarks Every request uses relative URLs and `credentials: "same-origin"`; callers
 * must supply explicit bearer or CSRF authority only to the operation that needs it.
 */
export function createIdentityApi(fetcher: Fetcher = globalThis.fetch.bind(globalThis), protectedView = false) {
  async function requestJson<T>(
    path: string,
    init: RequestInit = {}
  ): Promise<T> {
    if (protectedView) accountScope.check();
    const response = await fetcher(path, {
      ...init,
      credentials: "same-origin",
      headers: {
        accept: "application/json",
        ...(init.body === undefined ? {} : { "content-type": "application/json" }),
        ...init.headers
      }
    });
    const body = (await response.json().catch(() => ({}))) as { error?: unknown; currentSessionRevoked?: boolean } | null;
    // A successful self-revocation deliberately removes the cookie.
    const signedOut = init.method === "DELETE" && response.ok && body?.currentSessionRevoked === true;
    if (protectedView && !(signedOut && accountScope.current() === null)) accountScope.check();
    if (!response.ok) {
      throw new IdentityApiError(
        response.status,
        typeof body?.error === "string" ? body.error : "request_denied"
      );
    }
    return body as T;
  }

  return {
    /** Requests a challenge or confirms one account action, without creating a new session. */
    confirmationOptions(purpose:string,csrf:string) {
      return requestJson<AuthenticationOptionsResult>("/v1/security/confirm",{
        method:"POST",headers:{"x-csrf-token":csrf},body:JSON.stringify({purpose})
      });
    },
    /** Exchanges one user-verified passkey assertion for a single-action proof. */
    async confirm(purpose:string,csrf:string,challengeId:string,response:AuthenticationResponseJSON) {
      const result=await requestJson<{confirmation:string}>("/v1/security/confirm",{
        method:"POST",headers:{"x-csrf-token":csrf},body:JSON.stringify({purpose,assertion:{challengeId,response}})
      });
      if (!result.confirmation) throw new IdentityApiError(502,"missing_confirmation");
      return result.confirmation;
    },
    /** Reads masked server state, independently of the list of passkeys. */
    recoveryState() {
      return requestJson<{available:boolean;address:string|null;remaining:number;totp:boolean}>("/v1/security/recovery",{cache:"no-store"});
    },
    /** Calls only the recovery operations owned by this exact Identity origin. */
    recovery<T>(path:"security/email"|"security/email/verify"|"security/recovery"|"security/totp/setup"|"security/totp/verify"|"recovery/email"|"recovery/email/verify"|"recovery/complete",
      data:Record<string,unknown>,csrf?:string,proof?:string) {
      return requestJson<T>("/v1/"+path,{method:"POST",cache:"no-store",body:JSON.stringify(data),
        headers:{...(csrf?{"x-csrf-token":csrf}:{}),...(proof?{"x-passkey-confirmation":proof}:{})}});
    },
    /** Requests registration options with either enrollment bearer or session CSRF authority. */
    registrationOptions(authority: { bearer?: string; csrf?: string }) {
      return requestJson<RegistrationOptionsResult>("/v1/webauthn/registration/options", {
        method: "POST",
        headers: {
          ...(authority.bearer ? { authorization: `Bearer ${authority.bearer}` } : {}),
          ...(authority.csrf ? { "x-csrf-token": authority.csrf } : {})
        }
      });
    },
    /** Verifies a completed registration ceremony using the same explicit authority. */
    verifyRegistration(input: {
      bearer?: string;
      csrf?: string;
      challengeId: string;
      label?: string;
      language?: "en" | "ru";
      response: RegistrationResponseJSON;
    }) {
      return requestJson<{ accountId: string; credentialId: string }>(
        "/v1/webauthn/registration/verify",
        {
          method: "POST",
          headers: {
            ...(input.bearer ? { authorization: `Bearer ${input.bearer}` } : {}),
            ...(input.csrf ? { "x-csrf-token": input.csrf } : {})
          },
          body: JSON.stringify({
            challengeId: input.challengeId,
            ...(input.language ? { language: input.language } : {}),
            ...(input.label ? { label: input.label } : {}),
            response: input.response
          })
        }
      );
    },
    /** Requests options for discoverable-passkey authentication. */
    authenticationOptions() {
      return requestJson<AuthenticationOptionsResult>(
        "/v1/webauthn/authentication/options",
        { method: "POST" }
      );
    },
    /** Verifies authentication and asks Identity to establish its browser cookies. */
    verifyAuthentication(challengeId: string, response: AuthenticationResponseJSON) {
      return requestJson<{ expiresAt: string }>(
        "/v1/webauthn/authentication/verify",
        { method: "POST", body: JSON.stringify({ challengeId, response }) }
      );
    },
    /** Reads the current profile independently of security management. */
    async currentProfile() {
      const result = await requestJson<{ displayName: string; language: "en" | "ru" }>(
        "/v1/profile", { cache: "no-store" }
      );
      if (typeof result.displayName !== "string" || !["ru", "en"].includes(result.language)) {
        throw new IdentityApiError(502, "invalid_profile");
      }
      return result;
    },
    /** Lists active passkeys from server-owned Identity state. */
    listPasskeys() {
      return requestJson<PasskeyList>("/v1/security/passkeys");
    },
    /** Saves the account language using a fresh session-bound CSRF credential. */
    setLanguage(language: "en" | "ru", csrf: string) {
      return requestJson<{ language: "en" | "ru"; signInUrl: string | null }>(
        "/v1/security/language",
        { method: "PATCH", headers: { "x-csrf-token": csrf }, body: JSON.stringify({ language }) }
      );
    },
    /** Renames one passkey with the current session-bound CSRF credential. */
    renamePasskey(credentialId: string, label: string, csrf: string) {
      return requestJson<{ id: string; label: string }>(
        `/v1/security/passkeys/${encodeURIComponent(credentialId)}`,
        {
          method: "PATCH",
          headers: { "x-csrf-token": csrf },
          body: JSON.stringify({ label })
        }
      );
    },
    /** Revokes one passkey with the current session-bound CSRF credential. */
    revokePasskey(credentialId: string, csrf: string) {
      return requestJson<MutationResult>(
        `/v1/security/passkeys/${encodeURIComponent(credentialId)}`,
        { method: "DELETE", headers: { "x-csrf-token": csrf } }
      );
    },
    /** Lists active sessions from server-owned Identity state. */
    listSessions() {
      return requestJson<SessionList>("/v1/security/sessions", {
        cache: "no-store", signal: AbortSignal.timeout(15000)
      });
    },
    /** Revokes one session with the current session-bound CSRF credential. */
    revokeSession(sessionId: string, csrf: string, confirmation?:string) {
      return requestJson<MutationResult>(
        `/v1/security/sessions/${encodeURIComponent(sessionId)}`,
        {
          method: "DELETE",
          signal: AbortSignal.timeout(15000),
          headers: { "x-csrf-token": csrf, ...(confirmation ? { "x-passkey-confirmation": confirmation } : {}) }
        }
      );
    }
  };
}

/** Public same-origin Identity client contract returned by {@link createIdentityApi}. */
export type IdentityApi = ReturnType<typeof createIdentityApi>;

/** Session-bound variant for authenticated screens, never for establishing a new login. */
export function createAccountApi() {
  accountScope.check();
  return createIdentityApi(undefined, true);
}
