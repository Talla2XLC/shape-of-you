import { z } from "zod";

const postgresqlUrlSchema = z
  .string()
  .url()
  .refine(
    (value) => ["postgres:", "postgresql:"].includes(new URL(value).protocol),
    {
      message: "must use the postgres or postgresql protocol"
    }
  );

const publicOriginSchema = z.string().url().superRefine((value, context) => {
  const url = new URL(value);
  if (url.origin !== value || url.username || url.password) {
    context.addIssue({
      code: "custom",
      message: "must be an exact origin without credentials, path, query, or fragment"
    });
  }
});

const identityEnvironmentSchema = z
  .object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  IDENTITY_TRUSTED_EDGE: z.literal("edge").optional(),
  HOST: z.string().min(1).default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3_000),
  DATABASE_URL: postgresqlUrlSchema,
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
  IDENTITY_PUBLIC_ORIGIN: publicOriginSchema,
  WEBAUTHN_RP_ID: z.string().min(1).max(253),
  WEBAUTHN_RP_NAME: z.string().min(1).max(100).default("Shape of You"),
  IDENTITY_TOTP_ACTIVE_KEY_ID: z.string().min(1).max(64).optional(),
  IDENTITY_TOTP_ENCRYPTION_KEYS: z.string().min(1).optional(),
  IDENTITY_OAUTH_ACTIVE_SIGNING_KEY_ID: z.string().min(1).max(64).optional(),
  IDENTITY_OAUTH_SIGNING_KEYS: z.string().min(1).optional(),
  IDENTITY_OAUTH_ISSUANCE_DISABLED: z.enum(["true", "false"]).default("false"),
  IDENTITY_OAUTH_PUBLICATION_DELAY_SECONDS: z.coerce.number().int().min(660).max(604_800).optional(),
  IDENTITY_OAUTH_VERIFICATION_OVERLAP_SECONDS: z.coerce.number().int().min(660).max(604_800).optional(),
  IDENTITY_OAUTH_COOKIE_KEYS: z.string().min(1).optional(),
  BROWSER_AUTH_SERVICE_KEY: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/).optional(),
  IDENTITY_SMTP_HOST: z.string().max(253).regex(/^[a-zA-Z0-9][a-zA-Z0-9.-]*[a-zA-Z0-9]$/).optional(),
  IDENTITY_SMTP_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  IDENTITY_SMTP_FROM: z.string().max(254).email().optional(),
  IDENTITY_SMTP_USER: z.string().min(1).max(512).regex(/^[^\r\n]+$/).optional(),
  IDENTITY_SMTP_PASSWORD: z.string().min(1).max(2048).regex(/^[^\r\n]+$/).optional(),
  IDENTITY_OAUTH_RESOURCE: z.string().url().optional(),
  IDENTITY_CHATGPT_REDIRECT_URI: z.string().min(1).optional(),
  IDENTITY_WEB_REDIRECT_URI: z.string().url().optional(),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  SHUTDOWN_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(100)
    .max(60_000)
    .default(10_000)
  })
  .superRefine((value, context) => {
    const smtp = [
      value.IDENTITY_SMTP_HOST, value.IDENTITY_SMTP_PORT, value.IDENTITY_SMTP_FROM,
      value.IDENTITY_SMTP_USER, value.IDENTITY_SMTP_PASSWORD
    ];
    if (smtp.some(Boolean) && !smtp.every(Boolean)) {
      context.addIssue({ code: "custom", path: ["IDENTITY_SMTP_HOST"], message: "Incomplete recovery mail configuration" });
    }
    if (
      Boolean(value.IDENTITY_TOTP_ACTIVE_KEY_ID) !==
      Boolean(value.IDENTITY_TOTP_ENCRYPTION_KEYS)
    ) {
      context.addIssue({
        code: "custom",
        path: ["IDENTITY_TOTP_ENCRYPTION_KEYS"],
        message: "must be supplied together with IDENTITY_TOTP_ACTIVE_KEY_ID"
      });
    }
    const oauthSettings = [
      value.IDENTITY_OAUTH_ACTIVE_SIGNING_KEY_ID,
      value.IDENTITY_OAUTH_SIGNING_KEYS,
      value.IDENTITY_OAUTH_COOKIE_KEYS,
      value.IDENTITY_OAUTH_RESOURCE
    ];
    if (oauthSettings.some(Boolean) && !oauthSettings.every(Boolean)) {
      context.addIssue({
        code: "custom",
        path: ["IDENTITY_OAUTH_SIGNING_KEYS"],
        message: "all OAuth runtime settings must be supplied together"
      });
    }
    if (value.IDENTITY_OAUTH_ISSUANCE_DISABLED === "true" && !oauthSettings.every(Boolean)) {
      context.addIssue({
        code: "custom",
        path: ["IDENTITY_OAUTH_ISSUANCE_DISABLED"],
        message: "JWKS-only mode requires the complete OAuth runtime configuration"
      });
    }
    if (
      Boolean(value.IDENTITY_OAUTH_PUBLICATION_DELAY_SECONDS) !==
      Boolean(value.IDENTITY_OAUTH_VERIFICATION_OVERLAP_SECONDS)
    ) {
      context.addIssue({
        code: "custom",
        path: ["IDENTITY_OAUTH_VERIFICATION_OVERLAP_SECONDS"],
        message: "OAuth rotation windows must be supplied together"
      });
    }
    if (value.NODE_ENV === "production") {
      if (!value.IDENTITY_TOTP_ACTIVE_KEY_ID || !value.IDENTITY_TOTP_ENCRYPTION_KEYS) {
        context.addIssue({
          code: "custom",
          path: ["IDENTITY_TOTP_ENCRYPTION_KEYS"],
          message: "production requires a TOTP encryption key ring"
        });
      }
      if (!oauthSettings.every(Boolean)) {
        context.addIssue({
          code: "custom",
          path: ["IDENTITY_OAUTH_SIGNING_KEYS"],
          message: "production requires the complete OAuth runtime configuration"
        });
      }
    }
  });

