import { connect } from "node:net";
import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";

async function readTestMail() {
  return new Promise<string>((resolve,reject)=>{
    const socket=connect(process.env.BROWSER_AUTH_E2E_MAIL_SOCKET!);
    let value="";
    socket.on("data",chunk=>{value+=chunk;});
    socket.on("error",reject);
    socket.on("end",()=>/^[0-9]{6}$/.test(value)?resolve(value):reject(new Error("Missing test mail")));
  });
}

interface BrowserAuthority {
  readonly enrollmentToken: string;
}

test("browser OAuth opens progress, reflects its session, and restores a protected route", async ({
  context,
  page
}) => {
  const authorityPath = process.env.BROWSER_AUTH_E2E_AUTHORITY_FILE;
  if (!authorityPath) throw new Error("BROWSER_AUTH_E2E_AUTHORITY_FILE is required");
  const authority = JSON.parse(await readFile(authorityPath, "utf8")) as BrowserAuthority;

  const client = await context.newCDPSession(page);
  await client.send("WebAuthn.enable");
  const original=await client.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true
    }
  });

  await page.goto(`/enroll#${authority.enrollmentToken}`);
  await expect(page).toHaveURL(/\/enroll$/);
  await expect(page.locator("#language")).toHaveValue("en");
  await page.locator("#language").selectOption("ru");
  await page.getByRole("button", { name: "Создать ключ" }).click();
  await expect(page.getByText("Ключ готов.")).toBeVisible();

  await page.getByRole("link", { name: "Войти", exact: true }).click();
  await page.getByRole("button", { name: "Sign in with a passkey" }).click();
  await page.getByRole("button", { name: "Разрешить" }).click();
  await expect(page).toHaveURL(/\/progress(?:\?|$)/);
  await expect(page.getByRole("heading", { name: "Сегодня" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);

  await page.goto("/");
  await expect(page.getByRole("link", { name: "Открыть дневник" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Continue with a passkey" })).toHaveCount(0);
  const journalHeader = await page.locator(".site-header:not([aria-hidden])").elementHandle();
  await page.getByRole("link", { name: "Открыть дневник" }).click();
  await expect(page.getByRole("heading", { name: "Сегодня" })).toBeVisible();
  for (const path of ["/journal", "/trends", "/connections", "/progress"]) {
    await page.locator(`nav a[href="${path}"]`).click();
    await expect(page).toHaveURL(path);
    expect(await journalHeader.evaluate(element => element.isConnected)).toBe(true);
  }
  // Leave the live journal before simulating cookie loss in the next scenario.
  await page.locator("a.brand").click();
  await expect(page.getByRole("link", { name: "Открыть дневник" })).toBeVisible();

  await context.clearCookies({ name: "__Host-shape_of_you_api_session" });
  await context.clearCookies({ name: "__Host-shape_of_you_api_csrf" });
  await page.goto("/days/2026-08-17?timezone=Europe%2FMoscow");
  await expect(page).toHaveURL(/\/days\/2026-08-17\?/);
  const restoredUrl = new URL(page.url());
  expect(restoredUrl.pathname).toBe("/days/2026-08-17");
  expect(restoredUrl.searchParams.get("timezone")).toBe("Europe/Moscow");
  await expect(page.getByRole("heading", { name: "17 августа 2026 г." })).toBeVisible();
  await expect(page.getByLabel("Дата")).toHaveValue("2026-08-17");
  await expect(page.getByRole("alert")).toHaveCount(0);

  const live=await context.newPage();
  await live.goto("/progress");
  await expect(live.getByRole("heading",{name:"Сегодня"})).toBeVisible();
  await page.getByRole("link", { name: "Настройки" }).click();
  await expect(page.locator(".account-name")).not.toBeEmpty();
  await expect(page.getByRole("button", { name: "Русский" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "English" }).click();
  await expect(page.getByText("Language saved to your account")).toBeVisible();
  await expect(live.getByRole("heading",{name:"Today"})).toBeVisible({timeout:12000});
  await live.close();
  await page.getByRole("link", { name: /Open journal/ }).click();
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  const cookies = await context.cookies();
  expect(cookies.some((cookie) => cookie.name === "__Host-shape_of_you_api_session")).toBe(true);
  const other = await context.newPage();
  await other.goto("/progress");
  await expect(other.getByRole("heading", { name: "Today" })).toBeVisible();
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.locator(".account-name")).not.toBeEmpty();
  const identityOrigin=new URL(page.url()).origin;
  await page.goto(identityOrigin+"/security");
  await page.getByRole("button",{name:"Set up recovery"}).click();
  await page.getByLabel("Recovery email").fill("local@example.test");
  await page.getByRole("button",{name:"Send code"}).click();
  await expect(page.getByLabel("Email code")).toBeVisible();
  await page.getByLabel("Email code").fill(await readTestMail());
  await page.getByRole("button",{name:"Verify code"}).click();
  await page.getByRole("button",{name:"Connect an authenticator"}).click();
  await expect(page.locator("canvas")).toBeVisible();
  await page.getByRole("button",{name:"Cancel"}).click();
  await page.getByRole("button",{name:"Generate backup codes"}).click();
  const first=page.locator(".recovery-panel code").first();
  await expect(first).toBeVisible();
  const backup=await first.textContent();
  await page.getByRole("button",{name:"I’ve saved the codes"}).click();
  await expect(page.getByText("Recovery is ready")).toBeVisible();
  await page.goto(identityOrigin+"/settings");
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("link", { name: "Continue with a passkey" })).toBeVisible();
  await expect(other.getByRole("link", { name: "Continue with a passkey" })).toBeVisible();
  for (const cookie of cookies.filter(item => item.name.startsWith("__Host-shape_of_you"))) {
    expect((await context.cookies()).some(item => item.name === cookie.name)).toBe(false);
  }
  await page.goBack();
  const lostKey = page.getByRole("link", { name: "Can’t sign in?" });
  await expect(lostKey).toBeVisible();
  await expect(page.locator(".account-name")).toHaveCount(0);
  await lostKey.click();
  await expect(page).toHaveURL(identityOrigin + "/recover");
  await page.getByLabel("Recovery email").fill("local@example.test");
  await page.getByRole("button",{name:"Send code"}).click();
  await expect(page.getByLabel("Email code")).toBeVisible();
  await page.getByLabel("Email code").fill(await readTestMail());
  await page.getByRole("button",{name:"Verify code"}).click();
  await page.getByRole("button",{name:"Backup code"}).click();
  await page.getByRole("textbox",{name:"Backup code"}).fill(backup!);
  await page.getByRole("button",{name:"Verify code"}).click();
  await client.send("WebAuthn.removeVirtualAuthenticator",{authenticatorId:original.authenticatorId});
  await client.send("WebAuthn.addVirtualAuthenticator",{options:{protocol:"ctap2",transport:"internal",hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
  await page.getByRole("button",{name:"Create a replacement passkey"}).click();
  await expect(page.getByText(/Access restored/)).toBeVisible();
  await page.goto(identityOrigin + "/sign-in?next=security");
  await page.getByRole("button", { name: "Sign in with a passkey" }).click();
  await expect(page.getByText("Recovery is ready")).toHaveCount(0);
  await page.getByRole("button", { name: "Sign out of all browsers" }).click();
  await page.getByRole("button", { name: "Verify and sign out" }).click();
  await expect(page.getByRole("link", { name: "Continue with a passkey" })).toBeVisible();
  const session = await context.request.get(identityOrigin + "/v1/profile");
  expect(session.status()).toBe(401);
});
