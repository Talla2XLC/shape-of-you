import { randomBytes, randomUUID } from "node:crypto";

import { expect, test, type BrowserContext, type Page, type Route } from "@playwright/test";

const rpId = "localhost";

function opaqueValue(): string {
  return randomBytes(32).toString("base64url");
}

async function addVirtualPasskeyAuthenticator(page: Page): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send("WebAuthn.enable");
  await session.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true
    }
  });
}

function registrationOptions() {
  return {
    challengeId: randomUUID(),
    options: {
      rp: { id: rpId, name: "Shape of You" },
      user: {
        id: opaqueValue(),
        name: randomUUID(),
        displayName: "Test account"
      },
      challenge: opaqueValue(),
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      timeout: 60_000,
      attestation: "none",
      authenticatorSelection: {
        residentKey: "required",
        userVerification: "required"
      },
      excludeCredentials: []
    }
  };
}

function authenticationOptions() {
  return {
    challengeId: randomUUID(),
    options: {
      challenge: opaqueValue(),
      rpId,
      timeout: 60_000,
      userVerification: "required",
      allowCredentials: []
    }
  };
}

async function fulfillJson(route: Route, body: unknown, status = 200): Promise<void> {
  await route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body)
  });
}

async function mockApiSession(target: Page | BrowserContext, status: 204 | 401): Promise<void> {
  await target.route("**/api/browser-auth/session", (route) =>
    route.fulfill({ status, headers: { "cache-control": "no-store" }, body: "" })
  );
}

async function mockOpenToday(target: Page | BrowserContext): Promise<void> {
  await target.route("**/api/v1/day-projections?*", (route) => {
    const requestUrl = new URL(route.request().url());
    return fulfillJson(route, {
      localDate: requestUrl.searchParams.get("localDate"),
      timezone: requestUrl.searchParams.get("timezone"),
      asOf: "2026-08-18T12:00:00.000Z",
      snapshot: {
        physical: { weightMeasurements: [] },
        nutrition: { totals: { mealCount: 0, caloriesKcal: 0 } },
        training: { workoutSessions: [] },
        recovery: { assessments: [] }
      }
    });
  });
}

async function mockProgressDataCoverage(target: Page | BrowserContext): Promise<void> {
  const directions = [
    ["sleep", "good", 0, 24, 82],
    ["hrv", "partial", 2, 12, 48],
    ["resting_heart_rate", "good", 1, 23, 80],
    ["body_battery", "partial", 3, 10, 43],
    ["training", "partial", 4, 3, 10],
    ["weight", "sparse", 12, 1, 4],
    ["nutrition", "partial", 1, 14, 52]
  ] as const;
  await target.route("**/api/v1/progress-data-coverage?*", (route) => fulfillJson(route, {
    localDate: "2026-08-18",
    completedThrough: "2026-08-17",
    timezone: "UTC",
    policyVersion: "profile-data-coverage-v1",
    directions: directions.map(([key, status, freshnessDays, recent, historical]) => ({
      key,
      firstDataDate: "2026-05-20",
      lastDataDate: freshnessDays === 0 ? "2026-08-18" : `2026-08-${String(18 - freshnessDays).padStart(2, "0")}`,
      freshnessDays,
      coverage28: { windowDays: 28, from: "2026-07-21", to: "2026-08-17", recordedDays: recent, usableDays: recent },
      coverage90: { windowDays: 90, from: "2026-05-20", to: "2026-08-17", recordedDays: historical, usableDays: historical },
      gaps: { significantGapCount: status === "good" ? 0 : 2, longestGapDays: key === "nutrition" ? 1 : status === "good" ? 2 : 8 },
      status,
      reasons: status === "good" ? [] : [status === "sparse" ? "stale" : "not_enough_recent_data"]
    }))
  }));
}

test("landing starts the API-owned browser authorization flow", async ({ page }) => {
  await mockApiSession(page, 401);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Move at/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Continue with a passkey" })).toHaveAttribute(
    "href",
    "/api/browser-auth/sign-in?returnTo=%2Fprogress"
  );
});

test("landing offers progress when the API session is active", async ({ page }) => {
  await mockApiSession(page, 204);
  await page.goto("/");

  await expect(page.getByRole("link", { name: "Open progress" })).toHaveAttribute("href", "/progress");
  await expect(page.getByRole("link", { name: "Continue with a passkey" })).toHaveCount(0);
});

for (const legacy of [false, true]) {
test(`privacy preserves ${legacy ? "historical import" : "Garmin"} confirmation and fresh passkey erasure`, async ({ context, page }) => {
  await mockApiSession(page, 204);
  const csrf = opaqueValue();
  await context.addCookies([{
    name: "__Host-shape_of_you_api_csrf",
    value: csrf,
    domain: "localhost",
    path: "/",
    secure: true,
    httpOnly: false,
    sameSite: "Lax"
  }]);
  const connectionId = randomUUID();
  await page.route("**/api/v1/recovery/connections", (route) => fulfillJson(route, {
    items: [{
      id: connectionId,
      status: "active",
      device: {
        label: legacy ? "Garmin via Intervals.icu" : "Garmin watch",
        modelVersion: { providerName: legacy ? "Intervals.icu" : "Garmin", name: "Watch" }
      },
      connectedAt: "2026-09-01T12:00:00.000Z",
      erasureRequestedAt: null
    }]
  }));
  await page.route("**/api/browser-auth/recovery-erasure/start", async (route) => {
    expect(route.request().headers()["x-csrf-token"]).toBe(csrf);
    expect(route.request().postDataJSON()).toEqual({ connectionId });
    await fulfillJson(route, { authorizationUrl: "/fresh-passkey-erasure" });
  });

  await page.goto("/privacy");
  await expect(page.getByRole("heading", { name: "Your wearable data." })).toBeVisible();
  await expect(page.getByRole("heading", { name: legacy ? "Earlier imported history" : "Garmin watch", exact: true })).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/Intervals/iu);
  const erase = page.getByRole("button", { name: "Confirm with passkey and erase" });
  await expect(erase).toBeDisabled();
  await page.getByRole("checkbox").check();
  await expect(erase).toBeEnabled();
  await erase.click();
  await expect(page).toHaveURL(/\/fresh-passkey-erasure$/u);
});
}

test("privacy reports an accepted erasure without exposing deleted data", async ({ page }) => {
  await mockApiSession(page, 204);
  const requestId = randomUUID();
  await page.route("**/api/v1/recovery/connections", (route) => fulfillJson(route, { items: [] }));
  await page.route(`**/api/v1/recovery/erasure-requests/${requestId}`, (route) => fulfillJson(route, {
    id: requestId,
    connectionId: randomUUID(),
    reason: "user_request",
    status: "completed",
    requestedAt: "2026-09-03T12:00:00.000Z",
    completedAt: "2026-09-03T12:00:01.000Z"
  }));

  await page.goto(`/privacy?erasureRequestId=${requestId}`);
  await expect(page.getByRole("status")).toContainText("Erasure completed");
  await expect(page.getByText("No wearable connections.")).toBeVisible();
});

