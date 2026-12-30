import { randomBytes, randomInt } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { createRecoveryMailer, verifyRecoveryMail } from "../src/authentication/recovery-mail.js";
import { mailCopy } from "../src/authentication/recovery-mail-copy.js";
import { loadIdentityConfig } from "../src/config.js";

const smtp = vi.hoisted(() => ({ sendMail: vi.fn(), verify: vi.fn() }));
vi.mock("nodemailer", () => ({ createTransport: (options: { secure: boolean; forceAuth: boolean }) => {
  expect(options.secure && options.forceAuth).toBe(true);
  return smtp;
} }));

const base = {
  DATABASE_URL: "postgresql://localhost/fixture", IDENTITY_PUBLIC_ORIGIN: "https://identity.example.test",
  WEBAUTHN_RP_ID: "identity.example.test"
};
const config = loadIdentityConfig({
  ...base, IDENTITY_SMTP_HOST: "mail.example.test", IDENTITY_SMTP_PORT: "465",
  IDENTITY_SMTP_FROM: "sender@example.test", IDENTITY_SMTP_USER: "fixture",
  IDENTITY_SMTP_PASSWORD: randomBytes(32).toString("hex")
});

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

it("keeps the single-use code in the localized body and out of the subject", async () => {
  const send = createRecoveryMailer(config)!;
  const code = String(randomInt(100000)).padStart(6, "0");
  for (const language of ["ru", "en"] as const) {
    for (const purpose of ["enroll", "recover", "changed", "replaced"] as const) {
      const challenge = purpose === "enroll" || purpose === "recover";
      smtp.sendMail.mockImplementationOnce(async ({ envelope }) => ({ accepted: envelope.to }));
      await send("local@example.test", purpose, challenge ? code : undefined, language);
      // Assert only sanitized facts. A failed test must never print a body or challenge.
      const { subject, text, html, envelope, attachments } = smtp.sendMail.mock.lastCall![0] as {
        subject: string;
        text: string;
        html: string;
        envelope: { to: string[] };
        attachments: { cid: string; content: Buffer; contentDisposition: string }[];
      };
      const copy = mailCopy[language];
      const message = copy[purpose];
      const visible = html.slice(html.indexOf("<table")).replace(/<[^>]+>/g, "");
      const parts = "action" in message
        ? [message.action, message.detail, message.advice, copy.unexpected]
        : [copy.expiry, copy.secret, copy.ignore];
      const context = language + " " + purpose;

      expect(envelope.to, context).toEqual(["local@example.test"]);
      expect(subject.endsWith(message.subject) && !subject.includes(code), context).toBe(true);
      expect(html.includes('<html lang="' + language + '">') && html.includes(message.snippet), context).toBe(true);
      expect(html.slice(0, html.indexOf("<table")).includes(code), context).toBe(false);
      expect(/[а-яё]/i.test(text), context).toBe(language === "ru");
      for (const body of [text, visible]) {
        expect(body.split(code).length - 1, context).toBe(challenge ? 1 : 0);
        for (const part of [message.title, message.lead, ...parts]) {
          expect(body.includes(part), context).toBe(true);
        }
      }

      expect(/<script|<a\s|https?:|data:|file:/i.test(html), context).toBe(false);
      expect(html.includes("prefers-color-scheme:dark") && html.includes("max-width:520px"), context).toBe(true);
      const images = new Set(Array.from(html.matchAll(/src="cid:([^"]+)"/g), match => match[1]));
      expect(images.size, context).toBe(5);
      expect(attachments.length, context).toBe(images.size);
      for (const file of attachments) {
        expect(images.delete(file.cid), context).toBe(true);
        expect(file.content.length, context).toBeGreaterThan(0);
        expect(file.contentDisposition, context).toBe("inline");
      }
    }
  }
});

it("refuses missing or malformed digits and never sends codes with notifications", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const send = createRecoveryMailer(config)!;
  for (const code of [undefined, "", "<html>", "0".repeat(7), "0".repeat(5)]) {
    await expect(send("local@example.test", "recover", code, "en")).rejects.toThrow(/^Recovery mail unavailable$/);
  }
  await expect(send("local@example.test", "changed", "0".repeat(6), "ru")).rejects.toThrow(/^Recovery mail unavailable$/);
  expect(smtp.sendMail.mock.calls.length).toBe(0);
});

it("suppresses relay errors and refuses ambiguous recipients before sending", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const send = createRecoveryMailer(config)!;
  const failure = new Error("private relay diagnostic");
  smtp.verify.mockRejectedValueOnce(failure);
  await expect(verifyRecoveryMail(config)).rejects.toThrow(/^Recovery mail verification failed$/);
  await expect(send("a@example.test,b@example.test", "changed", undefined, "en")).rejects.toThrow();
  expect(smtp.sendMail).not.toHaveBeenCalled();
  smtp.sendMail.mockRejectedValueOnce(failure);
  await expect(send("local@example.test", "changed", undefined, "en")).rejects.toThrow(/^Recovery mail unavailable$/);
  expect(warn.mock.calls.every(([msg]) => msg === "Recovery mail delivery failed")).toBe(true);
  expect(createRecoveryMailer(loadIdentityConfig(base))).toBeUndefined();
});