/** Validated runtime configuration owned by the Identity deployable. */
export type IdentityConfig = z.infer<typeof identityEnvironmentSchema>;

/**
 * Validates and normalizes Identity environment values.
 *
 * @param environment - Environment values to validate.
 * @returns Parsed Identity configuration with defaults applied.
 * @throws Error when a supplied value is invalid.
 */
export function loadIdentityConfig(
  environment: NodeJS.ProcessEnv = process.env
): IdentityConfig {
  const parsed = identityEnvironmentSchema.safeParse(environment);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid Identity runtime configuration: ${details}`);
  }

  const origin = new URL(parsed.data.IDENTITY_PUBLIC_ORIGIN);
  if (
    parsed.data.NODE_ENV === "production" &&
    origin.protocol !== "https:"
  ) {
    throw new Error(
      "Invalid Identity runtime configuration: IDENTITY_PUBLIC_ORIGIN: must use https in production"
    );
  }
  if (origin.hostname !== parsed.data.WEBAUTHN_RP_ID) {
    throw new Error(
      "Invalid Identity runtime configuration: WEBAUTHN_RP_ID: must equal the public origin hostname"
    );
  }
  if (parsed.data.NODE_ENV === "production" && !parsed.data.BROWSER_AUTH_SERVICE_KEY) {
    throw new Error("Invalid Identity runtime configuration: BROWSER_AUTH_SERVICE_KEY is required");
  }
  if (parsed.data.IDENTITY_OAUTH_RESOURCE) {
    const resource = new URL(parsed.data.IDENTITY_OAUTH_RESOURCE);
    if (
      resource.username ||
      resource.password ||
      resource.search ||
      resource.hash
    ) {
      throw new Error(
        "Invalid Identity runtime configuration: IDENTITY_OAUTH_RESOURCE: must not contain credentials, query, or fragment"
      );
    }
    if (
      parsed.data.NODE_ENV === "production" &&
      resource.protocol !== "https:"
    ) {
      throw new Error(
        "Invalid Identity runtime configuration: IDENTITY_OAUTH_RESOURCE: must use https in production"
      );
    }
  }

  return parsed.data;
}
