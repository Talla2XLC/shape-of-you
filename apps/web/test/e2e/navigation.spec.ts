import { expect, test } from "@playwright/test";

for (const scenario of [
  { device: "dark", saved: null, url: "", expected: "dark" },
  { device: "light", saved: "dark", url: "", expected: "dark" },
  { device: "dark", saved: "dark", url: "?appearance=light", expected: "light" },
  { device: "dark", saved: "light", url: "?appearance=system", expected: "dark" }
] as const) {
  test(`first paint uses ${scenario.expected} for ${scenario.device} device, saved ${scenario.saved}${scenario.url}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scenario.device });
    await page.addInitScript(saved => {
      if (saved) localStorage.setItem("shape-of-you:theme", saved);
    }, scenario.saved);

    // Hold the client bundle until the browser has styled the static document.
    let release!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/_nuxt/*.js", async route => {
      await wait;
      await route.continue();
    });
    try {
      await page.goto("/sign-in" + scenario.url, { waitUntil: "commit" });
      await expect(page.locator("header[aria-hidden] ." + scenario.expected + "-logo")).toBeVisible();
      await expect(page.locator("html")).toHaveCSS("background-color",
        scenario.expected === "dark" ? "rgb(25, 21, 28)" : "rgb(250, 246, 239)");
    } finally {
      release();
    }
    await expect(page.locator(".auth-card h1")).toBeVisible();
    await expect(page.locator("header")).toHaveCount(1);
    await expect(page.locator("html")).toHaveAttribute("data-theme", scenario.expected);
  });
}

test("settings and security preserve the document and ignore late profile replies", async ({ page }) => {
  let documents = 0;
  page.on("request", request => { if (request.isNavigationRequest()) documents++; });
  let profiles = 0;
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/v1/profile", async route => {
    const delayed = ++profiles === 2;
    if (delayed) await wait;
    await route.fulfill({ json: { displayName: "QA", language: delayed ? "ru" : "en" } });
  });
  await page.route("**/v1/security/passkeys", route => route.fulfill({ json: { passkeys: [], currentCredentialId: null } }));
  await page.route("**/v1/security/sessions", route => route.fulfill({ json: { sessions: [] } }));
  await page.route("**/v1/security/recovery", route =>
    route.fulfill({ json: { available: true, address: null, totp: false, remaining: 0 } }));

  await page.goto("/settings");
  await expect(page.locator(".account-name")).toHaveText("QA");
  await page.locator('a[href="/security"]').click();
  await expect.poll(() => profiles).toBe(2);
  await page.locator('.security-heading a[href="/settings"]').click();
  await expect(page.locator(".account-name")).toHaveText("QA");
  expect(documents).toBe(1);
  const reply = page.waitForResponse("**/v1/profile");
  release();
  await (await reply).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("sign-in and lost key links use client navigation", async ({ page }) => {
  await page.goto("/sign-in");
  const header = await page.locator("header:not([aria-hidden])").elementHandle();
  await page.locator('a[href="/recover"]').click();
  await page.locator('a[href="/sign-in"]').click();
  await expect(page.locator(".auth-card h1")).toBeVisible();
  expect(await header.evaluate(element => element.isConnected)).toBe(true);
});
