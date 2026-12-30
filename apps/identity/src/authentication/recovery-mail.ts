import { createTransport } from "nodemailer";
import { z } from "zod";
import type { IdentityConfig } from "../config.js";
import { createRecoveryTemplate } from "./recovery-mail-template.js";

/** Sends one challenge or security notification. Rejects with a sanitized error on relay failure. */
export type RecoveryMailer = (
  address: string,
  purpose: "enroll" | "recover" | "changed" | "replaced",
  code: string | undefined,
  language: "en" | "ru"
) => Promise<void>;

function transport(config: IdentityConfig) {
  return createTransport({
    host: config.IDENTITY_SMTP_HOST,
    port: config.IDENTITY_SMTP_PORT,
    secure: true,
    forceAuth: true,
    tls: { minVersion: "TLSv1.2", rejectUnauthorized: true },
    auth: { user: config.IDENTITY_SMTP_USER, pass: config.IDENTITY_SMTP_PASSWORD },
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 10000,
    dnsTimeout: 5000,
    disableFileAccess: true,
    disableUrlAccess: true,
    logger: false,
    debug: false
  });
}

/** Checks TLS and relay authentication before deployment without sending mail. */
export async function verifyRecoveryMail(config: IdentityConfig): Promise<void> {
  if (!config.IDENTITY_SMTP_HOST) throw new Error("Recovery mail is not configured");
  try {
    await transport(config).verify();
  } catch {
    throw new Error("Recovery mail verification failed");
  }
}

/** Uses validated Identity-only configuration. No transport is opened until delivery. */
export function createRecoveryMailer(config: IdentityConfig): RecoveryMailer | undefined {
  const from = config.IDENTITY_SMTP_FROM;
  if (!from || !config.IDENTITY_SMTP_HOST) return undefined;
  const smtp = transport(config);
  const render = createRecoveryTemplate();
  return async (address, purpose, code, language) => {
    try {
      const target = z.string().max(254).email().parse(address);
      const result = await smtp.sendMail({
        from: { name: "Shape of You", address: from },
        to: { name: "", address: target },
        envelope: { from, to: [target] },
        ...render(purpose, code, language)
      });
      if (result.accepted.length !== 1) throw new Error("Delivery refused");
    } catch {
      console.warn("Recovery mail delivery failed");
      throw new Error("Recovery mail unavailable");
    }
  };
}
