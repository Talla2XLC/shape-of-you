import { describe, expect, it, vi } from "vitest";
import { Logger } from "@nestjs/common";

import { GarminPersonalProvider } from "../src/integrations/garmin-personal/provider.js";
import { extractOriginalFit } from "../src/integrations/garmin-personal/zip.js";

const key = "synthetic-personal-key";
const oneFit = "UEsDBBQAAAAIAJJUdF3ogR9qDAAAABAAAAAMAAAAYWN0aXZpdHkuZml041NgAAM9N88QEA0AUEsBAhQDFAAAAAgAklR0XeiBH2oMAAAAEAAAAAwAAAAAAAAAAAAAAIABAAAAAGFjdGl2aXR5LmZpdFBLBQYAAAAAAQABADoAAAA2AAAAAAA=";
const noFit = "UEsDBBQAAAAIAJJUdF3BEgfVEgAAABAAAAAKAAAAcmVhZG1lLnR4dMvLV0hMLsksyyypVEjLzEkFAFBLAQIUAxQAAAAIAJJUdF3BEgfVEgAAABAAAAAKAAAAAAAAAAAAAACAAQAAAAByZWFkbWUudHh0UEsFBgAAAAABAAEAOAAAADoAAAAAAA==";
const twoFits = "UEsDBBQAAAAIAJJUdF3ogR9qDAAAABAAAAAMAAAAYWN0aXZpdHkuZml041NgAAM9N88QEA0AUEsDBBQAAAAIAJJUdF3ogR9qDAAAABAAAAAKAAAAc2Vjb25kLmZpdONTYAADPTfPEBANAFBLAQIUAxQAAAAIAJJUdF3ogR9qDAAAABAAAAAMAAAAAAAAAAAAAACAAQAAAABhY3Rpdml0eS5maXRQSwECFAMUAAAACACSVHRd6IEfagwAAAAQAAAACgAAAAAAAAAAAAAAgAE2AAAAc2Vjb25kLmZpdFBLBQYAAAAAAgACAHIAAABqAAAAAAA=";

function token(expiresAt = Math.floor(Date.now() / 1000) + 86_400): string {
  return `header.${Buffer.from(JSON.stringify({ exp: expiresAt })).toString("base64url")}.signature`;
}
function json(data: unknown): Response { return new Response(JSON.stringify(data), { headers: { "content-type": "application/json" } }); }
function fake(overrides: (url: URL, init: RequestInit | undefined) => Response | undefined = () => undefined) {
  return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const override = overrides(url, init);
    if (override) return override;
    if (url.pathname.endsWith("/token")) return new Response(token());
    if (url.pathname.endsWith("/settings")) return json({ timeZone: "Europe/Moscow" });
    if (url.pathname.endsWith("/dailysummaries")) return json({ data: [] });
    if (url.pathname.endsWith("/search/activities")) return json([]);
    if (url.pathname.endsWith("/dailySleep") || url.pathname.endsWith("/dailyHeartRate")) return new Response(null, { status: 204 });
    if (["/hrv-service/", "/metrics-service/", "/weight-service/", "/fitnessage-service/", "/nutrition-service/", "/wellness-service/wellness/bodyBattery/"].some(path => url.pathname.startsWith(path))) return new Response(null, { status: 204 });
    throw new Error("Unexpected test request");
  });
}

