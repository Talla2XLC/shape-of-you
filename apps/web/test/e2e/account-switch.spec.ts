import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

async function switchLogin(other: Page, name: string) {
  await other.evaluate(({ name, value }) => {
    document.cookie = name + "=" + value + "; Path=/; Secure; SameSite=Lax";
    if (!document.cookie.includes(name + "=" + value)) throw new Error("Login fixture unavailable");
  }, { name, value: randomBytes(32).toString("base64url") });
}

for (const path of ["/settings", "/timezone"]) {
  test("an old window cannot save for another login on " + path, async ({ page, context }) => {
    const settings = path === "/settings";
    const name = settings ? "__Host-shape_of_you_csrf" : "__Host-shape_of_you_api_csrf";
    const other = await context.newPage();
    await other.route("**/second-window", route => route.fulfill({ contentType: "text/html", body: "Second window" }));
    await other.goto("/second-window");
    await switchLogin(other, name);
    let writes = 0;
    let switched = false;
    await page.route("**/api/browser-auth/session", route => route.fulfill({ status: 204 }));
    await page.route("**/v1/**", route => {
      if (route.request().method() !== "GET") writes++;
      return route.fulfill({ json: settings ? { displayName: switched ? "Second account" : "First account", language: "en" } : { timezone: "UTC" } });
    });
    await page.goto(path);
    if (settings) await expect(page.getByText("First account")).toBeVisible();
    else await page.locator("form select").selectOption("Europe/Moscow");
    // No visibility transition, timer or server hint before submitting.
    switched = true;
    await switchLogin(other, name);
    await page.evaluate(isSettings => {
      if (isSettings) Array.from(document.querySelectorAll("button")).find(b => b.textContent?.includes("Русский"))!.click();
      else document.querySelector("form")!.requestSubmit();
    }, settings);
    if (settings) await expect(page.getByText("Second account")).toBeVisible();
    else await expect(page).toHaveURL(/\/$/);
    expect(writes).toBe(0);
  });
}
