import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mailCopy } from "./recovery-mail-copy.js";
import type { RecoveryMailer } from "./recovery-mail.js";

type Purpose = Parameters<RecoveryMailer>[1];
type Language = Parameters<RecoveryMailer>[3];

function asset(name: string) {
  return readFileSync(new URL(`../../assets/email/${name}`, import.meta.url));
}

const styles = `
  :root { color-scheme:light dark; supported-color-schemes:light dark }
  table { border-spacing:0; mso-table-lspace:0; mso-table-rspace:0 }
  @media only screen and (max-width:520px) {
    .outer { padding:0!important }
    .content { padding:0 22px!important }
    .heading { font-size:31px!important; line-height:35px!important }
    .brand { width:144px!important }
    .category { font-size:12px!important }
    .lead { font-size:16px!important; line-height:24px!important }
    .code { font-size:36px!important; letter-spacing:5px!important }
    .action { padding:17px 14px!important }
    .note { font-size:14px!important; line-height:21px!important }
    .card { border-radius:0!important }
  }
  @media only screen and (max-width:359px) {
    .content { padding:0 16px!important }
    .brand { width:128px!important }
    .heading { font-size:28px!important; line-height:32px!important }
    .icon { display:none!important }
  }
  @media (prefers-color-scheme:dark) {
    body,.outer { background:#19151c!important }
    .card { background:#2a212c!important }
    .ink { color:#fff5ee!important }
    .lead { color:#ecdee3!important }
    .muted { color:#cebbc8!important }
    .bar { border-color:#50404f!important }
    .light { display:none!important }
    .dark { display:block!important; max-height:none!important; overflow:visible!important }
    .challenge { background:#51302c!important; color:#ffad90!important }
    .changed { background:#413254!important; color:#ddc7ff!important }
    .replaced { background:#263e39!important; color:#a5e4c4!important }
    .scene { filter:brightness(.86) saturate(1.13) }
  }
`;

const table = 'role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%"';

/**
 * Loads only packaged images once per configured mailer. Each render creates an
 * isolated MIME message. Only fixed translations and validated digits enter HTML.
 * Throws before submission on a missing asset or inconsistent challenge.
 */
export function createRecoveryTemplate() {
  const images = {
    light: asset("logo-light.png"),
    dark: asset("logo-dark.png"),
    track: asset("track.jpg"),
    shield: asset("shield.png"),
    clock: asset("clock.png"),
    changed: asset("changed.png"),
    replaced: asset("replaced.png")
  };

  return (purpose: Purpose, code: string | undefined, language: Language) => {
    const t = mailCopy[language];
    const m = t[purpose];
    const id = randomUUID();
    const cid = (key: keyof typeof images) => `${key}.${id}@shape-of-you.invalid`;
    const illustration = "action" in m ? (purpose === "changed" ? "changed" : "replaced") : "clock";
    const files = ["light", "dark", "track", "shield", illustration] as const;
    const attachments = files.map(key => ({
      filename: key === "track" ? "track.jpg" : `${key}.png`,
      content: images[key],
      contentType: key === "track" ? "image/jpeg" : "image/png",
      contentDisposition: "inline" as const,
      cid: cid(key)
    }));

    let callout: string;
    let text: string;
    let warning: string;
    let advice: string;
    if ("action" in m) {
      if (code !== undefined) throw new Error("Unexpected code");
      text = `${m.action}\n${m.detail}`;
      warning = t.unexpected;
      advice = m.advice;
      const palette = purpose === "changed" ? "background:#eee8fb;color:#5b3a83" : "background:#e2efe3;color:#2c634b";
      callout = `<td class="action ${purpose}" style="${palette};border-radius:18px;padding:21px">
        <table ${table}><tr>
          <td class="icon" width="39" valign="top"><img width="24" src="cid:${cid(illustration)}" alt=""></td>
          <td style="font-size:17px;line-height:23px">
            <strong>${m.action}</strong>
            <p class="ink" style="margin:5px 0 0;font-size:16px;color:#341f32">${m.detail}</p>
          </td>
        </tr></table>
      </td>`;
    } else {
      if (typeof code !== "string" || !/^\d{6}$/.test(code)) throw new Error("Invalid code");
      text = `${code}\n\n${t.expiry}`;
      warning = t.secret;
      advice = t.ignore;
      callout = `<td class="challenge" align="center" style="background:#ffe7d7;color:#9b321d;border-radius:18px;padding:18px 8px">
        <div class="ink code" dir="ltr" style="color:#341f32;font:bold 46px/51px Menlo,Consolas,monospace;letter-spacing:6px;white-space:nowrap;user-select:all">${code.slice(0,3)}<span style="padding-left:0.24em">${code.slice(3)}</span></div>
        <p style="margin:8px 0 0;font-size:14px;line-height:21px;font-weight:600"><img width="16" src="cid:${cid("clock")}" alt="" style="vertical-align:middle">&nbsp; ${t.expiry}</p>
      </td>`;
    }

    // Pad the inbox preview with invisible characters before the message body.
    const html = `<!doctype html>
<html lang="${language}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">
<title>${m.subject}</title><style>${styles}</style></head>
<body style="margin:0;padding:0;background:#faf6ef">
<div aria-hidden="true" style="display:none;max-height:0;overflow:hidden;mso-hide:all">${m.snippet}${"&zwnj;&nbsp;".repeat(80)}</div>
<table ${table}><tr><td class="outer" align="center" style="padding:30px 12px;background:#faf6ef">
<!--[if mso]><table role="presentation" width="572"><tr><td><![endif]-->
<table ${table} class="card" style="max-width:572px;background:#fffdfa;border-radius:26px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;text-align:left">
<tr><td class="content" style="padding:0 40px">
  <table ${table} class="bar" style="border-bottom:1px solid #e8dfd8"><tr>
    <td style="padding:29px 0 24px">
      <img class="brand light" width="175" alt="Shape of You" src="cid:${cid("light")}" style="display:block;color:#341f32;font-weight:bold">
      <!--[if !mso]><!--><img class="brand dark" width="175" alt="Shape of You" src="cid:${cid("dark")}" style="display:none;max-height:0;overflow:hidden;color:#fff5ee;font-weight:bold"><!--<![endif]-->
    </td>
    <td align="right" class="muted category" style="font-size:13px;color:#716168;white-space:nowrap">
      <img class="icon" width="17" src="cid:${cid("shield")}" alt="" style="vertical-align:middle">&nbsp; ${t.security}
    </td>
  </tr></table>
  <h1 class="ink heading" style="margin:28px 0 14px;color:#341f32;font:normal 37px/41px Georgia,'Times New Roman',serif;letter-spacing:-1px">${m.title}</h1>
  <p class="lead" style="margin:0 0 23px;font-size:17px;line-height:25px;color:#513f4c">${m.lead}</p>
  <table ${table}><tr>${callout}</tr></table>
  <p class="muted note" style="margin:23px 0 32px;color:#716168;font-size:15px;line-height:23px"><strong class="ink" style="color:#341f32">${warning}</strong> ${advice}</p>
</td></tr>
<tr><td><img class="scene" width="572" src="cid:${cid("track")}" alt="" style="display:block;width:100%;max-width:572px;height:auto;border-radius:0 0 26px 26px"></td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body></html>`;

    return {
      subject: `Shape of You — ${m.subject}`,
      text: [m.title, m.lead, text, `${warning} ${advice}`].join("\n\n"),
      html,
      attachments
    };
  };
}
