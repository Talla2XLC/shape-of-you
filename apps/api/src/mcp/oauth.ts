import {
  createRemoteJWKSet,
  errors,
  jwtVerify,
  type JWTPayload,
  type JWTVerifyGetKey
} from "jose";

import type { AuthorizedPerson } from "../storage/identity-subject-mapping-repository.js";
import { assertAllowedIdentityTokenKid } from "../identity/assert-allowed-token-kid.js";

export const MCP_READ_SCOPE = "person:read";
export const MCP_WEIGHT_WRITE_SCOPE = "weight:write";
export const MCP_BODY_MEASUREMENT_WRITE_SCOPE = "body-measurement:write";
export const MCP_MEAL_WRITE_SCOPE = "meal:write";
export const MCP_NUTRITION_TARGET_WRITE_SCOPE = "nutrition-target:write";
/** Allows updates to authorized Person-owned adaptive coaching rules. */
export const MCP_COACHING_RULES_WRITE_SCOPE = "coaching-rules:write";
/** Allows confirmed writes to the authorized Person's PhysicalGoal aggregate. */
export const MCP_PHYSICAL_GOAL_WRITE_SCOPE = "physical-goals:write";
export const MCP_WORKOUT_WRITE_SCOPE = "workout:write";
export const MCP_RECOVERY_WRITE_SCOPE = "recovery:write";
export const MCP_DAILY_CONTEXT_NOTE_WRITE_SCOPE = "daily-context-note:write";
export const MCP_PERSON_TIMEZONE_WRITE_SCOPE = "person-timezone:write";
export const MCP_DAILY_RECOMMENDATION_FEEDBACK_WRITE_SCOPE =
  "daily-recommendation-feedback:write";

export type McpOAuthErrorCode = "invalid_token" | "insufficient_scope";

/** A credential or permission failure that warrants a standard MCP challenge. */
export class McpAuthorizationError extends Error {
  public constructor(
    message: string,
    public readonly oauthError: McpOAuthErrorCode,
    public readonly reason: "missing_bearer" | "expired" | "invalid" | "subject_missing" |
      "scope_missing" | "mapping_missing" | "mapping_ambiguous" | "role_denied" | "unknown" = "unknown"
  ) {
    super(message);
  }
}

/** Verification could not finish. Deny the call without asking the client for new credentials. */
export class McpAuthorizationUnavailable extends Error {
  public constructor(public readonly reason: "jwks_unavailable" | "mapping_unavailable") {
    super("Authorization temporarily unavailable");
  }
}

/** Minimal API-owned lookup used after cryptographic token verification. */
export interface IdentitySubjectResolver {
  resolveAuthorizedPersons(
    issuer: string,
    subject: string
  ): Promise<readonly AuthorizedPerson[]>;
}

/** Authorization contract consumed by the MCP transport adapter. */
export interface McpAuthorizationBoundary {
  authorize(
    authorizationHeader: string | undefined,
    requiredScope: string,
    write: boolean
  ): Promise<AuthorizedPerson>;
}

/** OAuth verifier and API-local Person authorization boundary for MCP calls. */
export class McpAuthorizer implements McpAuthorizationBoundary {
  private readonly jwks: JWTVerifyGetKey;

  public constructor(
    private readonly issuer: string,
    jwksUri: string,
    private readonly resource: string,
    private readonly mappings: IdentitySubjectResolver,
    keyResolver: JWTVerifyGetKey = createRemoteJWKSet(
      new URL(jwksUri)
    ),
    private readonly deniedKids: ReadonlySet<string> = new Set(),
    private readonly checkGrant?: (subject:string,grant:string)=>Promise<boolean>
  ) {
    this.jwks = async (header, token) => {
      try {
        return await keyResolver(header, token);
      } catch (error) {
        // A successful lookup with no matching key is still a credential rejection.
        if (error instanceof errors.JWKSNoMatchingKey) throw error;
        throw new McpAuthorizationUnavailable("jwks_unavailable");
      }
    };
  }

  /** Verifies one bearer token and resolves exactly one authorized Person. */
  public async authorize(
    authorizationHeader: string | undefined,
    requiredScope: string,
    write: boolean
  ): Promise<AuthorizedPerson> {
    const token = parseBearerToken(authorizationHeader);
    let payload: JWTPayload;
    try {
      assertAllowedIdentityTokenKid(token, this.deniedKids);
      ({ payload } = await jwtVerify(token, this.jwks, {
        issuer: this.issuer,
        audience: this.resource,
        algorithms: ["ES256"]
      }));
    } catch (error) {
      if (error instanceof McpAuthorizationUnavailable) throw error;
      throw new McpAuthorizationError(
        "The OAuth access token is invalid",
        "invalid_token",
        error instanceof errors.JWTExpired ? "expired" : "invalid"
      );
    }

    if (!payload.sub) {
      throw new McpAuthorizationError(
        "The OAuth access token has no subject",
        "invalid_token", "subject_missing"
      );
    }
    if (this.checkGrant) {
      const active = typeof payload.soy_grant==="string" &&
        await this.checkGrant(payload.sub,payload.soy_grant).catch(()=>{throw new McpAuthorizationUnavailable("mapping_unavailable");});
      if(!active) throw new McpAuthorizationError("OAuth grant is not active","invalid_token","invalid");
    }
    const scopes = readScopes(payload);
    if (!scopes.has(requiredScope)) {
      throw new McpAuthorizationError(
        "The OAuth access token lacks the required scope",
        "insufficient_scope", "scope_missing"
      );
    }

    let persons: readonly AuthorizedPerson[];
    try {
      persons = await this.mappings.resolveAuthorizedPersons(this.issuer, payload.sub);
    } catch {
      throw new McpAuthorizationUnavailable("mapping_unavailable");
    }
    if (persons.length !== 1) {
      throw new McpAuthorizationError(
        "The Identity subject must resolve to exactly one active Person",
        "invalid_token", persons.length ? "mapping_ambiguous" : "mapping_missing"
      );
    }
    const person = persons[0]!;
    if (write && !person.roles.some((role) => role === "owner" || role === "editor")) {
      throw new McpAuthorizationError(
        "The active Person grant is read-only",
        "insufficient_scope", "role_denied"
      );
    }
    return person;
  }
}

function parseBearerToken(header: string | undefined): string {
  const match = /^Bearer ([^\s]+)$/i.exec(header ?? "");
  if (!match) {
    throw new McpAuthorizationError(
      "A bearer access token is required",
      "invalid_token", "missing_bearer"
    );
  }
  return match[1]!;
}

function readScopes(payload: JWTPayload): Set<string> {
  if (typeof payload.scope === "string") {
    return new Set(payload.scope.split(/\s+/u).filter(Boolean));
  }
  const scp = payload.scp;
  if (Array.isArray(scp) && scp.every((value) => typeof value === "string")) {
    return new Set(scp);
  }
  return new Set();
}