test("landing passkey explanation is a reversible disclosure", async ({ page }) => {
  await mockApiSession(page, 401);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");

  const disclosure = page.locator('[aria-controls="passkey-explanation"]');
  const explanation = page.getByRole("region", { name: "Why Shape of You uses passkeys" });

  await expect(disclosure).toHaveRole("button");
  await expect(disclosure).toHaveAccessibleName("Why passkeys?");
  await expect(disclosure).toHaveAttribute("aria-expanded", "false");
  await expect(explanation).toBeHidden();
  await disclosure.click();
  await expect(disclosure).toHaveAccessibleName("Hide passkey details");
  await expect(disclosure).toHaveAttribute("aria-expanded", "true");
  await expect(explanation).toBeVisible();
  await disclosure.click();
  await expect(disclosure).toHaveAttribute("aria-expanded", "false");
  await expect(explanation).toBeHidden();
  expect(await page.evaluate(() => location.hash)).toBe("");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
  ).toBe(true);
});

test("landing keeps keyboard focus, reduced motion, and mobile width usable", async ({ page }) => {
  await mockApiSession(page, 401);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");

  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
  ).toBe(true);
  const brand = page.getByRole("link", { name: "Shape of You home" });
  const appearance = page.getByRole("button", { name: "Appearance" });
  const continueLink = page.getByRole("link", { name: "Continue with a passkey" });
  await expect(continueLink).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(brand).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(appearance).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(continueLink).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link",{name:"Can’t sign in?"})).toBeFocused();
  await page.keyboard.press("Tab");
  const disclosure = page.locator('[aria-controls="passkey-explanation"]');
  const explanation = page.getByRole("region", { name: "Why Shape of You uses passkeys" });
  await expect(disclosure).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(disclosure).toHaveAttribute("aria-expanded", "true");
  await expect(explanation).toBeVisible();
  await page.keyboard.press("Space");
  await expect(disclosure).toHaveAttribute("aria-expanded", "false");
  await expect(explanation).toBeHidden();

  const transitionSeconds = await disclosure.evaluate((element) =>
    Number.parseFloat(getComputedStyle(element).transitionDuration)
  );
  expect(transitionSeconds).toBeLessThanOrEqual(0.001);
});

test("protected dated day route starts sign-in with its path and query", async ({ page }) => {
  await mockApiSession(page, 401);
  await page.goto("/days/2026-08-17?timezone=Europe%2FMoscow");

  await expect(page).toHaveURL(/\/api\/browser-auth\/sign-in\?/);
  const signInUrl = new URL(page.url());
  expect(signInUrl.pathname).toBe("/api/browser-auth/sign-in");
  expect(signInUrl.searchParams.get("returnTo")).toBe(
    "/days/2026-08-17?timezone=Europe/Moscow"
  );
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
});

