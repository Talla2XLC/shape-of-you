import { z } from "zod";

const oauthKeyIdPattern = /^[A-Za-z0-9._-]{1,64}$/;

/**
 * Parses the deployment-owned emergency deny policy for Identity JWT keys.
 *
 * @param serialized - Versioned JSON policy or undefined for an empty policy.
 * @returns Key identifiers rejected before JWT verification.
 * @throws Error when the version, shape, or key identifiers are invalid.
 */
export function parseIdentityOAuthDeniedKids(
  serialized: string | undefined
): ReadonlySet<string> {
  if (serialized === undefined) return new Set();
  let value: unknown;
  try {
    value = JSON.parse(serialized) as unknown;
  } catch {
    throw new Error("Identity OAuth denied-kid policy must be valid JSON");
  }
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).sort().join(",") !== "kids,version" ||
    !("version" in value) ||
    value.version !== 1 ||
    !("kids" in value) ||
    !Array.isArray(value.kids) ||
    value.kids.length > 100 ||
    !value.kids.every(
      (kid) => typeof kid === "string" && oauthKeyIdPattern.test(kid)
    ) ||
    new Set(value.kids).size !== value.kids.length
  ) {
    throw new Error("Identity OAuth denied-kid policy is invalid");
  }
  return new Set(value.kids);
}

const environmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().min(1).default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3_000),
  DATABASE_URL: z
    .string()
    .url()
    .refine(
      (value) =>
        value.startsWith("postgresql://") || value.startsWith("postgres://"),
      "DATABASE_URL must use the PostgreSQL protocol"
    ),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  PERSON_CONTEXT_MODE: z.enum(["synthetic", "authenticated"]),
  SYNTHETIC_PERSON_ID: z.string().uuid().optional(),
  IDENTITY_OAUTH_ISSUER: z.string().url().optional(),
  IDENTITY_OAUTH_JWKS_URI: z.string().url().optional(),
  BROWSER_AUTH_SERVICE_KEY: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/).optional(),
  IDENTITY_OAUTH_RESOURCE: z.string().url().optional(),
  IDENTITY_OAUTH_DENIED_KIDS: z.string().max(8_192).optional()
    .superRefine((value, context) => {
      try {
        parseIdentityOAuthDeniedKids(value);
      } catch {
        context.addIssue({
          code: "custom",
          message: "Identity OAuth denied-kid policy is invalid"
        });
      }
    }),
  API_BROWSER_ORIGIN: z.string().url().optional(),
  API_BROWSER_OAUTH_CLIENT_ID: z.string().min(1).max(128).optional(),
  API_BROWSER_SESSION_KEYS: z
    .string()
    .min(32)
    .refine(
      (value) =>
        value
          .split(",")
          .map((key) => key.trim())
          .every((key) => key.length >= 32),
      "API_BROWSER_SESSION_KEYS must contain one or more keys of at least 32 characters"
    )
    .optional(),
  INTERVALS_ICU_CLIENT_ID: z.string().min(1).max(128).optional(),
  INTERVALS_ICU_CLIENT_SECRET: z.string().min(16).max(1024).optional(),
  INTERVALS_ICU_REDIRECT_URI: z
    .string()
    .url()
    .refine(
      (value) => value.startsWith("https://"),
      "INTERVALS_ICU_REDIRECT_URI must use HTTPS"
    )
    .optional(),
  INTEGRATION_ENCRYPTION_KEY_RING: z.string().min(1).optional(),
  INTEGRATION_ENCRYPTION_ACTIVE_KEY_ID: z.string().min(1).max(64).optional(),
  SHUTDOWN_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(100)
    .max(60_000)
    .default(10_000)
}).superRefine((environment, context) => {
  if (
    environment.PERSON_CONTEXT_MODE === "synthetic" &&
    !environment.SYNTHETIC_PERSON_ID
  ) {
    context.addIssue({
      code: "custom",
      path: ["SYNTHETIC_PERSON_ID"],
      message: "SYNTHETIC_PERSON_ID is required in synthetic mode"
    });
  }
  const oauthSettings = [
    environment.IDENTITY_OAUTH_ISSUER,
    environment.IDENTITY_OAUTH_JWKS_URI,
    environment.IDENTITY_OAUTH_RESOURCE
  ];
  if (oauthSettings.some(Boolean) && !oauthSettings.every(Boolean)) {
    context.addIssue({
      code: "custom",
      path: ["IDENTITY_OAUTH_ISSUER"],
      message: "Identity OAuth issuer, JWKS URI, and resource must be supplied together"
    });
  }
  if (environment.PERSON_CONTEXT_MODE === "authenticated" && !oauthSettings.every(Boolean)) {
    context.addIssue({
      code: "custom",
      path: ["IDENTITY_OAUTH_ISSUER"],
      message: "Identity OAuth settings are required in authenticated mode"
    });
  }
  const browserSettings = [
    environment.API_BROWSER_ORIGIN,
    environment.API_BROWSER_OAUTH_CLIENT_ID,
    environment.API_BROWSER_SESSION_KEYS
  ];
  const serviceKey = environment.BROWSER_AUTH_SERVICE_KEY;
  if (environment.PERSON_CONTEXT_MODE === "authenticated" &&
      (!serviceKey || environment.API_BROWSER_SESSION_KEYS?.split(",").some(key => key.trim() === serviceKey))) {
    context.addIssue({
      code: "custom",
      path: ["BROWSER_AUTH_SERVICE_KEY"],
      message: "Authenticated requests require a dedicated Identity verification credential"
    });
  }
  if (browserSettings.some(Boolean) && !browserSettings.every(Boolean)) {
    context.addIssue({
      code: "custom",
      path: ["API_BROWSER_ORIGIN"],
      message: "Browser origin, OAuth client id, and session keys must be supplied together"
    });
  }
  if (environment.PERSON_CONTEXT_MODE === "authenticated" && !browserSettings.every(Boolean)) {
    context.addIssue({
      code: "custom",
      path: ["API_BROWSER_ORIGIN"],
      message: "Browser OAuth settings are required in authenticated mode"
    });
  }
  const integrationSettings = [
    environment.INTERVALS_ICU_CLIENT_ID,
    environment.INTERVALS_ICU_CLIENT_SECRET,
    environment.INTERVALS_ICU_REDIRECT_URI
  ];
  const encryptionSettings = [environment.INTEGRATION_ENCRYPTION_KEY_RING, environment.INTEGRATION_ENCRYPTION_ACTIVE_KEY_ID];
  if (encryptionSettings.some(Boolean) && !encryptionSettings.every(Boolean)) {
    context.addIssue({ code: "custom", path: ["INTEGRATION_ENCRYPTION_KEY_RING"], message: "Integration encryption key ring and active key ID must be supplied together" });
  }
  if (integrationSettings.some(Boolean) && (!integrationSettings.every(Boolean) || !encryptionSettings.every(Boolean))) {
    context.addIssue({
      code: "custom",
      path: ["INTERVALS_ICU_CLIENT_ID"],
      message: "Intervals.icu credentials, exact redirect URI, and integration encryption key ring must be supplied together"
    });
  }
});

/** Validated runtime configuration shared by deployable applications. */
export type AppConfig = z.infer<typeof environmentSchema>;

/**
 * Validates and normalizes process environment values into application config.
 *
 * @param environment - Environment values to validate.
 * @returns Parsed configuration with defaults applied.
 * @throws Error when a required value is missing or invalid.
 */
export function loadConfig(
  environment: NodeJS.ProcessEnv = process.env
): AppConfig {
  const parsed = environmentSchema.safeParse(environment);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid runtime configuration: ${details}`);
  }

  return parsed.data;
}
