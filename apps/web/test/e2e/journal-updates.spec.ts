import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

async function checkOnReturn(page: Page) {
  await page.evaluate(() => new Promise<void>(resolve => {
    window.addEventListener("journal:refresh", () => resolve(), { once: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }));
}

for (const path of ["/progress", "/progress/", "/Progress"]) {
  test(`a revoked login closes the journal on ${path}`, async ({ page }) => {
    let active = true;
    await page.route("**/api/browser-auth/session", route => route.fulfill({
      status: active ? 204 : 401,
      headers: { "x-journal-view": "view", "x-journal-version": "one" }
    }));
    await page.route("**/api/v1/daily-assessment/preferences", route => route.fulfill({ json: { timezone: "UTC" } }));
    await page.route("**/api/browser-auth/events", route => {
      active = false;
      return route.fulfill({ contentType: "text/event-stream", body: "data: ended\n\n" });
    });
    await page.goto(path);
    await expect(page).toHaveURL("http://localhost:4173/");
    await expect(page.getByRole("link", { name: "Continue with a passkey" })).toBeVisible();
    expect(active).toBe(false);
  });
}

test("returning to a mixed-case journal link verifies access without the stream", async ({ page }) => {
  let active = true;
  await page.addInitScript(() => Object.defineProperty(window, "EventSource", { value: undefined }));
  await page.route("**/api/browser-auth/session", route => route.fulfill({ status: active ? 204 : 401 }));
  await page.route("**/api/v1/daily-assessment/preferences", route => route.fulfill({ json: { timezone: "UTC" } }));
  await page.goto("/Progress/?source=return");
  await expect(page.getByRole("heading", { name: "Today", exact: true })).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.locator("body")).toBeHidden();
  active = false;
  await page.evaluate(() => {
    Reflect.deleteProperty(document, "hidden");
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page).toHaveURL("http://localhost:4173/");
});

for (const path of ["/timezone", "/connections"]) {
  test(`${path} defers real changes and refreshes without submitting drafts`, async ({ page }) => {
    let version = "one";
    let reads = 0;
    let writes = 0;
    await page.addInitScript(() => Object.defineProperty(window, "EventSource", { value: undefined }));
    await page.route("**/api/browser-auth/session", route => route.fulfill({
      status: 204, headers: { "x-journal-view": "current", "x-journal-version": version }
    }));
    await page.route("**/api/v1/daily-assessment/preferences", route => {
      if (path === "/timezone") reads++;
      if (route.request().method() !== "GET") writes++;
      return route.fulfill({ json: { timezone: "UTC" } });
    });
    await page.route("**/api/v1/integrations/garmin-personal", route => {
      reads++;
      if (route.request().method() !== "GET") writes++;
      return route.fulfill({ json: { lifecycle: "disconnected", provider: "garmin_personal" } });
    });
    await page.goto(path);
    const timezone = path === "/timezone";
    const field = page.locator(timezone ? "form select" : "#garmin-personal-key");
    if (timezone) await field.selectOption("Europe/Moscow");
    else await field.fill(randomUUID());
    const before = reads;
    const button = page.getByRole("button", { name: "Refresh journal" });
    await checkOnReturn(page);
    await expect(button).toHaveCount(0);
    version = "two";
    await checkOnReturn(page);
    await expect(button).toBeVisible();
    expect(reads).toBe(before);
    await button.click();
    await expect.poll(() => reads).toBe(before + 1);
    await expect(button).toHaveCount(0);
    await checkOnReturn(page);
    await expect(button).toHaveCount(0);
    if (timezone) await expect(field).toHaveValue("Europe/Moscow");
    else expect((await field.inputValue()).length).toBeGreaterThan(0);
    expect(writes).toBe(0);
  });
}