test("day layout remains content-sized across phone, tablet, and desktop", async ({ page }) => {
  await mockApiSession(page, 204);
  await page.route("**/api/v1/day-projections?*", (route) =>
    fulfillJson(route, {
      localDate: "2026-08-17",
      timezone: "Europe/Moscow",
      asOf: "2026-08-18T12:00:00.000Z",
      snapshot: {
        physical: { weightMeasurements: [{ weightKg: 77.7 }] },
        nutrition: { totals: { mealCount: 0, caloriesKcal: 0 } }
      }
    })
  );

  for (const viewport of [
    { width: 320, height: 720 },
    { width: 768, height: 1_024 },
    { width: 1_440, height: 900 }
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/days/2026-08-17?timezone=Europe%2FMoscow");
    await expect(page.getByRole("heading", { name: "August 17, 2026" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const headingSize = await page.locator(".day-heading").evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).fontSize)
    );
    expect(headingSize).toBeLessThanOrEqual(viewport.width <= 320 ? 52 : 87);
    const card = page.locator(".day-card").first();
    const cardBox = await card.boundingBox();
    const copyBox = await card.locator(".facts-list").boundingBox();
    expect(cardBox).not.toBeNull();
    expect(copyBox).not.toBeNull();
    expect(cardBox!.height - copyBox!.height).toBeLessThan(170);
  }
});

test("progress renders sparse facts and dated drill-down without exact-day fanout", async ({ page }) => {
  await mockApiSession(page, 204);
  await mockProgressDataCoverage(page);
  await page.route("**/api/v1/personal-insights?*", (route) => fulfillJson(route, {
    localDate: "2026-08-18", completedThrough: "2026-08-17", timezone: "UTC",
    policyVersion: "personal-insights-v1",
    insights: [{
      kind: "weight_direction", from: "2026-07-21", to: "2026-08-17",
      statement: "Recorded weight has been broadly stable across this period.",
      uncertainty: "moderate", sampleDays: 5, comparisonDays: 4,
      limitation: "This describes recorded measurements only; it does not assess health, goals, or what caused a change.",
      evidence: { weightMeasurementIds: ["w1"], workoutSessionIds: [], externalActivityIds: [], recoveryObservationIds: [] }
    }],
    suppressed: [
      { kind: "training_rhythm", reason: "insufficient_data" },
      { kind: "post_training_sleep_association", reason: "insufficient_data" }
    ]
  }));
  await page.clock.setFixedTime(new Date("2026-08-18T12:00:00.000Z"));
  let overviewReads = 0;
  const overviewUrls: string[] = [];
  let dayReads = 0;
  await page.route("**/api/v1/progress-overview?*", (route) => {
    overviewReads += 1;
    overviewUrls.push(route.request().url());
    return fulfillJson(route, {
      from: "2026-07-20", to: "2026-08-18", timezone: "UTC", metricSetVersion: "progress-metrics-v1",
      metrics: [
        { key: "weight_kg", label: "Weight", unit: "kg", points: [{ localDate: "2026-08-18", value: 77.8 }] },
        { key: "calories_kcal", label: "Calories", unit: "kcal", points: [] },
        { key: "protein_g", label: "Protein", unit: "g", points: [] },
        { key: "workout_session_count", label: "Workout sessions", unit: "sessions", points: [] },
        { key: "readiness_score", label: "Readiness", unit: "score", points: [] }
      ],
      days: [{ localDate: "2026-08-18", facts: { weightMeasurements: 1 } }]
    });
  });
  await page.route("**/api/v1/day-projections?*", (route) => {
    dayReads += 1;
    return fulfillJson(route, {
      localDate: "2026-08-18",
      timezone: "UTC",
      asOf: "2026-08-18T12:00:00.000Z",
      snapshot: {
        physical: { weightMeasurements: [{ weightKg: 77.8 }] },
        nutrition: { totals: { mealCount: 2, caloriesKcal: 1_240 } },
        training: { workoutSessions: [{ id: "00000000-0000-4000-8000-000000000101" }] },
        recovery: { assessments: [{ id: "00000000-0000-4000-8000-000000000102", readinessScore: 72, riskLevel: "low" }] }
      }
    });
  });
  await page.goto("/progress");
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Data readiness" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Patterns in your records" })).toBeVisible();
  await expect(page.locator(".insight-card")).toHaveCount(1);
  await expect(page.locator(".insight-card")).toContainText("Recorded weight has been broadly stable");
  await page.locator(".insight-card").getByText("Evidence and limits").click();
  await expect(page.locator(".insight-card").getByRole("button", { name: /Weight measurement 1/ })).toBeVisible();
  await expect(page.locator(".coverage-card")).toHaveCount(7);
  const sleepCoverage = page.locator(".coverage-card").filter({ hasText: "Sleep" });
  const nutritionCoverage = page.locator(".coverage-card").filter({ hasText: "Nutrition" });
  await expect(sleepCoverage).toContainText("good");
  await expect(sleepCoverage).toContainText("24 / 28");
  await expect(sleepCoverage).toContainText("Enough recent data for recommendations.");
  await expect(nutritionCoverage).toContainText("Some context is available; more regular data would help.");
  const nutritionExplanation = nutritionCoverage.locator(".coverage-explanation");
  await expect(nutritionExplanation).not.toBeVisible();
  await nutritionCoverage.locator("summary").press("Enter");
  await expect(nutritionExplanation).toBeVisible();
  await expect(nutritionExplanation).toContainText("full-day intake is not proven");
  await expect(nutritionCoverage).toContainText("1 day without usable data");
  await page.getByText("How readiness works").click();
  await expect(page.getByText("It is not a health score or a medical assessment.")).toBeVisible();
  const coachLauncher = page.getByRole("link", { name: "Chat with your AI Coach" });
  await expect(coachLauncher).toHaveAttribute(
    "href",
    "/api/v1/chat-assistant/launch"
  );
  await expect(coachLauncher).toHaveAttribute("target", "_blank");
  await expect(coachLauncher).toHaveAttribute("rel", "noopener");
  // The mock overview is bucketed in UTC, independently of the browser.
  await expect(page.getByRole("link", { name: /August 18, 2026/ })).toHaveAttribute(
    "href",
    "/days/2026-08-18?timezone=UTC"
  );
  await expect(page.getByLabel("Latest selected metric")).toContainText("77.8 kg");
  const todayCard = page.getByRole("region", { name: "Today" });
  await expect(todayCard).toContainText("Checked");
  await expect(todayCard.locator(".calories_kcal")).toContainText(/1,240 kcal\s*2 meals/);
  await expect(todayCard.locator(".workout_session_count strong")).toHaveText("1");
  await expect(todayCard.locator(".readiness_score")).toContainText(/72\s*low risk/);
  await expect(todayCard.getByRole("link", { name: "Open day" })).toHaveAttribute(
    "href",
    "/days/2026-08-18?timezone=" + encodeURIComponent(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"))
  );
  await expect(page.getByText("One entry in this period.")).toBeVisible();
  await expect(page.locator(".progress-chart")).toHaveCount(0);
  const chartCard = page.getByLabel("Progress chart");
  await expect(chartCard).toHaveCSS("background-color", "rgb(255, 253, 250)");
  const chartCardBox = await chartCard.boundingBox();
  expect(chartCardBox).not.toBeNull();
  expect(chartCardBox!.height).toBeLessThan(460);
  const selectedMetricValues = page.getByLabel("Selected metric values");
  await expect(selectedMetricValues.getByText("August 18, 2026")).toBeVisible();
  await expect(selectedMetricValues.getByText("77.8 kg")).toBeVisible();
  await page.getByRole("combobox", { name: "Metric" }).selectOption("calories_kcal");
  await expect(page.getByText("No entries").first()).toBeVisible();
  await page.getByRole("button", { name: "Week" }).click();
  await Promise.all([
    expect.poll(() => overviewReads).toBe(3),
    page.getByRole("button", { name: "Year" }).click()
  ]);
  expect(overviewUrls.some((url) => url.includes("from=2026-08-12"))).toBe(true);
  expect(overviewUrls.some((url) => url.includes("from=2025-08-19"))).toBe(true);
  expect(dayReads).toBe(1);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(page.getByRole("button", { name: "Year" })).toBeVisible();
});

test("progress launcher opens the resolved conversation without replacing Progress", async ({ page }) => {
  await mockApiSession(page, 204);
  await mockOpenToday(page);
  const resolvedTarget = "/existing-shape-of-you-conversation";
  let launcherReads = 0;
  await page.route("**/api/v1/progress-overview?*", (route) => fulfillJson(route, {
    from: "2026-07-20", to: "2026-08-18", timezone: "UTC", metricSetVersion: "progress-metrics-v1",
    metrics: [], days: []
  }));
  await page.context().route("**/api/v1/chat-assistant/launch", (route) => {
    launcherReads += 1;
    return route.fulfill({
      status: 303,
      headers: { location: resolvedTarget, "cache-control": "no-store" }
    });
  });
  await page.goto("/progress");
  const [coachPage] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("link", { name: "Chat with your AI Coach" }).click()
  ]);

  await expect(page).toHaveURL(/\/progress$/u);
  await expect(coachPage).toHaveURL(new RegExp(`${resolvedTarget}$`, "u"));
  expect(launcherReads).toBe(1);
});

test("progress launcher renders a bounded fail-closed coach state", async ({ page }) => {
  const browserContext = page.context();
  await mockApiSession(browserContext, 204);
  await mockOpenToday(browserContext);
  await browserContext.route("**/api/v1/progress-overview?*", (route) => fulfillJson(route, {
    from: "2026-07-20", to: "2026-08-18", timezone: "UTC", metricSetVersion: "progress-metrics-v1",
    metrics: [], days: []
  }));
  await browserContext.route("**/api/v1/chat-assistant/launch", (route) => route.fulfill({
    status: 303,
    headers: { location: "/progress?coach=misconfigured", "cache-control": "no-store" }
  }));

  await page.goto("/progress");
  const [coachPage] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("link", { name: "Chat with your AI Coach" }).click()
  ]);

  await expect(page).toHaveURL(/\/progress$/u);
  await expect(coachPage).toHaveURL(/\/progress\?coach=misconfigured$/u);
  await expect(coachPage.locator(".coach-stop")).toContainText("No fallback was used");
  await expect(coachPage.getByRole("link", { name: "Chat with your AI Coach" })).toHaveCount(0);
  await expect(coachPage.locator('a[href*="chatgpt.com"]')).toHaveCount(0);
});

