import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";

import { loadIdentityConfig } from "../src/config.js";

describe("loadIdentityConfig", () => {
  it("rejects partial SMTP settings, invalid addresses and a missing production service key", () => {
    const base = {
      NODE_ENV: "production", DATABASE_URL: "postgresql://localhost/fixture",
      IDENTITY_PUBLIC_ORIGIN: "https://identity.example.test", WEBAUTHN_RP_ID: "identity.example.test",
      IDENTITY_TOTP_ACTIVE_KEY_ID: "v1", IDENTITY_TOTP_ENCRYPTION_KEYS: "configured",
      IDENTITY_OAUTH_ACTIVE_SIGNING_KEY_ID: "v1", IDENTITY_OAUTH_SIGNING_KEYS: "configured",
      IDENTITY_OAUTH_COOKIE_KEYS: "configured", IDENTITY_OAUTH_RESOURCE: "https://app.example.test/api/mcp"
    };
    expect(() => loadIdentityConfig(base)).toThrow("BROWSER_AUTH_SERVICE_KEY");
    const complete = {
      ...base, BROWSER_AUTH_SERVICE_KEY: randomBytes(32).toString("base64url"),
      IDENTITY_SMTP_HOST: "mail.example.test", IDENTITY_SMTP_PORT: "465",
      IDENTITY_SMTP_FROM: "sender@example.test", IDENTITY_SMTP_USER: "local",
      IDENTITY_SMTP_PASSWORD: randomBytes(32).toString("hex")
    };
    expect(() => loadIdentityConfig(complete)).not.toThrow();
    for (const name of Object.keys(complete).filter(name => name.startsWith("IDENTITY_SMTP_"))) {
      expect(() => loadIdentityConfig({ ...complete, [name]: undefined })).toThrow("Incomplete recovery mail");
    }
    expect(() => loadIdentityConfig({ ...complete, IDENTITY_SMTP_FROM: "a@example.test\nb@example.test" })).toThrow();
  });

  it("applies safe local defaults", () => {
    expect(
      loadIdentityConfig({
        DATABASE_URL: "postgresql://identity:identity@127.0.0.1:5432/identity",
        IDENTITY_PUBLIC_ORIGIN: "http://identity.localhost",
        WEBAUTHN_RP_ID: "identity.localhost"
      })
    ).toEqual({
      NODE_ENV: "development",
      HOST: "0.0.0.0",
      PORT: 3_000,
      DATABASE_URL: "postgresql://identity:identity@127.0.0.1:5432/identity",
      DATABASE_POOL_MAX: 10,
      IDENTITY_PUBLIC_ORIGIN: "http://identity.localhost",
      WEBAUTHN_RP_ID: "identity.localhost",
      WEBAUTHN_RP_NAME: "Shape of You",
      IDENTITY_OAUTH_ISSUANCE_DISABLED: "false",
      LOG_LEVEL: "info",
      SHUTDOWN_TIMEOUT_MS: 10_000
    });
  });

  it("requires an Identity-owned database URL", () => {
    expect(() => loadIdentityConfig({})).toThrow(
      "Invalid Identity runtime configuration"
    );
  });

  it("rejects a non-PostgreSQL database URL", () => {
    expect(() =>
      loadIdentityConfig({
        DATABASE_URL: "https://example.test",
        IDENTITY_PUBLIC_ORIGIN: "http://identity.localhost",
        WEBAUTHN_RP_ID: "identity.localhost"
      })
    ).toThrow("Invalid Identity runtime configuration");
  });

  it("rejects an invalid port", () => {
    expect(() =>
      loadIdentityConfig({
        DATABASE_URL: "postgresql://identity:identity@127.0.0.1:5432/identity",
        IDENTITY_PUBLIC_ORIGIN: "http://identity.localhost",
        WEBAUTHN_RP_ID: "identity.localhost",
        PORT: "0"
      })
    ).toThrow("Invalid Identity runtime configuration");
  });

  it("requires the RP ID to match the exact public origin hostname", () => {
    expect(() =>
      loadIdentityConfig({
        DATABASE_URL: "postgresql://identity:identity@127.0.0.1:5432/identity",
        IDENTITY_PUBLIC_ORIGIN: "https://identity.example.test",
        WEBAUTHN_RP_ID: "example.test"
      })
    ).toThrow("WEBAUTHN_RP_ID");
  });

  it("requires HTTPS for the production Identity origin", () => {
    expect(() =>
      loadIdentityConfig({
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://identity:identity@127.0.0.1:5432/identity",
        IDENTITY_PUBLIC_ORIGIN: "http://identity.example.test",
        WEBAUTHN_RP_ID: "identity.example.test",
        IDENTITY_TOTP_ACTIVE_KEY_ID: "v1",
        IDENTITY_TOTP_ENCRYPTION_KEYS: "configured",
        IDENTITY_OAUTH_ACTIVE_SIGNING_KEY_ID: "v1",
        IDENTITY_OAUTH_SIGNING_KEYS: "configured",
        IDENTITY_OAUTH_COOKIE_KEYS: "configured",
        IDENTITY_OAUTH_RESOURCE: "https://api.example.test/mcp"
      })
    ).toThrow("must use https in production");
  });

  it("requires OAuth and TOTP key rings before production startup", () => {
    expect(() =>
      loadIdentityConfig({
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://identity:identity@127.0.0.1:5432/identity",
        IDENTITY_PUBLIC_ORIGIN: "https://identity.example.test",
        WEBAUTHN_RP_ID: "identity.example.test"
      })
    ).toThrow("production requires");
  });

  it("requires both TOTP key-ring settings when recovery is enabled", () => {
    expect(() =>
      loadIdentityConfig({
        DATABASE_URL: "postgresql://identity:identity@127.0.0.1:5432/identity",
        IDENTITY_PUBLIC_ORIGIN: "http://identity.localhost",
        WEBAUTHN_RP_ID: "identity.localhost",
        IDENTITY_TOTP_ACTIVE_KEY_ID: "v1"
      })
    ).toThrow("must be supplied together");
  });

  it("requires the complete OAuth runtime configuration", () => {
    expect(() =>
      loadIdentityConfig({
        DATABASE_URL: "postgresql://identity:identity@127.0.0.1:5432/identity",
        IDENTITY_PUBLIC_ORIGIN: "http://identity.localhost",
        WEBAUTHN_RP_ID: "identity.localhost",
        IDENTITY_OAUTH_ACTIVE_SIGNING_KEY_ID: "v1"
      })
    ).toThrow("all OAuth runtime settings must be supplied together");
  });

  it("accepts a complete local OAuth runtime configuration", () => {
    expect(
      loadIdentityConfig({
        DATABASE_URL: "postgresql://identity:identity@127.0.0.1:5432/identity",
        IDENTITY_PUBLIC_ORIGIN: "http://identity.localhost",
        WEBAUTHN_RP_ID: "identity.localhost",
        IDENTITY_OAUTH_ACTIVE_SIGNING_KEY_ID: "v1",
        IDENTITY_OAUTH_SIGNING_KEYS: "{\"v1\":\"private-key\"}",
        IDENTITY_OAUTH_COOKIE_KEYS: "[\"cookie-key\"]",
        IDENTITY_OAUTH_RESOURCE: "http://api.localhost:3000/mcp"
      })
    ).toMatchObject({
      IDENTITY_OAUTH_ACTIVE_SIGNING_KEY_ID: "v1",
      IDENTITY_OAUTH_RESOURCE: "http://api.localhost:3000/mcp"
    });
  });

  it("requires complete and bounded signing-key rotation windows", () => {
    const base = {
      DATABASE_URL: "postgresql://identity:identity@127.0.0.1:5432/identity",
      IDENTITY_PUBLIC_ORIGIN: "http://identity.localhost",
      WEBAUTHN_RP_ID: "identity.localhost"
    };
    expect(() => loadIdentityConfig({
      ...base,
      IDENTITY_OAUTH_PUBLICATION_DELAY_SECONDS: "660"
    })).toThrow("must be supplied together");
    expect(() => loadIdentityConfig({
      ...base,
      IDENTITY_OAUTH_PUBLICATION_DELAY_SECONDS: "660",
      IDENTITY_OAUTH_VERIFICATION_OVERLAP_SECONDS: "599"
    })).toThrow(">=660");
    expect(loadIdentityConfig({
      ...base,
      IDENTITY_OAUTH_PUBLICATION_DELAY_SECONDS: "660",
      IDENTITY_OAUTH_VERIFICATION_OVERLAP_SECONDS: "660"
    })).toMatchObject({
      IDENTITY_OAUTH_PUBLICATION_DELAY_SECONDS: 660,
      IDENTITY_OAUTH_VERIFICATION_OVERLAP_SECONDS: 660
    });
  });

  it("requires OAuth configuration for emergency JWKS-only mode", () => {
    expect(() => loadIdentityConfig({
      DATABASE_URL: "postgresql://identity:identity@127.0.0.1:5432/identity",
      IDENTITY_PUBLIC_ORIGIN: "http://identity.localhost",
      WEBAUTHN_RP_ID: "identity.localhost",
      IDENTITY_OAUTH_ISSUANCE_DISABLED: "true"
    })).toThrow("JWKS-only mode requires");
  });
});