describe("Garmin Personal API transport", () => {
  const noSleep = { id: null, calendarDate: null, userProfilePK: null, sleepTimeSeconds: null,
    deviceRemCapable: true, retro: false, sleepNeed: { actual: 480 }, futureMetadata: "ignored" };

  it("requests only claimed history and grants no authority over skipped measurements", async () => {
    const date = "2026-12-25";
    const request = fake(url => url.pathname.endsWith("/dailyHeartRate") ?
      json({ calendarDate: date, userProfilePK: 42, restingHeartRate: 54 }) : undefined);
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, date, date, "scope", { historySources: ["pulse"] });
    expect(result).toMatchObject({ externalUserId: "42", incomplete: false, connectedDays: [], bodyMeasurements: [],
      wellness: [{ restingHeartRate: 54, authoritativeFactKeys: ["resting_heart_rate"] }] });
    expect(request.mock.calls.map(([url]) => new URL(String(url)).pathname.split("/").at(-1))).toEqual(["token", "settings", "dailyHeartRate"]);
  });

  it.each([true, false])("holds unattempted history sources after throttling (HRV owner verified=%s)", async verified => {
    const date = "2026-12-25";
    const request = fake(url => {
      if (verified && url.pathname.includes("/hrv-service/")) return json({ userProfilePk: 42, hrvSummaries: [] });
      if (url.pathname.includes("/metrics-service/")) return new Response(null, { status: 429 });
      return undefined;
    });
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, date, date, "scope",
      { historySources: ["hrv", "vo2", "sleep", "activities", "weight", "nutrition"] });
    expect(result.deferActivityFiles).toBe(true);
    expect(result.incompleteSources?.slice().sort()).toEqual(["activities", ...verified ? [] : ["hrv"], "nutrition", "sleep", "vo2", "weight"]);
    expect(request.mock.calls).toHaveLength(4);
  });

  it.each([true, false])("verifies an isolated battery chart without republishing its owner lookup (available=%s)", async available => {
    const date = "2026-12-25";
    const request = fake(url => {
      if (url.pathname.endsWith("/dailysummaries")) return json({ data: available ?
        [{ calendarDate: date, userProfilePk: 42, movement: { steps: { value: 100 } } }] : [] });
      if (url.pathname.includes("/bodyBattery/")) return json([{ date, bodyBatteryValueDescriptorDTOList: [
        { bodyBatteryValueDescriptorKey: "timestamp", bodyBatteryValueDescriptorIndex: 0 },
        { bodyBatteryValueDescriptorKey: "bodyBatteryLevel", bodyBatteryValueDescriptorIndex: 1 }
      ], bodyBatteryValuesArray: [[Date.parse("2026-12-25T09:00:00Z"), 52]] }]);
      return undefined;
    });
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, date, date, "scope", { historySources: ["battery"] });
    expect(result.connectedDays).toEqual([]);
    if (available) {
      expect(result).toMatchObject({ externalUserId: "42", incomplete: false,
        wellness: [{ steps: null, authoritativeFactKeys: ["body_battery_instant"], bodyBatteryInstant: { value: 52 } }] });
    } else {
      expect(result).toMatchObject({ wellness: [], incompleteSources: ["battery"] });
    }
  });

  it.each(["failed", "empty"] as const)("preserves HRV authority when the daily owner lookup is %s", async lookup => {
    const date = "2026-12-25";
    const request = fake(url => {
      if (url.pathname.endsWith("/dailysummaries")) return lookup === "failed" ? new Response(null, { status: 503 }) : json({ data: [] });
      if (url.pathname.includes("/hrv-service/")) return json({ userProfilePk: 42, hrvSummaries: [] });
      if (url.pathname.includes("/bodyBattery/")) return json([]);
      return undefined;
    });
    const provider = new GarminPersonalProvider({ fetch: request });
    for (const historySources of [["hrv", "battery"], ["summary", "hrv"], ["summary", "hrv", "battery"]] as const) {
      const result = await provider.reconcile(key, date, date, "scope", { historySources });
      expect(result.wellness).toHaveLength(1);
      expect(result.wellness[0]?.authoritativeFactKeys).toEqual(["hrv_rmssd"]);
      expect(result.wellness[0]?.bodyBatteryInstant).toBeUndefined();
      expect(result.incompleteSources ?? []).toEqual(lookup === "failed" ? historySources.filter(key => key !== "hrv") : []);
    }
  });

  it("uses only the dated HRV row to confirm an empty chart in a sparse range", async () => {
    const first = "2026-12-24", last = "2026-12-25";
    const request = fake(url => {
      if (url.pathname.includes("/hrv-service/")) return json({ userProfilePk: 42, hrvSummaries: [
        { calendarDate: first, lastNightAvg: 54 }
      ] });
      if (url.pathname.includes("/bodyBattery/")) return json([]);
      return undefined;
    });
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, first, last, "scope",
      { historySources: ["hrv", "battery"] });
    expect(result.wellness.map(row => row.authoritativeFactKeys)).toEqual([
      ["hrv_rmssd", "body_battery_instant"], ["hrv_rmssd"]
    ]);
  });

  it("retries both anonymous empty responses if the requested summary failed", async () => {
    const date = "2026-12-25";
    const request = fake(url => url.pathname.endsWith("/dailysummaries") ? new Response(null, { status: 503 }) : undefined);
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, date, date, "scope",
      { historySources: ["summary", "hrv", "battery"] });
    expect(result.wellness).toEqual([]);
    expect(result.incompleteSources?.slice().sort()).toEqual(["battery", "hrv", "summary"]);
  });

  it.each(["hrv", "battery"] as const)("replays sparse %s days without granting authority over other sources", async source => {
    const first = "2026-12-24", last = "2026-12-25";
    const request = fake(url => {
      if (url.pathname.endsWith("/dailysummaries")) return json({ data: [first, last].map(calendarDate =>
        ({ calendarDate, userProfilePk: 42, movement: { steps: { value: 100 } } })) });
      if (url.pathname.includes("/hrv-service/")) return json({ userProfilePk: 42, hrvSummaries: [
        { calendarDate: first, lastNightAvg: 54 }
      ] });
      if (url.pathname.includes("/bodyBattery/")) return json([{ date: first, bodyBatteryValueDescriptorDTOList: [
        { bodyBatteryValueDescriptorKey: "timestamp", bodyBatteryValueDescriptorIndex: 0 },
        { bodyBatteryValueDescriptorKey: "bodyBatteryLevel", bodyBatteryValueDescriptorIndex: 1 }
      ], bodyBatteryValuesArray: [[Date.parse("2026-12-24T09:00:00Z"), 52]] }]);
      return undefined;
    });
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, first, last, "scope", { historySources: [source] });
    expect(result.incomplete).toBe(false);
    expect(result.connectedDays).toEqual([]);
    expect(result.wellness.map(row => row.localDate)).toEqual([first, last]);
    expect(result.wellness[1]).toMatchObject({ authoritativeFactKeys: [source === "hrv" ? "hrv_rmssd" : "body_battery_instant"],
      ...(source === "hrv" ? { hrvRmssd: null } : { bodyBatteryInstant: null }) });
  });

  it("keeps daily watch data across three weeks without a scale, including undated sleep metadata during travel", async () => {
    const dates = Array.from({ length: 21 }, (_, i) => new Date(Date.UTC(2026, 11, 25 + i)).toISOString().slice(0, 10));
    let zone = "Europe/Moscow";
    const request = fake(url => {
      const date = url.searchParams.get("date");
      if (url.pathname.endsWith("/settings")) return json({ timeZone: zone });
      if (url.pathname.includes("/weight/all/")) return json([]);
      if (url.pathname.endsWith("/dailysummaries")) return json({ data: dates.map(calendarDate => ({
        calendarDate, userProfilePk: 42, calories: { burnedTotal: 2200 }, movement: { steps: { value: 1234 } },
        bodyBattery: { latestValue: 64 }
      })) });
      if (url.pathname.includes("/hrv-service/")) return json({ userProfilePk: 42,
        hrvSummaries: dates.map(calendarDate => ({ calendarDate, lastNightAvg: 60 })) });
      if (url.pathname.endsWith("/dailySleep")) return json(date === dates[0] ? noSleep :
        { calendarDate: date, userProfilePK: 42, sleepTimeSeconds: 24000 });
      if (url.pathname.endsWith("/dailyHeartRate")) return json({ calendarDate: date, userProfilePK: 42, restingHeartRate: 54 });
      if (url.pathname.endsWith("/search/activities")) return json([{ activityId: 101, ownerId: 42 }]);
      if (url.pathname.endsWith("/activity/101")) return json({ activityId: 101, userProfileId: 42, activityName: "Walk",
        timeZoneUnitDTO: { timeZone: "Asia/Bangkok" }, summaryDTO: { startTimeGMT: "2026-12-25T18:00:00", startTimeLocal: "2026-12-26T01:00:00", duration: 600 } });
      return undefined;
    });
    const provider = new GarminPersonalProvider({ fetch: request });
    for (zone of ["Europe/Moscow", "Asia/Shanghai", "Asia/Bangkok"]) {
      const result = await provider.reconcile(key, dates[0]!, dates.at(-1)!, "scope", { bodyMeasurementPersonTimezone: zone });
      expect(result).toMatchObject({ incomplete: false, bodyMeasurements: [], activities: [{ localDate: "2026-12-26" }] });
      expect(result.wellness.map(w => w.localDate)).toEqual(dates);
      expect(result.wellness.slice(1).every(w => w.totalSleepMinutes === 400)).toBe(true);
      expect(result.wellness.every(w => w.hrvRmssd === 60 && w.restingHeartRate === 54 && w.steps === 1234 && w.bodyBatteryLatest === 64)).toBe(true);
      expect(result.connectedDays?.filter(d => d.fitness?.energyMovement?.totalExpenditureKcal === 2200)).toHaveLength(21);
      expect(result.wellness[0]?.naps).toBeUndefined();
      expect(result.wellness[0]?.authoritativeFactKeys).not.toContain("sleep");
      expect(result.wellness[0]?.authoritativeFactKeys).not.toContain("night_heart_rate");
    }
  });

  it.each([{ userProfilePK: 41 }, { calendarDate: "2026-12-24" }, { sleepTimeSeconds: 60 },
    { avgHeartRate: 51 }, { dailyNapDTOS: [{ userProfilePK: 42 }] }])("rejects ambiguous sleep data %j", async fields => {
    const request = fake(url => url.pathname.endsWith("/dailySleep") ? json({ ...noSleep, ...fields }) : undefined);
    await expect(new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-12-25", "2026-12-25"))
      .rejects.toMatchObject({ failureCode: "provider_response_invalid" });
  });

  it("preserves sleep, naps and resting pulse during a temporary outage while publishing steps", async () => {
    const request = fake(url => {
      if (url.pathname.endsWith("/dailySleep") || url.pathname.endsWith("/dailyHeartRate")) return new Response(null, { status: 503 });
      if (url.pathname.endsWith("/dailysummaries")) return json({ data: [{ calendarDate: "2026-12-25", userProfilePk: 42, movement: { steps: { value: 100 } } }] });
      return undefined;
    });
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-12-25", "2026-12-25");
    expect(result).toMatchObject({ incomplete: true, wellness: [{ steps: 100 }] });
    expect(result.wellness[0]?.naps).toBeUndefined();
    for (const field of ["sleep", "sleep_score", "resting_heart_rate", "night_heart_rate", "oxygen_saturation", "minimum_oxygen_saturation", "respiration_rate"])
      expect(result.wellness[0]?.authoritativeFactKeys).not.toContain(field);
  });

  it("distinguishes anonymous empty HRV from an authoritative empty range", async () => {
    const date = "2026-12-25";
    for (const owner of [undefined, null, 42]) {
      const request = fake(url => {
        if (url.pathname.endsWith("/dailysummaries")) return json({ data: [{ calendarDate: date, userProfilePk: 42 }] });
        if (url.pathname.includes("/hrv-service/")) return json({ userProfilePk: owner, hrvSummaries: [] });
        return undefined;
      });
      const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, date, date);
      expect(result.incomplete).toBe(owner == null);
      expect(result.wellness[0]?.authoritativeFactKeys?.includes("hrv_rmssd")).toBe(owner != null);
    }
  });

  it("requires an explicit complete nap list to authorize withdrawals", async () => {
    const date = "2026-12-25";
    for (const dailyNapDTOS of [undefined, null, [{ napTimeSec: 600 }], []]) {
      const request = fake(url => url.pathname.endsWith("/dailySleep")
        ? json({ calendarDate: date, userProfilePK: 42, sleepTimeSeconds: 24000, dailyNapDTOS }) : undefined);
      const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, date, date);
      expect(result.wellness[0]?.totalSleepMinutes).toBe(400);
      expect(result.wellness[0]?.naps).toEqual(dailyNapDTOS?.length === 0 ? [] : undefined);
    }
  });

  it.each([null, undefined])("isolates a Body Battery series with %s descriptors and keeps other sources", async descriptors => {
    const date = "2026-12-28";
    const request = fake(url => {
      if (url.pathname.includes("/bodyBattery/")) return json([
        { date: "2026-12-27", bodyBatteryValueDescriptorDTOList: [
          { bodyBatteryValueDescriptorKey: "timestamp", bodyBatteryValueDescriptorIndex: 0 },
          { bodyBatteryValueDescriptorKey: "bodyBatteryLevel", bodyBatteryValueDescriptorIndex: 1 }
        ], bodyBatteryValuesArray: [[Date.parse("2026-12-27T09:00:00Z"), 52]] },
        { date, bodyBatteryValueDescriptorDTOList: descriptors, bodyBatteryValuesArray: [[Date.parse("2026-12-28T09:00:00Z"), 63]] }
      ]);
      if (url.pathname.endsWith("/dailysummaries")) return json({ data: [{ calendarDate: date, userProfilePk: 42,
        bodyBattery: { latestValue: 55 }, calories: { burnedTotal: 1200 }, movement: { steps: { value: 100 } } }] });
      if (url.pathname.endsWith("/dailySleep")) return json(noSleep);
      return undefined;
    });
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-12-27", date);
    expect(result.incomplete).toBe(true);
    expect(result.incompleteSources).toEqual(["battery"]);
    expect(result.wellness[0]?.bodyBatteryInstant?.value).toBe(52);
    expect(result.wellness[1]).toMatchObject({ localDate: date, bodyBatteryLatest: 55, steps: 100 });
    expect(result.wellness[1]?.bodyBatteryInstant).toBeUndefined();
    expect(result.wellness[1]?.authoritativeFactKeys).not.toContain("body_battery_instant");
    expect(result.connectedDays?.[1]?.fitness?.energyMovement?.totalExpenditureKcal).toBe(1200);
    expect(request.mock.calls.some(([url]) => String(url).includes("/search/activities"))).toBe(true);
  });

  it.each(["duplicate", "oversize", "outside"])("rejects %s unlabeled battery reports", async kind => {
    const row = { date: kind === "outside" ? "2026-12-26" : "2026-12-27", bodyBatteryValuesArray: Array(kind === "oversize" ? 10001 : 1).fill([]) };
    const request = fake(url => url.pathname.includes("/bodyBattery/") ? json(kind === "duplicate" ? [row, row] : [row]) : undefined);
    await expect(new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-12-27", "2026-12-28"))
      .rejects.toMatchObject({ failureCode: "provider_response_invalid" });
  });

  it.each(["all", "range"])("normalizes individual Garmin weigh-ins through the %s route", async route => {
    const date = "2026-11-01";
    const first = { timestampGMT: Date.parse(`${date}T06:00:00Z`), weight: 80000, bmi: 24, bodyFat: 20, bodyWater: 55, muscleMass: 42000, boneMass: 3000 };
    const second = { timestampGMT: Date.parse(`${date}T18:00:00Z`), weight: 81000, bmi: 24 };
    const request = fake(url => {
      if (url.pathname.includes("/weight/all/")) return route === "all" ? json([first, second]) : new Response(null, { status: 400 });
      if (!url.pathname.includes("/weight/range/")) return undefined;
      expect(url.searchParams.get("includeAll")).toBe("true");
      return json({ dailyWeightSummaries: [{ summaryDate: date, numOfWeightEntries: 2, latestWeight: second, allWeightMetrics: [first, second] }],
        totalAverage: { weight: 80500 }, previousDateWeight: { weight: 78000 } });
    });
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, date, date);
    expect(result.incomplete).toBe(false);
    expect(result.bodyMeasurements).toMatchObject([
      { identity: `${date}T06:00:00.000Z`, weightKg: 80, composition: { bmi: 24, bodyFatPercent: 20, bodyWaterPercent: 55, muscleMassKg: 42, boneMassKg: 3 } },
      { identity: `${date}T18:00:00.000Z`, weightKg: 81, composition: { bmi: 24, muscleMassKg: null, boneMassKg: null } }
    ]);
    expect(request.mock.calls.some(([url]) => String(url).includes("/weight/range/"))).toBe(route === "range");
  });

  it.each([{ allWeightMetrics: undefined }, { allWeightMetrics: [] }])("leaves weigh-ins unpublished when the range omits declared records ($allWeightMetrics)", async ({ allWeightMetrics }) => {
    const date = "2026-11-01";
    const request = fake(url => {
      if (url.pathname.includes("/weight/all/")) return json({ unexpected: true });
      if (url.pathname.includes("/weight/range/")) return json({ dailyWeightSummaries: [{ summaryDate: date, numOfWeightEntries: 1, allWeightMetrics, latestWeight: { weight: 80 } }] });
      return undefined;
    });
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, date, date);
    expect(result).toMatchObject({ incomplete: true, bodyMeasurements: [] });
  });

  it("keeps an empty response from the primary weight route authoritative", async () => {
    const date = "2026-11-01";
    const request = fake(url => url.pathname.includes("/weight/all/") ? json([]) : undefined);
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, date, date);
    expect(result).toMatchObject({ incomplete: false, bodyMeasurements: [] });
    expect(request.mock.calls.some(([url]) => String(url).includes("/weight/range/"))).toBe(false);
  });

  it("collects sleep, pulse and activity before a weight throttle and makes no follow-up calls", async () => {
    const date = "2026-12-25";
    const request = fake(url => {
      if (url.pathname.endsWith("/dailySleep")) return json({ calendarDate: date, userProfilePK: 42, sleepTimeSeconds: 24000 });
      if (url.pathname.endsWith("/dailyHeartRate")) return json({ calendarDate: date, userProfilePK: 42, restingHeartRate: 54 });
      if (url.pathname.includes("/weight/all/")) return new Response(null, { status: 429 });
      return undefined;
    });
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, date, date);
    expect(result).toMatchObject({ incomplete: true, wellness: [{ totalSleepMinutes: 400, restingHeartRate: 54 }], bodyMeasurements: [] });
    expect(request.mock.calls.some(([url]) => String(url).includes("/search/activities"))).toBe(true);
    expect(String(request.mock.calls.at(-1)?.[0])).toContain("/weight/all/");
  });

  it("does not claim progress when every data endpoint fails", async () => {
    const request = fake(url => url.pathname.endsWith("/settings") || url.pathname.endsWith("/token")
      ? undefined : new Response(null, { status: 503 }));
    await expect(new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-12-25", "2026-12-25"))
      .rejects.toMatchObject({ failureCode: "provider_unavailable" });
  });

  it("preserves previous energy evidence on broken chronology without suppressing a valid pulse", async () => {
    const date = "2026-12-25";
    const request = fake(url => {
      if (url.pathname.endsWith("/dailysummaries")) return json({ data: [{ calendarDate: date, userProfilePk: 42,
        wellnessChronology: { endTimestampGmt: "invalid" }, calories: { burnedTotal: 2345 } }] });
      if (url.pathname.endsWith("/dailyHeartRate")) return json({ calendarDate: date, userProfilePK: 42, restingHeartRate: 54 });
      return undefined;
    });
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, date, date);
    expect(result).toMatchObject({ incomplete: true, wellness: [{ restingHeartRate: 54 }] });
    expect(result.connectedDays?.[0]?.fitness).not.toHaveProperty("energyMovement");
  });

  it.each(["all", "range"])("reads the next local weigh-in day via %s without extending wellness dates", async route => {
    const utc = Date.parse("2026-12-24T18:30:00Z");
    const measurement = { timestampGMT: utc, date: utc + 7 * 3600000, calendarDate: "2026-12-25", weight: 80000 };
    const request = fake(url => {
      if (url.pathname.includes("/weight/all/")) return route === "all" ? json([measurement]) : new Response(null, { status: 400 });
      if (url.pathname.includes("/weight/range/")) return json({ dailyWeightSummaries: [{ summaryDate: "2026-12-25", numOfWeightEntries: 1, allWeightMetrics: [measurement] }] });
      return undefined;
    });
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-12-24", "2026-12-24", "scope", {
      bodyMeasurementToDate: "2026-12-25", bodyMeasurementPersonTimezone: "Asia/Bangkok"
    });
    expect(result.incomplete).toBe(false);
    expect(result.bodyMeasurements).toMatchObject([{ measuredAt: "2026-12-24T18:30:00.000Z", localDate: "2026-12-25", timezone: "Asia/Bangkok", weightKg: 80 }]);
    const urls = request.mock.calls.map(([url]) => new URL(String(url)));
    expect(urls.filter(url => url.pathname.includes("/weight-service/")).every(url => url.pathname.endsWith("/2026-12-24/2026-12-25"))).toBe(true);
    expect(urls.find(url => url.pathname.endsWith("/dailysummaries"))?.searchParams.get("endDate")).toBe("2026-12-24");
    expect(urls.filter(url => url.pathname.endsWith("/dailySleep")).map(url => url.searchParams.get("date"))).toEqual(["2026-12-24"]);
  });

  it.each(["object", "array"])("accepts the %s Fitness Age DTO while retaining stale source as-of", async shape => {
    const age = { fitnessAge: 32, achievableFitnessAge: 30, lastUpdated: "2026-10-15T12:00:00Z" };
    const request = fake(url => url.pathname.includes("/fitnessage-service/") ? json(shape === "object" ? age : [age]) : undefined);
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-11-01", "2026-11-01");
    expect(result.connectedDays?.[0]?.fitness?.fitnessAge).toEqual({ fitnessAgeYears: 32, achievableFitnessAgeYears: 30,
      fitnessAgeAsOf: "2026-10-15", fitnessAgeComputedAt: "2026-10-15T12:00:00.000Z" });
  });

  it.each([42, "invalid", [null], { fitnessAge: "32" }, { fitnessAge: 32, lastUpdated: "invalid" }])("omits malformed Fitness Age DTOs without erasing a prior value", async value => {
    const request = fake(url => url.pathname.includes("/fitnessage-service/") ? json(value) : undefined);
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-11-01", "2026-11-01");
    expect(result.incomplete).toBe(true);
    expect(result.connectedDays?.[0]?.fitness).not.toHaveProperty("fitnessAge");
  });

  it("imports primary endpoint groups and keeps Garmin load distinct from historical relative stress", async () => {
    const request = fake(url => {
      if (url.pathname.includes("/hrv-service/")) return json({ userProfilePk: 42, hrvSummaries: [{ calendarDate: "2026-11-01", lastNightAvg: 60, weeklyAvg: 70, lastNight5MinHigh: 110 }] });
      if (url.pathname.endsWith("/dailysummaries")) return json({ data: [{ userProfilePk: 42, calendarDate: "2026-11-01", calories: { burnedActive: 500 }, hydration: { consumedInFractionalMl: 1500 } }] });
      if (url.pathname.includes("/metrics-service/")) return json([{ cycling: { calendarDate: "2026-11-01", vo2MaxPreciseValue: 45.5 } }]);
      if (url.pathname.includes("/nutrition-service/")) return json({ mealDate: "2026-11-01", dailyNutritionContent: { calories: 300, protein: 20 } });
      if (url.pathname.includes("/fitnessage-service/")) return json([{ fitnessAge: 30, achievableFitnessAge: 28, lastUpdated: "2026-10-28T12:00:00Z" }]);
      if (url.pathname.endsWith("/search/activities")) return json([{ activityId: 101, ownerId: 42, manufacturer: "GARMIN" }]);
      if (url.pathname.endsWith("/activity/101")) return json({ activityId: 101, userProfileId: 42, activityName: "Synthetic", timeZoneUnitDTO: { timeZone: "Europe/Moscow" }, summaryDTO: { startTimeGMT: "2026-11-01T06:00:00", startTimeLocal: "2026-11-01T09:00:00", duration: 3600, activityTrainingLoad: 100, trainingStressScore: 50, intensityFactor: 80, calories: 400 }, metadataDTO: { manufacturer: "GARMIN" } });
      return undefined;
    });
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-11-01", "2026-11-01");
    expect(result.wellness[0]).toMatchObject({ hrvRmssd: 60 });
    expect(result.connectedDays?.[0]).toMatchObject({ fitness: { energyMovement: { activeExpenditureKcal: 500 }, vo2Max: { vo2MaxCycling: 45.5 }, fitnessAge: { fitnessAgeAsOf: "2026-10-28", fitnessAgeYears: 30 } }, nutrition: { hydration: { consumedFluidMl: 1500 }, intake: { consumedCaloriesKcal: 300, proteinGrams: 20 } } });
    expect(result.activities[0]).toMatchObject({ trainingLoad: null, trainingLoadBasis: null, providerExerciseLoad: 100, providerExerciseLoadBasis: "garmin_activity_training_load_v1", trainingStressScore: 50, intensityFactor: 0.8, caloriesKcal: 400, garminAttributed: true, deviceName: null });
  });

  it.each([
    ["2026-11-02T00:00:00", true, "2026-11-02T00:00:00.000"],
    ["2026-11-02T00:00:00+03:00", true, "2026-11-02T00:00:00.000"],
    ["2026-11-02T00:00:00Z", true, null],
    ["2026-11-02T00:00:00+02:00", true, null],
    [undefined, true, null],
    ["2026-11-02T00:00:00", false, null]
  ])("retains only corroborated Garmin local coverage (%s, wellness present %s)", async (local, includesWellnessData, expectedLocal) => {
    const request = fake(url => url.pathname.endsWith("/dailysummaries") ? json({ data: [{
      calendarDate: "2026-11-01", userProfilePk: 42, includesWellnessData,
      calories: { burnedTotal: 1800, burnedResting: 1700, burnedActive: 100 },
      wellnessChronology: { endTimestampGmt: "2026-11-01T21:00:00Z", endTimestampLocal: local }
    }] }) : undefined);
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-11-01", "2026-11-01");
    expect(result.connectedDays?.[0]?.fitness).toMatchObject({ energyMovement: { totalExpenditureKcal: 1800 },
      energyObservedThrough: includesWellnessData ? "2026-11-01T21:00:00.000Z" : null,
      energyObservedThroughLocal: expectedLocal });
  });

  it("omits failed source groups without authorizing removal or advancing a complete pass", async () => {
    const request = fake(url => {
      if (url.pathname.endsWith("/dailysummaries")) return json({ data: [{ userProfilePk: 42, calendarDate: "2026-11-01", hydration: { consumedInFractionalMl: 500 } }] });
      if (url.pathname.includes("/hrv-service/") || url.pathname.includes("/nutrition-service/") || url.pathname.includes("/bodyBattery/")) return new Response(null, { status: 503 });
      return undefined;
    });
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-11-01", "2026-11-01");
    expect(result.incomplete).toBe(true);
    expect(result.wellness[0]?.authoritativeFactKeys).not.toContain("hrv_rmssd");
    expect(result.wellness[0]?.authoritativeFactKeys).not.toContain("body_battery_instant");
    expect(result.connectedDays?.[0]?.nutrition).toEqual({ hydration: { consumedFluidMl: 500 } });
  });

  it("stops the pass on a rate-limited added endpoint so worker backoff remains effective", async () => {
    const request = fake(url => url.pathname.includes("/hrv-service/") ? new Response(null, { status: 429 }) : undefined);
    await expect(new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-11-01", "2026-11-01"))
      .rejects.toMatchObject({ failureCode: "provider_rate_limited" });
    expect(request.mock.calls.some(([url]) => String(url).includes("/nutrition-service/"))).toBe(false);
  });

  it("keeps all watch days and verified activities before a late throttle, without logging private values", async () => {
    const dates = ["2026-12-25", "2026-12-26", "2026-12-27"];
    const request = fake(url => {
      if (url.pathname.endsWith("/dailysummaries")) return json({ data: dates.map(calendarDate =>
        ({ calendarDate, userProfilePk: 42, calories: { burnedTotal: 1827 } })) });
      if (url.pathname.endsWith("/dailySleep")) return json({ calendarDate: url.searchParams.get("date"), userProfilePK: 42, sleepTimeSeconds: 24000 });
      if (url.pathname.endsWith("/search/activities")) return json([{ activityId: 101, ownerId: 42 }]);
      if (url.pathname.endsWith("/activity/101")) return json({ activityId: 101, userProfileId: 42, activityName: "Private",
        timeZoneUnitDTO: { timeZone: "UTC" }, summaryDTO: { startTimeGMT: "2026-12-25T18:00:00", startTimeLocal: "2026-12-25T18:00:00", duration: 600 } });
      if (url.pathname.includes("/fitnessage-service/")) return new Response("private response", { status: 429 });
      if (url.pathname.includes("/nutrition-service/")) return new Response("private response", { status: 500 });
      return undefined;
    });
    const warn = vi.spyOn(Logger, "warn").mockImplementation(() => {});
    try {
      const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, dates[0]!, dates[2]!);
      expect(result).toMatchObject({ incomplete: true, deferActivityFiles: true, activities: [{ identity: "101" }] });
      expect(result.wellness.map(w => w.totalSleepMinutes)).toEqual([400, 400, 400]);
      expect(result.connectedDays?.map(d => d.fitness?.energyMovement?.totalExpenditureKcal)).toEqual([1827, 1827, 1827]);
      expect(request.mock.calls.filter(([url]) => String(url).includes("/fitnessage-service/"))).toHaveLength(1);
      expect(warn.mock.calls).toEqual([[{ event: "garmin_import_partial", issues: [
        "fitness_age:provider_rate_limited", "nutrition:provider_unavailable"
      ] }, "GarminPersonalProvider"]]);
    } finally { warn.mockRestore(); }
  });

  it("isolates malformed groups by day and keeps nearby measurements authoritative", async () => {
    const dates = ["2026-12-25", "2026-12-26"];
    const request = fake(url => {
      const date = url.searchParams.get("date");
      if (url.pathname.endsWith("/dailysummaries")) return json({ data: dates.map(calendarDate => ({
        calendarDate, userProfilePk: 42, movement: { steps: { value: 42 } }, calories: { burnedTotal: 2345 }, hydration: "invalid" })) });
      if (url.pathname.endsWith("/dailyHeartRate")) return json({ calendarDate: date, userProfilePK: 42, restingHeartRate: date === dates[0] ? 0 : 55 });
      if (url.pathname.endsWith("/dailySleep")) return json({ calendarDate: date, userProfilePK: 42, sleepTimeSeconds: date === dates[1] ? -1 : 25200 });
      if (url.pathname.includes("/hrv-service/")) return json({ userProfilePk: 42, hrvSummaries: "invalid" });
      if (url.pathname.includes("/bodyBattery/")) return json({ unexpected: true });
      if (url.pathname.includes("/nutrition-service/")) return new Response("not JSON");
      return undefined;
    });
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, dates[0]!, dates[1]!);
    expect(result).toMatchObject({ incomplete: true, wellness: [
      { totalSleepMinutes: 420, steps: 42 }, { restingHeartRate: 55, steps: 42 }
    ] });
    expect(result.wellness[0]?.authoritativeFactKeys).not.toContain("resting_heart_rate");
    expect(result.wellness[1]?.authoritativeFactKeys).not.toContain("sleep");
    for (const row of result.wellness) {
      expect(row.authoritativeFactKeys).not.toContain("body_battery_instant");
      expect(row.authoritativeFactKeys).not.toContain("hrv_rmssd");
    }
    for (const day of result.connectedDays!) {
      expect(day.fitness?.energyMovement?.totalExpenditureKcal).toBe(2345);
      expect(day.nutrition).toEqual({});
    }
  });

  it("fails closed on revoked access even after collecting valid daily rows", async () => {
    const request = fake(url => {
      if (url.pathname.endsWith("/dailysummaries")) return json({ data: [{ calendarDate: "2026-12-25", userProfilePk: 42 }] });
      if (url.pathname.includes("/nutrition-service/")) return new Response(null, { status: 403 });
      return undefined;
    });
    await expect(new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-12-25", "2026-12-25"))
      .rejects.toMatchObject({ failureCode: "authorization_required" });
  });

  it("checks current read authority immediately before every added endpoint", async () => {
    let checks = 0, requests = 0;
    const request = fake();
    const guarded = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      requests++;
      expect(checks).toBeGreaterThanOrEqual(requests);
      return request(input, init);
    });
    await new GarminPersonalProvider({ fetch: guarded }).reconcile(key, "2026-11-01", "2026-11-01", "scope", { beforeRequest: async () => { checks++; } });
    expect(guarded.mock.calls.some(([url]) => String(url).includes("/hrv-service/"))).toBe(true);
    expect(guarded.mock.calls.some(([url]) => String(url).includes("/weight-service/"))).toBe(true);
    expect(guarded.mock.calls.some(([url]) => String(url).includes("/nutrition-service/"))).toBe(true);
  });

  it.each([1000, 2500])("bounds multi-day passes with %i ms independent reads", async delay => {
    vi.useFakeTimers();
    try {
      const start = Date.now();
      const upstream = fake();
      const request = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        await new Promise<void>(resolve => setTimeout(resolve, delay));
        return upstream(input, init);
      });
      const pass = new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-11-01", "2026-11-15");
      await vi.runAllTimersAsync();
      await expect(pass).resolves.toMatchObject({ incomplete: false });
      expect(Date.now() - start).toBeLessThan(45 * delay);
      expect(request.mock.calls.filter(([url]) => String(url).includes("/bodyBattery/"))).toHaveLength(1);
    } finally { vi.useRealTimers(); }
  });

  it("inspects an empty cutover candidate without inventing an account ID or retaining its token", async () => {
    const request = fake();
    const provider = new GarminPersonalProvider({ fetch: request });
    await expect(provider.inspectCutoverCandidate(key)).resolves.toEqual({ externalUserId: null, activityPresent: false, originalFit: null });
    await provider.inspectCutoverCandidate(key);
    expect(request.mock.calls.filter(([url]) => String(url).endsWith("/token"))).toHaveLength(2);
  });

  it("rejects conflicting candidate owners before downloading a FIT", async () => {
    const request = fake(url => url.pathname.endsWith("/search/activities") ?
      json([{ activityId: 101, ownerId: 41 }, { activityId: 102, ownerId: 42 }]) : undefined);
    await expect(new GarminPersonalProvider({ fetch: request }).inspectCutoverCandidate(key))
      .rejects.toMatchObject({ failureCode: "provider_response_invalid" });
    expect(request.mock.calls.some(([url]) => String(url).includes("/download-service/"))).toBe(false);
  });

  it("stops before the next external read when cutover authority expires", async () => {
    const request = fake();
    let checks = 0;
    const stopped = new Error("Synthetic policy expired");
    const beforeRequest = async () => { if (++checks === 3) throw stopped; };
    await expect(new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-11-01", "2026-11-01", "scope", { beforeRequest }))
      .rejects.toBe(stopped);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("pads only activity transport dates while preserving the exact wellness date window", async () => {
    const request = fake();
    await new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-11-01", "2026-11-01", "scope", {
      activityFromDate: "2026-10-30", activityToDate: "2026-11-03"
    });
    const urls = request.mock.calls.map(([url]) => new URL(String(url)));
    expect(urls.find(url => url.pathname.endsWith("/dailysummaries"))?.searchParams.get("startDate")).toBe("2026-11-01");
    expect(urls.find(url => url.pathname.endsWith("/search/activities"))?.searchParams.get("startDate")).toBe("2026-10-30");
    expect(urls.find(url => url.pathname.endsWith("/search/activities"))?.searchParams.get("endDate")).toBe("2026-11-03");
  });

  it("verifies a key without any activity, health records, identity, or retained token", async () => {
    const request = fake((url) => url.pathname.endsWith("/settings") ? json({}) : undefined);
    const provider = new GarminPersonalProvider({ fetch: request });
    await provider.verifyKey(key);
    await provider.verifyKey(key);
    expect(request.mock.calls.filter(([url]) => String(url).endsWith("/token"))).toHaveLength(2);
    const [url, options] = request.mock.calls[0]!;
    expect(url).toBe("https://personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token");
    expect(options).toMatchObject({ method: "POST", redirect: "error", headers: { authorization: `ApiKey ${key}`, accept: "*/*" } });
  });

  it("accepts an empty account and only caches tokens in the same connection generation", async () => {
    const request = fake((url) => url.pathname.endsWith("/settings") ? json({}) : undefined);
    const provider = new GarminPersonalProvider({ fetch: request });
    await expect(provider.reconcile(key, "2026-11-01", "2026-11-01", "connection:consent-1"))
      .resolves.toMatchObject({ wellness: [], activities: [], externalUserId: null, incomplete: false });
    await provider.reconcile(key, "2026-11-01", "2026-11-01", "connection:consent-1");
    expect(request.mock.calls.filter(([url]) => String(url).endsWith("/token"))).toHaveLength(1);
    await provider.reconcile(key, "2026-11-01", "2026-11-01", "connection:consent-2");
    await provider.reconcile("synthetic-replacement-key", "2026-11-01", "2026-11-01", "connection:consent-2");
    expect(request.mock.calls.filter(([url]) => String(url).endsWith("/token"))).toHaveLength(3);
    provider.forget(key);
    await provider.reconcile(key, "2026-11-01", "2026-11-01", "connection:consent-1");
    expect(request.mock.calls.filter(([url]) => String(url).endsWith("/token"))).toHaveLength(4);
    for (const [url, options] of request.mock.calls) {
      expect(new URL(String(url)).origin).toBe("https://personal.connectapi.garmin.com");
      expect(String(url)).not.toContain(key);
      expect(options?.redirect).toBe("error");
    }
  });

  it("deduplicates concurrent token acquisition and expires memory tokens before reuse", async () => {
    vi.useFakeTimers();
    try {
      const request = fake();
      const provider = new GarminPersonalProvider({ fetch: request });
      await Promise.all([provider.reconcile(key, "2026-11-01", "2026-11-01", "one"), provider.reconcile(key, "2026-11-01", "2026-11-01", "one")]);
      expect(request.mock.calls.filter(([url]) => String(url).endsWith("/token"))).toHaveLength(1);
      vi.setSystemTime(Date.now() + 86_400_000);
      await provider.reconcile(key, "2026-11-01", "2026-11-01", "one");
      expect(request.mock.calls.filter(([url]) => String(url).endsWith("/token"))).toHaveLength(2);
    } finally { vi.useRealTimers(); }
  });

  it("maps documented wellness values without substituting minimum pulse, naps, or seven-day averages", async () => {
    const request = fake((url) => {
      if (url.pathname.endsWith("/dailysummaries")) return json({ data: [{ userProfilePk: 42, calendarDate: "2026-11-01", bodyBattery: { minValue: 18, maxValue: 91, latestValue: 60 }, movement: { steps: { value: 1234 } }, wellnessChronology: { endTimestampGmt: "2026-11-01T10:00:00" }, heartRate: { restingValue: 30 } }] });
      if (url.pathname.endsWith("/dailySleep")) return json({ userProfilePK: 42, calendarDate: "2026-11-01", sleepTimeSeconds: 27_000, napTimeSeconds: 600, sleepScores: { overall: { value: 90 } }, avgHeartRate: 54.5, averageSpO2Value: 97.2, averageRespirationValue: 14.3 });
      if (url.pathname.endsWith("/dailyHeartRate")) return json({ userProfilePK: 42, calendarDate: "2026-11-01", restingHeartRate: 51, minHeartRate: 30, lastSevenDaysAvgRestingHeartRate: 55 });
      return undefined;
    });
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-11-01", "2026-11-01");
    expect(result.externalUserId).toBe("42");
    expect(result.wellness).toMatchObject([{
      identity: "2026-11-01", localDate: "2026-11-01", timezone: "Europe/Moscow", updatedAt: "2026-11-01T10:00:00.000Z",
      totalSleepMinutes: 450, sleepScore: 90, restingHeartRate: 51, averageSleepingHeartRate: 54.5, hrvRmssd: null,
      oxygenSaturation: 97.2, respirationRate: 14.3, bodyBatteryMinimum: 18, bodyBatteryMaximum: 91, bodyBatteryLatest: 60, steps: 1234
    }]);
  });

  it.each([5, 100, null, undefined])("keeps latest Body Battery independent of extrema and unknown timestamps: %s", async (latestValue) => {
    const request = fake((url) => url.pathname.endsWith("/dailysummaries") ? json({ data: [{
      userProfilePk: 42, calendarDate: "2026-11-01", bodyBattery: { latestValue }
    }] }) : undefined);
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-11-01", "2026-11-01");
    expect(result.wellness[0]).toMatchObject({ bodyBatteryLatest: latestValue ?? null, bodyBatteryMinimum: null,
      bodyBatteryMaximum: null, updatedAt: null, averageSleepingHeartRate: null, oxygenSaturation: null, respirationRate: null });
  });

  it.each([0, 4, 101, 50.5, "60"])('isolates invalid latest Body Battery without substituting extrema: %s', async (latestValue) => {
    const request = fake((url) => url.pathname.endsWith("/dailysummaries") ? json({ data: [{
      userProfilePk: 42, calendarDate: "2026-11-01", bodyBattery: { latestValue, minValue: 18, maxValue: 91 }, movement: { steps: { value: 30 } }
    }] }) : undefined);
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-11-01", "2026-11-01");
    expect(result).toMatchObject({ incomplete: true, wellness: [{ bodyBatteryLatest: null, steps: 30 }] });
    expect(result.wellness[0]?.authoritativeFactKeys).not.toContain("body_battery");
  });

  it.each([
    { userProfilePK: 41, calendarDate: "2026-11-01", restingHeartRate: 50 },
    { calendarDate: "2026-11-01", restingHeartRate: 50 },
    { userProfilePK: 9_007_199_254_740_992, calendarDate: "2026-11-01", restingHeartRate: 50 },
    { userProfilePK: 42, calendarDate: "2026-10-31", restingHeartRate: 50 }
  ])("rejects account ambiguity, unsafe IDs and wrong dates", async (heart) => {
    const request = fake((url) => {
      if (url.pathname.endsWith("/dailysummaries")) return json({ data: [{ userProfilePk: 42, calendarDate: "2026-11-01" }] });
      if (url.pathname.endsWith("/dailyHeartRate")) return json(heart);
      return undefined;
    });
    await expect(new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-11-01", "2026-11-01"))
      .rejects.toMatchObject({ failureCode: "provider_response_invalid" });
  });

  it("reads activity detail timezone and excludes Garmin load with unverified Intervals semantics", async () => {
    const request = fake((url) => {
      if (url.pathname.endsWith("/search/activities")) return json([{ activityId: 101, ownerId: 42 }]);
      if (url.pathname.endsWith("/activity/101")) return json({ activityId: 101, userProfileId: 42, activityName: "Synthetic run", timeZoneUnitDTO: { timeZone: "Europe/Moscow" }, summaryDTO: { startTimeGMT: "2026-11-01T06:00:00.000", startTimeLocal: "2026-11-01T09:00:00.000", duration: 123.45, distance: 10000, averageHR: 145, maxHR: 170, trainingStressScore: 90 } });
      return undefined;
    });
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-11-01", "2026-11-01");
    expect(result.activities).toMatchObject([{
      identity: "101", fileType: "fit", occurredAt: "2026-11-01T06:00:00.000Z", localDate: "2026-11-01", timezone: "Europe/Moscow",
      name: "Synthetic run", durationSeconds: 123, distanceMeters: 10000, trainingLoad: null, trainingLoadBasis: null,
      trainingLoadBasisVersion: null, trainingStressScore: 90, providerExerciseLoad: null, averageHeartRate: 145, maximumHeartRate: 170, deviceName: null, garminAttributed: false
    }]);
  });

  it("continues a full activity page and never returns a silently truncated page set", async () => {
    const request = fake((url) => {
      if (url.pathname.endsWith("/search/activities")) {
        return json(url.searchParams.get("start") === "0" ? Array.from({ length: 99 }, (_, index) => ({ activityId: index + 1, ownerId: 42 })) : []);
      }
      const id = url.pathname.match(/\/activity\/(\d+)$/)?.[1];
      if (id) return json({ activityId: Number(id), userProfileId: 42, activityName: "Synthetic run", timeZoneUnitDTO: { timeZone: "UTC" }, summaryDTO: { startTimeGMT: "2026-11-01T06:00:00.000", startTimeLocal: "2026-11-01T06:00:00.000", duration: 3600 } });
      return undefined;
    });
    const result = await new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-11-01", "2026-11-01");
    expect(result.activities).toHaveLength(99);
    expect(request.mock.calls.filter(([url]) => String(url).includes("search/activities")).map(([url]) => new URL(String(url)).searchParams.get("start"))).toEqual(["0", "99"]);

    const duplicatePages = fake((url) => {
      if (url.pathname.endsWith("/search/activities")) return json(Array.from({ length: 99 }, (_, index) => ({ activityId: index + 1, ownerId: 42 })));
      const id = url.pathname.match(/\/activity\/(\d+)$/)?.[1];
      if (id) return json({ activityId: Number(id), userProfileId: 42, activityName: "Synthetic run", timeZoneUnitDTO: { timeZone: "UTC" }, summaryDTO: { startTimeGMT: "2026-11-01T06:00:00.000", startTimeLocal: "2026-11-01T06:00:00.000", duration: 3600 } });
      return undefined;
    });
    await expect(new GarminPersonalProvider({ fetch: duplicatePages }).reconcile(key, "2026-11-01", "2026-11-01"))
      .rejects.toMatchObject({ failureCode: "provider_response_invalid" });
  });

  it("invalidates a revoked bearer so the next sync can obtain a new token", async () => {
    let denyProfile = false;
    const request = fake((url) => url.pathname.endsWith("/settings") && denyProfile ? new Response("private", { status: 401 }) : undefined);
    const provider = new GarminPersonalProvider({ fetch: request });
    await provider.reconcile(key, "2026-11-01", "2026-11-01", "same");
    denyProfile = true;
    await expect(provider.reconcile(key, "2026-11-01", "2026-11-01", "same")).rejects.toMatchObject({ failureCode: "authorization_required" });
    denyProfile = false;
    await provider.reconcile(key, "2026-11-01", "2026-11-01", "same");
    expect(request.mock.calls.filter(([url]) => String(url).endsWith("/token"))).toHaveLength(2);
  });

  it("does not repopulate a forgotten generation after an in-flight token request resolves", async () => {
    let resolve: (value: Response) => void = () => {};
    let started: () => void = () => {};
    const tokenStarted = new Promise<void>((done) => { started = done; });
    let first = true;
    const request = fake();
    const normal = request.getMockImplementation()!;
    request.mockImplementation((url, options) => {
      if (String(url).endsWith("/token") && first) {
        first = false;
        return new Promise<Response>((done) => { resolve = done; started(); });
      }
      return normal(url, options);
    });
    const provider = new GarminPersonalProvider({ fetch: request });
    const pending = provider.reconcile(key, "2026-11-01", "2026-11-01", "same");
    await tokenStarted;
    provider.forget(key);
    resolve(new Response(token()));
    await pending;
    await provider.reconcile(key, "2026-11-01", "2026-11-01", "same");
    expect(request.mock.calls.filter(([url]) => String(url).endsWith("/token"))).toHaveLength(2);
  });

  it("bounds a reconciliation pass rather than extending its worker lease indefinitely", async () => {
    vi.useFakeTimers();
    try {
      const request = fake((url) => {
        if (url.pathname.endsWith("/settings")) {
          vi.setSystemTime(Date.now() + 46_000);
          return json({ timeZone: "UTC" });
        }
        return undefined;
      });
      await expect(new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-11-01", "2026-11-01"))
        .rejects.toMatchObject({ failureCode: "provider_timeout" });
      expect(request).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });

  it("retires cached consent scopes permanently while leaving a replacement generation usable", async () => {
    const request = fake();
    const provider = new GarminPersonalProvider({ fetch: request });
    await provider.reconcile(key, "2026-11-01", "2026-11-01", "connection:old");
    provider.invalidateScope("connection:old");
    const count = request.mock.calls.length;
    await expect(provider.reconcile(key, "2026-11-01", "2026-11-01", "connection:old")).rejects.toMatchObject({ failureCode: "authorization_required" });
    await expect(provider.originalActivityFile(key, "101", "connection:old")).rejects.toMatchObject({ failureCode: "authorization_required" });
    expect(request).toHaveBeenCalledTimes(count);
    await expect(provider.reconcile(key, "2026-11-01", "2026-11-01", "connection:new")).resolves.toMatchObject({ externalUserId: null });
  });

  it("rejects an in-flight retired generation before reading data or repopulating its cache", async () => {
    let resolve: (value: Response) => void = () => {};
    let started: () => void = () => {};
    const tokenStarted = new Promise<void>((done) => { started = done; });
    const request = fake();
    const normal = request.getMockImplementation()!;
    request.mockImplementation((url, options) => String(url).endsWith("/token")
      ? new Promise<Response>((done) => { resolve = done; started(); })
      : normal(url, options));
    const provider = new GarminPersonalProvider({ fetch: request });
    const pending = provider.reconcile(key, "2026-11-01", "2026-11-01", "retired");
    const outcome = expect(pending).rejects.toMatchObject({ failureCode: "authorization_required" });
    await tokenStarted;
    provider.invalidateScope("retired");
    resolve(new Response(token()));
    await outcome;
    await expect(provider.reconcile(key, "2026-11-01", "2026-11-01", "retired")).rejects.toMatchObject({ failureCode: "authorization_required" });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("fails closed if its bounded scope-revocation registry is exhausted", async () => {
    const request = fake();
    const provider = new GarminPersonalProvider({ fetch: request });
    for (let index = 0; index <= 10_000; index++) provider.invalidateScope(`synthetic:${index}`);
    await expect(provider.reconcile(key, "2026-11-01", "2026-11-01", "new")).rejects.toMatchObject({ failureCode: "authorization_required" });
    expect(request).not.toHaveBeenCalled();
  });

  it.each([[401, "authorization_required"], [403, "authorization_required"], [429, "provider_rate_limited"], [500, "provider_unavailable"]])("sanitizes provider failure %s", async (status, failureCode) => {
    const request = fake(() => new Response(`private error contains ${key}`, { status: status as number }));
    const error: unknown = await new GarminPersonalProvider({ fetch: request }).verifyKey(key).catch((value: unknown) => value);
    expect(error).toMatchObject({ failureCode });
    expect(JSON.stringify(error)).not.toContain(key);
    expect(String(error)).not.toContain("private error");
  });

  it("rejects malformed token, oversized streamed JSON, and invalid range without unbounded work", async () => {
    await expect(new GarminPersonalProvider({ fetch: fake((url) => url.pathname.endsWith("/token") ? json({ access_token: "not-the-contract" }) : undefined) }).verifyKey(key))
      .rejects.toMatchObject({ failureCode: "provider_response_invalid" });
    const oversized = new GarminPersonalProvider({ fetch: fake((url) => url.pathname.endsWith("/settings") ? new Response(" ".repeat(2_000_001)) : undefined) });
    await expect(oversized.verifyKey(key)).rejects.toMatchObject({ failureCode: "provider_response_invalid" });
    const request = fake();
    await expect(new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-02-30", "2026-03-01")).rejects.toMatchObject({ failureCode: "provider_response_invalid" });
    await expect(new GarminPersonalProvider({ fetch: request }).reconcile(key, "2026-01-01", "2026-03-01")).rejects.toMatchObject({ failureCode: "provider_response_invalid" });
    expect(request).not.toHaveBeenCalled();
  });

  it("downloads original ZIP bytes with a binary Accept header and never follows redirects", async () => {
    const request = fake((url) => url.pathname.endsWith("/files/activity/101") ? new Response(Buffer.from(oneFit, "base64")) : undefined);
    const result = await new GarminPersonalProvider({ fetch: request }).originalActivityFile(key, "101", "connection:generation");
    expect(Buffer.from(result!).subarray(8, 12).toString()).toBe(".FIT");
    expect(request.mock.calls.at(-1)?.[1]).toMatchObject({ redirect: "error", headers: { accept: "application/zip, application/x-zip-compressed, application/octet-stream" } });
  });
});

describe("bounded original FIT ZIP parsing", () => {
  it("extracts an independently generated deflated FIT and distinguishes a valid ZIP without FIT", () => {
    expect(extractOriginalFit(Buffer.from(oneFit, "base64"))).toHaveLength(16);
    expect(extractOriginalFit(Buffer.from(noFit, "base64"))).toBeNull();
  });

  it("rejects multiple FIT entries, corrupt bytes, and inflated size declarations before extraction", () => {
    expect(() => extractOriginalFit(Buffer.from(twoFits, "base64"))).toThrow();
    const corrupt = Buffer.from(oneFit, "base64");
    corrupt[43] = corrupt[43]! ^ 1;
    expect(() => extractOriginalFit(corrupt)).toThrow();
    const bomb = Buffer.from(oneFit, "base64");
    const central = bomb.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    bomb.writeUInt32LE(2_000_001, central + 24);
    expect(() => extractOriginalFit(bomb)).toThrowError(expect.objectContaining({ issue: "limit_exceeded" }));
    expect(() => extractOriginalFit(new Uint8Array(2_000_001))).toThrowError(expect.objectContaining({ issue: "limit_exceeded" }));
  });
});