test("progress connects sparse observations without inventing missing-day markers", async ({ page }) => {
  await mockApiSession(page, 204);
  await mockOpenToday(page);
  await page.clock.setFixedTime(new Date("2026-08-18T12:00:00.000Z"));
  await page.route("**/api/v1/progress-overview?*", (route) => fulfillJson(route, {
    from: "2026-07-20", to: "2026-08-18", timezone: "UTC", metricSetVersion: "progress-metrics-v1",
    metrics: [
      {
        key: "weight_kg", label: "Weight", unit: "kg",
        points: [
          { localDate: "2026-08-10", value: 78.2 },
          { localDate: "2026-08-11", value: 78 },
          { localDate: "2026-08-18", value: 77.8 }
        ]
      },
      { key: "calories_kcal", label: "Calories", unit: "kcal", points: [] },
      { key: "protein_g", label: "Protein", unit: "g", points: [] },
      { key: "workout_session_count", label: "Workout sessions", unit: "sessions", points: [] },
      { key: "readiness_score", label: "Readiness", unit: "score", points: [] }
    ],
    days: []
  }));

  await page.goto("/progress");

  await expect(page.locator(".chart-line")).toHaveCount(1);
  await expect(page.locator(".chart-point")).toHaveCount(3);
  await expect(page.locator(".chart-guide")).toHaveCount(3);
  const coordinates = (await page.locator(".chart-line").getAttribute("points"))?.trim().split(/\s+/u);
  expect(coordinates).toHaveLength(3);
  await expect(page.getByText("Missing days stay visible through spacing.")).toBeVisible();
});

test("progress today card presents an always-current fact projection", async ({ page }) => {
  await mockApiSession(page, 204);
  await page.clock.setFixedTime(new Date("2026-08-18T12:00:00.000Z"));
  await page.route("**/api/v1/progress-overview?*", (route) => fulfillJson(route, {
    from: "2026-07-20", to: "2026-08-18", timezone: "UTC", metricSetVersion: "progress-metrics-v1",
    metrics: [], days: []
  }));
  await page.route("**/api/v1/day-projections?*", (route) => fulfillJson(route, {
    localDate: "2026-08-18", timezone: "UTC", asOf: "2026-08-18T12:00:00.000Z",
    snapshot: {
      physical: { weightMeasurements: [] },
      nutrition: { totals: { mealCount: 1, caloriesKcal: 640 } },
      training: { workoutSessions: [] },
      recovery: { assessments: [] }
    }
  }));

  await page.goto("/progress");

  const todayCard = page.getByRole("region", { name: "Today" });
  await expect(todayCard).toContainText("Checked");
  await expect(todayCard.locator(".calories_kcal")).toContainText(/640 kcal\s*1 meal$/);
  await expect(todayCard.getByRole("button")).toHaveCount(4);
});

