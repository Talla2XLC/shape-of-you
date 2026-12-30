import { createServer } from "node:net";
import { readFile } from "node:fs/promises";
import { createServer as createTlsServer } from "node:tls";
import { startIdentity } from "../../dist/server.js";
import { loadIdentityConfig } from "../../dist/config.js";
import { verifyRecoveryMail } from "../../dist/authentication/recovery-mail.js";

// Both listeners are test-only. The code stays in memory and the socket lives in the private test directory.
const { BROWSER_AUTH_E2E_MAIL_SOCKET: socket, BROWSER_AUTH_E2E_CERT: certificate, BROWSER_AUTH_E2E_KEY: key } = process.env;
if (process.env.NODE_ENV !== "test" || process.env.HOST !== "127.0.0.1" || !socket || !certificate || !key) {
  throw new Error("Local mail fixture requires an isolated browser test");
}
let pending;
let waiting;
function deliver() {
  if (!pending || !waiting) return;
  waiting.end(pending);
  waiting = pending = undefined;
}
const mailbox = createServer(client => {
  waiting = client;
  client.setTimeout(7000, () => client.destroy());
  client.on("close", () => { if (waiting === client) waiting = undefined; });
  deliver();
});
mailbox.listen(socket);
mailbox.unref();

// Read only the two text parts produced by our Nodemailer fixture, never image bytes.
function textPart(message, type) {
  const part = message.split(/\r\n--[^\r\n]+\r\n/).find(value =>
    value.toLowerCase().startsWith("content-type: text/" + type + ";"));
  if (!part) throw new Error("Missing mail alternative");
  const boundary = part.indexOf("\r\n\r\n");
  const headers = part.slice(0, boundary);
  const body = part.slice(boundary + 4);
  if (/content-transfer-encoding: base64/i.test(headers)) return Buffer.from(body, "base64").toString("utf8");
  if (!/content-transfer-encoding: quoted-printable/i.test(headers)) return body;
  const bytes = body.replace(/=\r\n/g, "").replace(/=([a-f\d]{2})/gi, (_, x) => String.fromCharCode(parseInt(x, 16)));
  return Buffer.from(bytes, "latin1").toString("utf8");
}

function receive(data) {
  const text = textPart(data, "plain");
  const html = textPart(data, "html");
  const code = text.match(/(?:^|\n)(\d{6})\r?\n/u)?.[1];
  if (code) {
    if (!/^<html lang="en">/m.test(html) || !/^(Confirm your email|Recover your account)/.test(text)) {
      throw new Error("Unexpected locale");
    }
    if (!html.replace(/<[^>]+>/g, "").includes(code)) throw new Error("Mail alternatives disagree");
    pending = code;
    deliver();
  }
}

// Minimal loopback SMTP sink. Nothing is forwarded and no message or authentication value is logged.
const relay = createTlsServer({ cert: await readFile(certificate), key: await readFile(key) }, client => {
  let buffer = "";
  let authenticated = false;
  let accepted = false;
  let message = null;
  const reply = line => client.write(line + "\r\n");
  client.setEncoding("utf8");
  client.setTimeout(10000, () => client.destroy());
  client.on("error", () => client.destroy());
  reply("220 localhost");
  client.on("data", chunk => {
    buffer += chunk;
    while (buffer.includes("\r\n")) {
      const offset = buffer.indexOf("\r\n");
      const line = buffer.slice(0, offset);
      buffer = buffer.slice(offset + 2);
      if (message !== null) {
        if (line !== ".") { message += line + "\r\n"; continue; }
        receive(message);
        message = null;
        reply("250 received");
      } else if (line.startsWith("EHLO ")) reply("250-localhost\r\n250 AUTH PLAIN");
      else if (line.startsWith("AUTH PLAIN ")) {
        const auth = Buffer.from(line.slice(11), "base64").toString("utf8").split("\0");
        authenticated = auth[1] === process.env.IDENTITY_SMTP_USER && auth[2] === process.env.IDENTITY_SMTP_PASSWORD;
        reply(authenticated ? "235 authenticated" : "535 failed");
      } else if (line === "QUIT") client.end("221 bye\r\n");
      else if (!authenticated) reply("530 authentication required");
      else if (line === "MAIL FROM:<sender@example.test>") reply("250 ok");
      else if (line === "RCPT TO:<local@example.test>") { accepted = true; reply("250 ok"); }
      else if (line === "DATA" && accepted) { message = ""; reply("354 send"); }
      else reply("550 refused");
    }
  });
});
await new Promise(resolve => relay.listen(Number(process.env.IDENTITY_SMTP_PORT), "127.0.0.1", resolve));
relay.unref();
const config = loadIdentityConfig();
await verifyRecoveryMail(config);
await startIdentity();