test("progress today card fails closed when the projection is unavailable", async ({ page }) => {
  await mockApiSession(page, 204);
  await page.route("**/api/v1/progress-overview?*", (route) => fulfillJson(route, {
    from: "2026-07-20", to: "2026-08-18", timezone: "UTC", metricSetVersion: "progress-metrics-v1",
    metrics: [], days: []
  }));
  await page.route("**/api/v1/day-projections?*", (route) => fulfillJson(route, {}, 503));

  await page.goto("/progress");

  const todayCard = page.getByRole("region", { name: "Today" });
  await expect(todayCard.getByRole("alert")).toContainText(
    "Today’s records are unavailable."
  );
  await expect(todayCard.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(todayCard).not.toContainText("Updated");
  await expect(todayCard).not.toContainText("Nutrition recorded");
});

test("progress today card automatically recovers from one transient projection failure", async ({ page }) => {
  await mockApiSession(page, 204);
  await page.route("**/api/v1/progress-overview?*", (route) => fulfillJson(route, {
    from: "2026-07-20", to: "2026-08-18", timezone: "UTC", metricSetVersion: "progress-metrics-v1",
    metrics: [], days: []
  }));
  let projectionReads = 0;
  await page.route("**/api/v1/day-projections?*", (route) => {
    projectionReads += 1;
    if (projectionReads === 1) return fulfillJson(route, {}, 503);
    return fulfillJson(route, {
      localDate: "2026-08-18", timezone: "UTC", asOf: "2026-08-18T12:00:00.000Z",
      snapshot: {
        physical: { weightMeasurements: [] },
        nutrition: { totals: { mealCount: 0, caloriesKcal: 0 } },
        training: { workoutSessions: [] },
        recovery: { assessments: [] }
      }
    });
  });

  await page.goto("/progress");

  const todayCard = page.getByRole("region", { name: "Today" });
  await expect(todayCard).toContainText("Checked");
  expect(projectionReads).toBe(2);
  await expect(todayCard.getByRole("button", { name: "Try again" })).toHaveCount(0);
});

test("progress today card recovers through the explicit retry action", async ({ page }) => {
  await mockApiSession(page, 204);
  await page.route("**/api/v1/progress-overview?*", (route) => fulfillJson(route, {
    from: "2026-07-20", to: "2026-08-18", timezone: "UTC", metricSetVersion: "progress-metrics-v1",
    metrics: [], days: []
  }));
  let projectionReads = 0;
  await page.route("**/api/v1/day-projections?*", (route) => {
    projectionReads += 1;
    if (projectionReads < 3) return fulfillJson(route, {}, 503);
    return fulfillJson(route, {
      localDate: "2026-08-18", timezone: "UTC", asOf: "2026-08-18T12:00:00.000Z",
      snapshot: {
        physical: { weightMeasurements: [] },
        nutrition: { totals: { mealCount: 0, caloriesKcal: 0 } },
        training: { workoutSessions: [] },
        recovery: { assessments: [] }
      }
    });
  });

  await page.goto("/progress");

  const todayCard = page.getByRole("region", { name: "Today" });
  await todayCard.getByRole("button", { name: "Try again" }).click();
  await expect(todayCard).toContainText("Checked");
  expect(projectionReads).toBe(3);
});

test("legacy day query safely replaces itself with the canonical dated route", async ({ page }) => {
  await mockApiSession(page, 204);
  await page.route("**/api/v1/day-projections?*", (route) => fulfillJson(route, { localDate: "2026-08-17", timezone: "Europe/Moscow", asOf: "2026-08-17T12:00:00.000Z", snapshot: { physical: { weightMeasurements: [] }, nutrition: { totals: { mealCount: 0, caloriesKcal: 0 } } } }));
  await page.goto("/day?date=2026-08-17&timezone=Europe%2FMoscow&returnTo=https%3A%2F%2Fevil.test#private");
  await expect(page).toHaveURL(/\/days\/2026-08-17\?timezone=Europe(?:%2F|\/)Moscow$/);
});

test("dated projection exposes current facts without lifecycle controls", async ({ page }) => {
  await mockApiSession(page, 204);
  await page.route("**/api/v1/day-projections?*", (route) => fulfillJson(route, {
    localDate: "2026-08-17", timezone: "Europe/Moscow", asOf: "2026-08-17T12:00:00.000Z",
    snapshot: {
      physical: { weightMeasurements: [] },
      nutrition: { totals: { mealCount: 0, caloriesKcal: 0 } },
      training: { workoutSessions: [] },
      recovery: { assessments: [] }
    }
  }));
  await page.goto("/days/2026-08-17?timezone=Europe%2FMoscow");

  await expect(page.getByText("Checked")).toBeVisible();
  await expect(page.getByRole("button", { name: "Close day" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reopen day" })).toHaveCount(0);
});

test("dated page reloads exact-day facts when the route date changes", async ({ page }) => {
  await mockApiSession(page, 204);
  const requestedDates: string[] = [];
  await page.route("**/api/v1/day-projections?*", (route) => {
    const date = new URL(route.request().url()).searchParams.get("localDate")!;
    requestedDates.push(date);
    return fulfillJson(route, { localDate: date, timezone: "Europe/Moscow", asOf: `${date}T12:00:00.000Z`, snapshot: { physical: { weightMeasurements: [{ weightKg: date === "2026-08-18" ? 78 : 79 }] }, nutrition: { totals: { mealCount: 0, caloriesKcal: 0 } } } });
  });
  await page.goto("/days/2026-08-17?timezone=Europe%2FMoscow");
  await page.getByLabel("Date").fill("2026-08-18");
  await page.getByLabel("Date").dispatchEvent("change");
  await expect(page).toHaveURL(/\/days\/2026-08-18/);
  await expect(page.locator(".weight_kg strong").filter({ hasText: "78 kg" })).toBeVisible();
  expect(requestedDates).toEqual(["2026-08-17", "2026-08-18"]);
});

test("invalid dated route does not issue domain reads", async ({ page }) => {
  await mockApiSession(page, 204);
  let domainReads = 0;
  await page.route("**/api/v1/day-*", (route) => { domainReads += 1; return route.abort(); });
  await page.goto("/days/2026-02-30?timezone=Mars%2FOlympus&extra=discarded");
  await expect(page.getByRole("alert")).toHaveText("Choose a valid calendar date.");
  expect(domainReads).toBe(0);
});

test("access-required explains an unlinked account without credential details", async ({ page }) => {
  await page.goto("/access-required");
  await expect(page.getByRole("heading", { name: "This account is not linked yet." })).toBeVisible();
  await expect(page.getByText("No fitness data was changed.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Profile and sign out" })).toHaveAttribute("href", "/settings");
  await expect(page.getByRole("link", { name: "Return home" })).toHaveAttribute("href", "/");
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
});

test("enrollment strips the fragment and sends the bearer only as authority", async ({ page }) => {
  await addVirtualPasskeyAuthenticator(page);
  const bearer = opaqueValue();
  const requestUrls: string[] = [];
  page.on("request", (request) => requestUrls.push(request.url()));

  await page.route("**/v1/webauthn/registration/options", async (route) => {
    expect(page.url()).not.toContain("#");
    const headers = route.request().headers();
    expect(headers.authorization?.startsWith("Bearer ")).toBe(true);
    expect(headers.authorization === `Bearer ${bearer}`).toBe(true);
    expect(headers.referer?.includes(bearer) ?? false).toBe(false);
    await fulfillJson(route, registrationOptions());
  });
  await page.route("**/v1/webauthn/registration/verify", async (route) => {
    const headers = route.request().headers();
    expect(headers.authorization?.startsWith("Bearer ")).toBe(true);
    expect(headers.authorization === `Bearer ${bearer}`).toBe(true);
    expect(headers.referer?.includes(bearer) ?? false).toBe(false);
    const body = route.request().postDataJSON() as { challengeId?: unknown; response?: unknown; language?: string };
    expect(typeof body.challengeId).toBe("string");
    expect(body.response).toBeTruthy();
    expect(body.language).toBe("en");
    expect(route.request().postData()?.includes(bearer) ?? false).toBe(false);
    await fulfillJson(route, { accountId: randomUUID(), credentialId: randomUUID() }, 201);
  });

  await page.goto(`/enroll#${bearer}`);
  await expect(page).toHaveURL("http://localhost:4173/enroll");
  await page.getByLabel("Passkey name (optional)").fill("Test passkey");
  await page.getByRole("button", { name: "Create passkey" }).click();
  await expect(page.getByText("Your passkey is ready.")).toBeVisible();

  expect(requestUrls.every((url) => !url.includes(bearer))).toBe(true);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
});

test("malformed enrollment authority is removed without an Identity request", async ({ page }) => {
  let identityRequests = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/v1/")) identityRequests += 1;
  });

  await page.goto("/enroll#not-an-enrollment-authority");

  await expect(page).toHaveURL("http://localhost:4173/enroll");
  await expect(page.getByRole("alert")).toContainText("missing or invalid");
  expect(identityRequests).toBe(0);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
});

test("rejected enrollment exposes only a bounded error and clears authority", async ({ page }) => {
  const bearer = opaqueValue();
  await page.route("**/v1/webauthn/registration/options", (route) =>
    fulfillJson(route, { error: "invalid_enrollment", message: "internal detail" }, 401)
  );

  await page.goto(`/enroll#${bearer}`);
  await page.getByRole("button", { name: "Create passkey" }).click();

  await expect(page.getByRole("alert")).toContainText("authorization is missing or has expired");
  await expect(page.getByRole("alert")).not.toContainText("internal detail");
  await expect(page.getByRole("button", { name: "Create passkey" })).toBeDisabled();
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
});

test("cancelled WebAuthn registration returns a safe retry state", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Object.getPrototypeOf(navigator.credentials), "create", {
      configurable: true,
      value: async () => {
        throw new DOMException("synthetic cancellation", "NotAllowedError");
      }
    });
  });
  await page.route("**/v1/webauthn/registration/options", (route) =>
    fulfillJson(route, registrationOptions())
  );

  await page.goto(`/enroll#${opaqueValue()}`);
  await page.getByRole("button", { name: "Create passkey" }).click();

  await expect(page.getByRole("alert")).toContainText("prompt was closed");
  await expect(page.getByRole("button", { name: "Create passkey" })).toBeEnabled();
  await page.getByRole("button", { name: "Create passkey" }).click();
  await expect(page.getByRole("alert")).toContainText("prompt was closed");
});

test("registered passkey signs in and opens server-owned security state", async ({ page }) => {
  await addVirtualPasskeyAuthenticator(page);
  const bearer = opaqueValue();

  await page.route("**/v1/webauthn/registration/options", (route) =>
    fulfillJson(route, registrationOptions())
  );
  await page.route("**/v1/webauthn/registration/verify", (route) =>
    fulfillJson(route, { accountId: randomUUID(), credentialId: randomUUID() }, 201)
  );
  await page.goto(`/enroll#${bearer}`);
  await page.getByRole("button", { name: "Create passkey" }).click();
  await expect(page.getByText("Your passkey is ready.")).toBeVisible();

  await page.route("**/v1/webauthn/authentication/options", (route) =>
    fulfillJson(route, authenticationOptions())
  );
  await page.route("**/v1/webauthn/authentication/verify", async (route) => {
    const body = route.request().postDataJSON() as { response?: unknown };
    expect(body.response).toBeTruthy();
    await fulfillJson(route, { expiresAt: new Date(Date.now() + 60_000).toISOString() });
  });
  await page.route("**/v1/security/passkeys", (route) =>
    fulfillJson(route, { passkeys: [], currentCredentialId: null })
  );
  await page.route("**/v1/security/sessions", (route) =>
    fulfillJson(route, { sessions: [] })
  );

  await page.goto("/sign-in?next=security");
  await page.getByRole("button", { name: "Sign in with a passkey" }).click();
  await expect(page).toHaveURL("http://localhost:4173/security");
  await expect(page.getByRole("heading", { name: "Devices you trust." })).toBeVisible();
});

test("security mutations send the session-bound CSRF cookie", async ({ context, page }) => {
  await exerciseSecurity(context, page, false);
});

test("remote exit checks the live list after a lost response", async ({ context, page }) => {
  await exerciseSecurity(context, page, true);
});

async function exerciseSecurity(context: BrowserContext, page: Page, lostResponse: boolean) {
  const csrf = opaqueValue();
  await addVirtualPasskeyAuthenticator(page);
  await context.addCookies([
    {
      name: "__Host-shape_of_you_csrf",
      value: csrf,
      domain: "localhost",
      path: "/",
      secure: true,
      httpOnly: false,
      sameSite: "Lax"
    }
  ]);
  const credentialId = randomUUID();
  const removableCredentialId = randomUUID();
  const currentSessionId = randomUUID();
  const removableSessionId = randomUUID();
  let removablePasskeyActive = true;
  let removableSessionActive = true;
  let remoteAttempts = 0;

  await page.route("**/v1/webauthn/registration/options", async (route) => {
    expect(route.request().headers()["x-csrf-token"] === csrf).toBe(true);
    await fulfillJson(route, registrationOptions());
  });
  await page.route("**/v1/webauthn/registration/verify", async (route) => {
    expect(route.request().headers()["x-csrf-token"] === csrf).toBe(true);
    await fulfillJson(route, { accountId: randomUUID(), credentialId: randomUUID() }, 201);
  });

  await page.route("**/v1/security/passkeys**", async (route) => {
    if (route.request().method() === "PATCH") {
      expect(route.request().headers()["x-csrf-token"] === csrf).toBe(true);
      await fulfillJson(route, { id: credentialId, label: "Renamed" });
      return;
    }
    if (route.request().method() === "DELETE") {
      expect(route.request().headers()["x-csrf-token"] === csrf).toBe(true);
      expect(route.request().url().endsWith(removableCredentialId)).toBe(true);
      removablePasskeyActive = false;
      await fulfillJson(route, { revoked: true, currentSessionRevoked: false });
      return;
    }
    await fulfillJson(route, {
      currentCredentialId: credentialId,
      passkeys: [
        {
          id: credentialId,
          label: "Laptop",
          deviceType: "multiDevice",
          backedUp: true,
          createdAt: new Date().toISOString(),
          lastUsedAt: new Date().toISOString()
        },
        ...(removablePasskeyActive
          ? [{
              id: removableCredentialId,
              label: "Backup phone",
              deviceType: "multiDevice",
              backedUp: true,
              createdAt: new Date().toISOString(),
              lastUsedAt: null
            }]
          : [])
      ]
    });
  });
  await page.route("**/v1/security/sessions**", async (route) => {
    if (route.request().method() === "DELETE") {
      expect(route.request().headers()["x-csrf-token"] === csrf).toBe(true);
      expect(route.request().url().endsWith(removableSessionId)).toBe(true);
      remoteAttempts++;
      if (lostResponse) {
        // First the request is lost, then only the reply is lost.
        removableSessionActive = remoteAttempts === 1;
        await route.abort();
        return;
      }
      removableSessionActive = false;
      await fulfillJson(route, { revoked: true, currentSessionRevoked: false });
      return;
    }
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 60_000).toISOString();
    await fulfillJson(route, {
      sessions: [
        {
          id: currentSessionId,
          credentialId,
          authenticatedAt: now.toISOString(),
          lastActivityAt: now.toISOString(),
          expiresAt,
          current: true
        },
        ...(removableSessionActive
          ? [{
              id: removableSessionId,
              credentialId: removableCredentialId,
              authenticatedAt: now.toISOString(),
              lastActivityAt: now.toISOString(),
              expiresAt,
              current: false
            }]
          : [])
      ]
    });
  });

  await page.goto("/security");
  await page.getByLabel("Name a new passkey (optional)").fill("Travel key");
  await page.getByRole("button", { name: "Add passkey" }).click();
  await expect(page.getByText("Passkey added.")).toBeVisible();

  await page.getByLabel("Rename passkey").first().fill("Renamed");
  await page.getByRole("button", { name: "Save name" }).first().click();
  await expect(page.getByText("Passkey name updated.")).toBeVisible();

  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("listitem")
    .filter({ hasText: "Backup phone" })
    .getByRole("button", { name: "Remove" })
    .click();
  await expect(page.getByText("Passkey removed.")).toBeVisible();

  await page.route("**/v1/security/confirm",async route=>{
    const data=route.request().postDataJSON();
    expect(data.purpose).toBe("logout:"+removableSessionId);
    expect(route.request().headers()["x-csrf-token"]===csrf).toBe(true);
    await fulfillJson(route,data.assertion?{confirmation:opaqueValue()}:authenticationOptions());
  });
  await page.getByRole("button", { name: "Revoke" }).click();
  await page.getByRole("button", { name: "Verify and sign out" }).click();
  if (lostResponse) {
    await expect(page.getByRole("alert").filter({ hasText: "Could not confirm sign-out" })).toBeVisible();
    await expect(page.getByText("Session revoked.")).toHaveCount(0);
    await page.getByRole("button", { name: "Revoke" }).click();
    await page.getByRole("button", { name: "Verify and sign out" }).click();
  }
  await expect(page.getByText("Session revoked.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Revoke" })).toHaveCount(0);
  expect(remoteAttempts).toBe(lostResponse ? 2 : 1);

  await page.route("**/v1/profile", route => fulfillJson(route, { error: "session_required" }, 401));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page).toHaveURL("http://localhost:4173/sign-in?next=security");
}

test("security never promises recovery when email delivery is unavailable", async ({ page }) => {
  await page.route("**/v1/profile", route => fulfillJson(route, { displayName: "Alex", language: "en" }));
  await page.route("**/v1/security/passkeys", route => fulfillJson(route, { passkeys: [], currentCredentialId: null }));
  await page.route("**/v1/security/sessions", route => fulfillJson(route, { sessions: [] }));
  await page.route("**/v1/security/recovery", route => fulfillJson(route, {
    available: false, address: "a•••@example.test", totp: true, remaining: 3
  }));
  await page.goto("/security");
  await expect(page.getByText(/Email delivery is unavailable/)).toBeVisible();
  await expect(page.getByText("Recovery is ready")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add passkey" })).toBeEnabled();
});

test("unauthenticated security state redirects to same-origin sign-in", async ({ page }) => {
  await page.route("**/v1/security/passkeys", (route) =>
    fulfillJson(route, { error: "session_required" }, 401)
  );
  await page.route("**/v1/security/sessions", (route) =>
    fulfillJson(route, { error: "session_required" }, 401)
  );

  await page.goto("/security");

  await expect(page).toHaveURL("http://localhost:4173/sign-in?next=security");
});

test("failed period clears old evidence and retry uses the selected range", async ({ page }) => {
  await mockApiSession(page, 204);
  await mockProgressDataCoverage(page);
  await page.clock.setFixedTime(new Date("2026-08-18T12:00:00Z"));
  let years = 0;
  await page.route("**/api/v1/progress-overview?*", route => {
    const from = new URL(route.request().url()).searchParams.get("from");
    const year = from === "2025-08-19";
    if (year && ++years === 1) return fulfillJson(route, {}, 503);
    return fulfillJson(route, { from, to: "2026-08-18", timezone: "UTC", days: [],
      metrics: [{ key: "weight_kg", points: [{ localDate: "2026-08-18", value: year ? 79 : 75 }] }] });
  });
  await page.goto("/trends");
  const chart = page.getByLabel("Progress chart");
  await expect(chart).toContainText("75 kg");
  await chart.getByRole("button", { name: "Year" }).click();
  await expect(chart.getByRole("alert")).toBeVisible();
  await expect(chart).not.toContainText("75 kg");
  await chart.getByRole("button", { name: "Try again" }).click();
  await expect(chart).toContainText("79 kg");
  expect(years).toBe(2);
});

test("privacy only presents an empty list after successful retry", async ({ page }) => {
  await mockApiSession(page, 204);
  let failed = true;
  await page.route("**/api/v1/recovery/connections", route => fulfillJson(route, { items: [] }, failed ? 503 : 200));
  await page.goto("/privacy");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByText("No wearable connections.")).toHaveCount(0);
  failed = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("No wearable connections.")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("journal marks recorded dates from one request per month", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-08-18T12:00:00Z"));
  await mockApiSession(page, 204);
  const months: (string | null)[] = [];
  let dayReads = 0;
  await page.route("**/api/v1/day-projections?*", route => { dayReads++; return route.abort(); });
  await page.route("**/api/v1/progress-overview?*", route => {
    const from = new URL(route.request().url()).searchParams.get("from");
    months.push(from);
    return fulfillJson(route, { days: [{ localDate: from, facts: { meals: 1 } }], metrics: [] });
  });
  await page.goto("/journal");
  const calendar = page.locator(".calendar");
  await expect(calendar.getByRole("link")).toHaveAccessibleName(/August 1, 2026, Calories/);
  await expect(page.getByRole("button", { name: "Next month" })).toBeDisabled();
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(calendar.getByRole("link")).toHaveAccessibleName(/July 1, 2026/);
  expect(months).toEqual(["2026-08-01", "2026-07-01"]);
  expect(dayReads).toBe(0);
});

test("device theme responds to the OS and explicit choice survives reload", async ({ page }) => {
  await mockApiSession(page, 401);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(html).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: "Appearance" }).click();
  await page.getByRole("button", { name: "Dark" }).click();
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Appearance" }).click();
  await page.getByRole("button", { name: "Use device setting" }).click();
  await expect(html).toHaveAttribute("data-theme", "light");
});

for (const locale of ["ru-RU", "de-DE"]) {
  test.describe(locale, () => {
    test.use({ locale });
    test("enrollment suggests a supported language and account takes precedence", async ({ page }) => {
      await page.goto("/enroll#" + opaqueValue());
      await expect(page.locator("#language")).toHaveValue(locale === "ru-RU" ? "ru" : "en");
      const ru = locale !== "ru-RU";
      await page.route("**/api/browser-auth/session", route =>
        route.fulfill({ status: 204, headers: ru ? { "content-language": "ru" } : {}, body: "" }));
      await page.setViewportSize({ width: 320, height: 720 });
      await page.route("**/v1/profile", route => fulfillJson(route, { displayName: "Alex", language: ru ? "ru" : "en" }));
      await page.goto("/settings");
      await expect(page.getByText("Alex")).toBeVisible();
      await expect(page.getByRole("heading", { name: ru ? "Настройки" : "Settings" })).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("lang", ru ? "ru" : "en");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  });
}

test("profile saves without loading devices and failed saves preserve the language", async ({ page, context }) => {
  let securityReads = 0;
  let attempts = 0;
  await context.addCookies([{
    name: "__Host-shape_of_you_csrf", value: opaqueValue(), domain: "localhost", path: "/", secure: true
  }]);
  await page.route("**/v1/profile", route => fulfillJson(route, { displayName: "Alex", language: "en" }));
  await page.route("**/v1/security/**", route => {
    if (!route.request().url().endsWith("/language")) {
      securityReads++;
      return fulfillJson(route, {}, 503);
    }
    expect(route.request().method()).toBe("PATCH");
    expect(Boolean(route.request().headers()["x-csrf-token"])).toBe(true);
    expect(route.request().postDataJSON()).toEqual({ language: "ru" });
    return fulfillJson(route, { language: "ru" }, ++attempts === 1 ? 503 : 200);
  });
  await page.goto("/settings");
  await expect(page.getByText("Alex")).toBeVisible();
  const russian = page.getByRole("button", { name: "Русский" });
  await russian.click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await russian.click();
  await expect(page.getByText("Язык сохранён в профиле")).toBeVisible();
  expect(securityReads).toBe(0);
});

test("session outage has a retry and restores the requested day", async ({ page }) => {
  let status = 503;
  await page.route("**/api/browser-auth/session", route => route.fulfill({ status, body: "" }));
  await mockOpenToday(page);
  await page.goto("/days/2026-08-17?timezone=UTC");
  await expect(page.getByRole("heading", { name: "Connection interrupted" })).toBeVisible();
  status = 204;
  await page.getByRole("link", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "August 17, 2026" })).toBeVisible();
});

test("journal uses the saved timezone, shows body facts, refreshes and separates device totals", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-08-18T21:30:00Z"));
  await mockApiSession(page, 204);
  await page.route("**/api/v1/daily-assessment/preferences", route => fulfillJson(route, { timezone: "Europe/Moscow" }));
  await page.route("**/api/v1/progress-overview?*", route => {
    expect(new URL(route.request().url()).searchParams.get("to")).toBe("2026-08-19");
    return fulfillJson(route, { days: [{ localDate: "2026-08-18", facts: { bodyMeasurementSessions: 1 } }], metrics: [] });
  });
  let edited = false;
  await page.route("**/api/v1/day-projections?*", route => fulfillJson(route, {
    localDate: "2026-08-18", timezone: "Europe/Moscow", asOf: "2026-08-18T21:30:00Z",
    snapshot: {
      physical: { weightMeasurements: [], bodyMeasurementSessions: [{ values: [{ metric: "waist", value: 81, unit: "cm" }] }] },
      nutrition: edited ? {
        totals: { mealCount: 1, caloriesKcal: 420, proteinG: 15 }, meals: [{ kind: "breakfast" }],
        connectedDay: { values: { consumedCaloriesKcal: 900 } }
      } : { totals: { mealCount: 0 } },
      training: { workoutSessions: [] }, recovery: { assessments: [] }
    }
  }));
  await page.goto("/journal");
  await page.locator(".calendar").getByRole("link", { name: /Body measurements/ }).click();
  await expect(page.getByText("Waist · 81 cm")).toBeVisible();
  edited = true;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByText("Breakfast")).toBeVisible();
  await expect(page.locator(".calories_kcal")).toContainText("420 kcal");
  await expect(page.getByText("Calories · 900 kcal")).toBeVisible();
});

test.describe("journal time zone on narrow screens", () => {
  test.use({ timezoneId: "Europe/Moscow", viewport: { width: 320, height: 680 } });

  for (const language of ["ru", "en"]) {
    test(`keeps the ${language} device hint outside the picker`, async ({ page }) => {
      const ru = language === "ru";
      await page.route("**/api/browser-auth/session", route =>
        route.fulfill({ status: 204, headers: { "content-language": language } }));
      await page.route("**/api/v1/daily-assessment/preferences", route =>
        fulfillJson(route, { timezone: "Europe/Moscow" }));
      await page.goto("/timezone");
      const picker = page.getByRole("combobox", { name: ru ? "Часовой пояс дневника" : "Journal time zone", exact: true });
      const match = ru ? "Совпадает с часовым поясом устройства" : "Matches your device time zone";
      await expect(picker).toHaveAccessibleDescription(match);
      await expect(picker.locator("option:checked")).toHaveText("Europe/Moscow");
      const field = await picker.boundingBox();
      const hint = await page.getByText(match, { exact: true }).boundingBox();
      expect(field!.height).toBeGreaterThanOrEqual(48);
      expect(hint!.y).toBeGreaterThanOrEqual(field!.y + field!.height);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

      await picker.selectOption("UTC");
      await expect(picker).toHaveAccessibleDescription(ru ? "Часовой пояс устройства — Europe/Moscow" : "Device time zone — Europe/Moscow");
      await picker.selectOption("Europe/Moscow");
      await expect(picker).toHaveAccessibleDescription(match);
    });
  }
});

test("an explicit timezone change updates the journal date", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-08-18T21:30:00Z"));
  await mockApiSession(page, 204);
  let timezone = "UTC";
  await page.route("**/api/v1/daily-assessment/preferences", route => {
    if (route.request().method() === "PUT") {
      expect(route.request().postDataJSON()).toEqual({ timezone: "Europe/Moscow" });
      timezone = "Europe/Moscow";
    }
    return fulfillJson(route, { timezone });
  });
  await page.goto("/timezone");
  await page.getByLabel("Journal time zone").selectOption("Europe/Moscow");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Time zone saved")).toBeVisible();
  await mockOpenToday(page);
  await page.locator("form").getByRole("link", { name: "Today" }).click();
  await expect(page.getByRole("link", { name: /Open day/ })).toHaveAttribute("href", "/days/2026-08-19?timezone=Europe%2FMoscow");
});

test("Russian erasure status advances without reloading the page", async ({ page }) => {
  await page.clock.install();
  await page.route("**/api/browser-auth/session", route =>
    route.fulfill({ status: 204, headers: { "content-language": "ru" }, body: "" }));
  await page.route("**/api/v1/recovery/connections", route => fulfillJson(route, { items: [] }));
  const id = randomUUID();
  let requests = 0;
  await page.route("**/api/v1/recovery/erasure-requests/*", route => fulfillJson(route, {
    id, status: ++requests === 1 ? "processing" : "completed", completedAt: "2026-09-03T12:00:01.000Z"
  }));
  await page.goto("/privacy?erasureRequestId=" + id);
  await expect(page.getByText(/Удаляем данные/)).toBeVisible();
  await page.clock.fastForward(11000);
  await expect(page.getByText(/Удаление завершено/)).toBeVisible();
});

test("a refused sign-out with a live session stays on the retry screen", async ({ context, page }) => {
  await context.addCookies([{
    name: "__Host-shape_of_you_api_csrf", value: opaqueValue(), domain: "localhost", path: "/", secure: true
  }]);
  let active = true;
  let attempts = 0;
  await page.route("**/api/browser-auth/session", route =>
    route.fulfill({ status: active ? 204 : 401, body: "" }));
  await page.route("**/api/browser-auth/sign-out", route => {
    active = ++attempts === 1;
    return route.fulfill({ status: active ? 401 : 204, body: "" });
  });
  await page.goto("/sign-out");
  const finish = page.getByRole("button", { name: "Finish signing out" });
  await finish.click();
  await expect(page.getByRole("alert")).toContainText("Your journal may still be open");
  await expect(page).toHaveURL(/\/sign-out$/);
  await finish.click();
  await expect(page.getByRole("link", { name: "Continue with a passkey" })).toBeVisible();
  expect(attempts).toBe(2);
});
