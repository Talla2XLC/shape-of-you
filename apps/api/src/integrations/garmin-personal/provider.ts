import { createHash } from "node:crypto";

import type { ProviderActivityRecord, ProviderReadOptions, ProviderReconciliation, ProviderWellnessRecord } from "../provider.js";
import { ActivityDetailsReadError, IntegrationProviderError } from "../provider.js";
import type { ProviderConnectedDayRecord } from "@shape-of-you/contracts";
import { sleepDetails, naps, dailyMetrics, bodyBatteryPoint, connectedDay, nutritionIntake, bodyMeasurements, instant, localDateAt } from "./normalizers.js";
import { extractOriginalFit } from "./zip.js";

const origin = "https://personal.connectapi.garmin.com";
const tokenPath = "/personalapitoken-service/personal-api/personal-api-key/token";
const maxBytes = 2_000_000;
const dayMs = 86_400_000;
type RecordValue = Record<string, unknown>;
interface CachedToken { readonly promise: Promise<{ token: string; expiresAt: number }>; }

/** Injected HTTP boundary for deterministic contract checks; callers cannot choose the remote host. */
export interface GarminPersonalProviderOptions { readonly fetch?: typeof fetch; }

/** Read-only candidate evidence kept in memory; file bytes never enter the public cutover response. */
export interface GarminCutoverCandidate {
  readonly externalUserId: string | null;
  readonly activityPresent: boolean;
  readonly originalFit: Uint8Array | null;
}

/** Official personal-key transport. Credentials and raw responses never escape into errors or logs. */
export class GarminPersonalProvider {
  private readonly request: typeof fetch;
  private readonly tokens = new Map<string, CachedToken>();
  private readonly revokedScopes = new Set<string>();
  private revocationsExhausted = false;

  public constructor(options: GarminPersonalProviderOptions = {}) { this.request = options.fetch ?? fetch; }

  /** Checks authentication without requiring health records or retaining the key/token after the request. */
  public async verifyKey(apiKey: string): Promise<void> {
    const { token } = await this.authenticate(apiKey);
    asRecord(await this.json("/userprofile-service/userprofile/settings", token));
  }

  /** Samples a bounded recent window and one original file without storing a key, token, or health fact. */
  public async inspectCutoverCandidate(apiKey: string): Promise<GarminCutoverCandidate> {
    const { token } = await this.authenticate(apiKey);
    const deadline = Date.now() + 40_000;
    const profile = asRecord(await this.json("/userprofile-service/userprofile/settings", token, deadline));
    const timezone = profile.timeZone == null ? "UTC" : validTimezone(profile.timeZone);
    const end = dateInTimezone(new Date().toISOString(), timezone);
    const start = new Date(Date.parse(`${end}T12:00:00Z`) - 13 * dayMs).toISOString().slice(0, 10);
    const summary = asRecord(await this.json(`/usersummary-service/v2/dailysummaries?startDate=${start}&endDate=${end}`, token, deadline));
    if (!Array.isArray(summary.data) || summary.data.length > 14) invalid();
    const owners = new Set<string>();
    const days = new Set<string>();
    for (const value of summary.data) {
      const row = asRecord(value);
      const date = requiredString(row.calendarDate, 10);
      if (!dateRange(start, end).includes(date) || days.has(date)) invalid();
      days.add(date);
      owners.add(profileId(row.userProfilePk));
    }
    const activities = await this.json(`/activitylist-service/activities/search/activities?start=0&limit=2&startDate=${start}&endDate=${end}&excludeChildren=true&sortOrder=desc`, token, deadline);
    if (!Array.isArray(activities) || activities.length > 2) invalid();
    let activityId: string | null = null;
    for (const value of activities) {
      const row = asRecord(value);
      const id = profileId(row.activityId);
      owners.add(profileId(row.ownerId));
      activityId ??= id;
    }
    if (owners.size > 1) invalid();
    const body = activityId === null ? null : await this.read(`/download-service/files/activity/${activityId}`, {
      headers: { authorization: `Bearer ${token}`, accept: "application/zip, application/x-zip-compressed, application/octet-stream" }
    }, true, deadline);
    return { externalUserId: owners.values().next().value ?? null,
      activityPresent: activityId !== null, originalFit: body === null ? null : extractOriginalFit(body) };
  }

  /** Invalidates only this key's memory cache, including an in-flight refresh that must not be reused. */
  public forget(apiKey: string): void {
    const prefix = `${fingerprint(apiKey)}:`;
    for (const key of this.tokens.keys()) if (key.startsWith(prefix)) this.tokens.delete(key);
  }

  /** Permanently retires one connection/consent generation in this process, including pending refreshes. */
  public invalidateScope(scope: string): void {
    const hash = fingerprint(scope);
    if (!this.revokedScopes.has(hash)) {
      if (this.revokedScopes.size >= 10_000) this.revocationsExhausted = true;
      else this.revokedScopes.add(hash);
    }
    for (const key of this.tokens.keys()) if (key.endsWith(`:${hash}`)) this.tokens.delete(key);
  }

  /** Reads at most 31 inclusive days; complete pagination or failure prevents a silently partial import. */
  public async reconcile(apiKey: string, fromDate: string, toDate: string, scope = "unbound", options?: ProviderReadOptions): Promise<ProviderReconciliation & { readonly externalUserId: string | null }> {
    try { return await this.reconcileWindow(apiKey, fromDate, toDate, scope, options); }
    catch (error) {
      if (error instanceof IntegrationProviderError && error.failureCode === "authorization_required") this.tokens.delete(this.cacheKey(apiKey, scope));
      throw error;
    }
  }

  private async reconcileWindow(apiKey: string, fromDate: string, toDate: string, scope: string, options?: ProviderReadOptions): Promise<ProviderReconciliation & { readonly externalUserId: string | null }> {
    const dates = dateRange(fromDate, toDate);
    const activityFromDate = options?.activityFromDate ?? fromDate;
    const activityToDate = options?.activityToDate ?? toDate;
    const activityDates = dateRange(activityFromDate, activityToDate);
    const bodyMeasurementToDate = options?.bodyMeasurementToDate ?? toDate;
    const bodyMeasurementDates = dateRange(fromDate, bodyMeasurementToDate);
    const deadline = Date.now() + 45_000;
    await options?.beforeRequest?.();
    const token = await this.token(apiKey, scope);
    const get = async (path: string): Promise<unknown> => {
      this.assertScope(scope);
      if (Date.now() >= deadline) throw new IntegrationProviderError("provider_timeout");
      await options?.beforeRequest?.();
      const value = await this.json(path, token, deadline);
      this.assertScope(scope);
      return value;
    };
    let incomplete = false;
    const optionalGet = async (path: string): Promise<unknown | undefined> => {
      try { return await get(path); }
      catch (error) {
        if (!(error instanceof IntegrationProviderError) || !["provider_unavailable", "provider_timeout"].includes(error.failureCode)) throw error;
        incomplete = true;
        return undefined;
      }
    };
    const profile = asRecord(await get("/userprofile-service/userprofile/settings"));
    const timezone = profile.timeZone == null ? null : validTimezone(profile.timeZone);
    const document = asRecord(await get(`/usersummary-service/v2/dailysummaries?startDate=${fromDate}&endDate=${toDate}`));
    if (!Array.isArray(document.data) || document.data.length > dates.length) invalid();
    const daily = new Map<string, RecordValue>();
    const accountIds = new Set<string>();
    for (const item of document.data) {
      const record = asRecord(item);
      const date = requiredString(record.calendarDate, 10);
      if (!dates.includes(date) || daily.has(date)) invalid();
      accountIds.add(profileId(record.userProfilePk));
      daily.set(date, record);
    }
    const hrvResponse = await optionalGet(`/hrv-service/hrv/daily/${fromDate}/${toDate}`);
    const hrvByDate = new Map<string, RecordValue>();
    if (hrvResponse != null) {
      const row = asRecord(hrvResponse); accountIds.add(profileId(row.userProfilePk));
      if (!Array.isArray(row.hrvSummaries) || row.hrvSummaries.length > dates.length) invalid();
      for (const item of row.hrvSummaries) {
        const summary = asRecord(item), date = requiredString(summary.calendarDate, 10);
        if (!dates.includes(date) || hrvByDate.has(date)) invalid();
        hrvByDate.set(date, summary);
      }
    }
    const maxmetResponse = await optionalGet(`/metrics-service/metrics/maxmet/daily/${fromDate}/${toDate}`);
    const vo2ByDate = new Map<string, { vo2Max: number | null; vo2MaxCycling: number | null; vo2MaxRowing: number | null }>();
    if (maxmetResponse != null) {
      if (!Array.isArray(maxmetResponse) || maxmetResponse.length > dates.length * 3) invalid();
      for (const item of maxmetResponse) {
        const row = asRecord(item);
        for (const [kind, key] of [["generic", "vo2Max"], ["cycling", "vo2MaxCycling"], ["rowing", "vo2MaxRowing"]] as const) {
          if (row[kind] == null) continue;
          const metric = asRecord(row[kind]), date = requiredString(metric.calendarDate, 10);
          if (!dates.includes(date)) invalid();
          const values = vo2ByDate.get(date) ?? { vo2Max: null, vo2MaxCycling: null, vo2MaxRowing: null };
          if (values[key] !== null) invalid();
          values[key] = numberOrNull(metric.vo2MaxPreciseValue ?? metric.vo2MaxValue, 0, 150);
          vo2ByDate.set(date, values);
        }
      }
    }
    let weighIns: ReturnType<typeof bodyMeasurements> = [];
    try {
      try {
        const weightResponse = await get(`/weight-service/weight/all/${fromDate}/${bodyMeasurementToDate}`);
        weighIns = bodyMeasurements(weightResponse, bodyMeasurementDates, timezone, options?.bodyMeasurementPersonTimezone);
      } catch (error) {
        if (!(error instanceof IntegrationProviderError) || !["provider_unavailable", "provider_response_invalid"].includes(error.failureCode)) throw error;
        const weightResponse = await get(`/weight-service/weight/range/${fromDate}/${bodyMeasurementToDate}?includeAll=true`);
        weighIns = bodyMeasurements(weightResponse, bodyMeasurementDates, timezone, options?.bodyMeasurementPersonTimezone);
      }
    } catch (error) {
      if (!(error instanceof IntegrationProviderError) || !["provider_unavailable", "provider_timeout", "provider_response_invalid"].includes(error.failureCode)) throw error;
      incomplete = true;
    }
    const batteryReports = await optionalGet(`/wellness-service/wellness/bodyBattery/reports/daily?startDate=${fromDate}&endDate=${toDate}`);
    const batteriesByDate = new Map<string, unknown>();
    if (batteryReports != null) {
      if (!Array.isArray(batteryReports) || batteryReports.length > dates.length) invalid();
      for (const raw of batteryReports) {
        const report = asRecord(raw), date = requiredString(report.date, 10);
        if (!dates.includes(date) || batteriesByDate.has(date)) invalid();
        batteriesByDate.set(date, report);
      }
    }
    const connectedDays: ProviderConnectedDayRecord[] = [];
    const wellness: ProviderWellnessRecord[] = [];
    for (const date of dates) {
      // Four independent, consent-guarded reads at a time; range endpoints above avoid per-day chart calls.
      const [sleep, heartRate, nutritionResponse, fitnessAgeResponse] = await Promise.all([
        get(`/sleep-service/sleep/dailySleep?date=${date}`), get(`/wellness-service/wellness/dailyHeartRate?date=${date}`),
        optionalGet(`/nutrition-service/food/logs/${date}`), optionalGet(`/fitnessage-service/fitnessage/v2/${date}`)
      ]);
      const summary = daily.get(date);
      const batteryResponse = batteryReports === undefined ? undefined : batteriesByDate.has(date) ? [batteriesByDate.get(date)] : null;
      if (timezone === null && !summary && sleep == null && heartRate == null && !hrvByDate.has(date) && !vo2ByDate.has(date) &&
        (nutritionResponse == null) && (fitnessAgeResponse == null || Array.isArray(fitnessAgeResponse) && fitnessAgeResponse.length === 0) &&
        (batteryResponse == null || Array.isArray(batteryResponse) && batteryResponse.length === 0)) continue;
      const zone = timezone ?? invalid();
      const chronology = optionalRecord(summary?.wellnessChronology);
      const observedThrough = chronology.endTimestampGmt == null ? null : gmtTimestamp(chronology.endTimestampGmt);
      const day = summary
        ? connectedDay(summary, date, zone, summary.includesWellnessData === false ? null : {
          observedThrough, observedThroughLocal: pairedLocalCutoff(chronology.endTimestampLocal, observedThrough)
        })
        : { identity: date, localDate: date, timezone: zone };
      let fitnessAge: NonNullable<ProviderConnectedDayRecord["fitness"]>["fitnessAge"] | undefined;
      if (fitnessAgeResponse !== undefined) {
        fitnessAge = null;
        if (fitnessAgeResponse !== null) {
          // Live Personal API returns one DTO; the public Swagger also permits a DTO array.
          const candidates = Array.isArray(fitnessAgeResponse) ? fitnessAgeResponse : [fitnessAgeResponse];
          if (candidates.length > 100) invalid();
          const rows = candidates.map(asRecord).filter((r) => r.fitnessAge != null || r.achievableFitnessAge != null);
          rows.sort((a, b) => String(b.lastUpdated ?? "").localeCompare(String(a.lastUpdated ?? "")));
          const age = rows[0];
          if (age) {
            const computedAt = age.lastUpdated == null ? null : instant(age.lastUpdated);
            fitnessAge = { fitnessAgeYears: numberOrNull(age.fitnessAge, 0, 150), achievableFitnessAgeYears: numberOrNull(age.achievableFitnessAge, 0, 150), fitnessAgeAsOf: computedAt == null ? null : localDateAt(computedAt, zone), fitnessAgeComputedAt: computedAt };
          }
        }
      }
      connectedDays.push({ ...day,
        fitness: { ...day.fitness, ...(fitnessAge !== undefined ? { fitnessAge } : {}), ...(maxmetResponse !== undefined ? { vo2Max: vo2ByDate.get(date) ?? null } : {}) },
        nutrition: { ...day.nutrition, ...(nutritionResponse !== undefined ? { intake: nutritionIntake(nutritionResponse, date) } : {}) } });
      const sleepRecord = optionalRecord(sleep);
      const heartRecord = optionalRecord(heartRate);
      for (const item of [sleepRecord, heartRecord]) {
        if (Object.keys(item).length) {
          if (item.calendarDate !== date) invalid();
          accountIds.add(profileId(item.userProfilePK));
        }
      }
      if (!summary && !Object.keys(sleepRecord).length && !Object.keys(heartRecord).length && !hrvByDate.has(date) && !(Array.isArray(batteryResponse) && batteryResponse.length)) continue;
      const battery = optionalRecord(summary?.bodyBattery);
      const movement = optionalRecord(summary?.movement);
      const bodyBatteryMinimum = numberOrNull(battery.minValue, 5, 100);
      const bodyBatteryMaximum = numberOrNull(battery.maxValue, 5, 100);
      const bodyBatteryLatest = numberOrNull(battery.latestValue, 5, 100);
      if (bodyBatteryLatest !== null && !Number.isInteger(bodyBatteryLatest)) invalid();
      if (bodyBatteryMinimum !== null && bodyBatteryMaximum !== null && bodyBatteryMinimum > bodyBatteryMaximum) invalid();
      if (Array.isArray(sleepRecord.dailyNapDTOS)) for (const value of sleepRecord.dailyNapDTOS) {
        const nap = asRecord(value); if (nap.userProfilePK != null) accountIds.add(profileId(nap.userProfilePK));
      }
      const sleepDetail = sleepDetails(sleepRecord);
      const sleepSeconds = numberOrNull(sleepRecord.sleepTimeSeconds, 0, 86_400);
      const steps = numberOrNull(optionalRecord(movement.steps).value, 0, 1_000_000);
      if (steps !== null && !Number.isInteger(steps)) invalid();
      wellness.push({
        identity: date, localDate: date, timezone: timezone ?? invalid(),
        updatedAt: observedThrough,
        totalSleepMinutes: sleepSeconds === null ? null : Math.round(sleepSeconds / 60),
        sleepScore: numberOrNull(optionalRecord(optionalRecord(sleepRecord.sleepScores).overall).value, 0, 100), restingHeartRate: numberOrNull(heartRecord.restingHeartRate, 1, 300),
        averageSleepingHeartRate: numberOrNull(sleepRecord.avgHeartRate, 1, 300), hrvRmssd: numberOrNull(hrvByDate.get(date)?.lastNightAvg, 1, 1000),
        oxygenSaturation: numberOrNull(sleepRecord.averageSpO2Value, 1, 100),
        respirationRate: numberOrNull(sleepRecord.averageRespirationValue, 1, 100),
        bodyBatteryMinimum, bodyBatteryMaximum, bodyBatteryLatest, steps, sleepDetail,
        extraMetrics: [...dailyMetrics(summary ?? {}), ...(sleepRecord.lowestSpO2Value == null ? [] : [{ type: "metric" as const, metric: "minimum_oxygen_saturation" as const, unit: "percent" as const, value: numberOrNull(sleepRecord.lowestSpO2Value, 0, 100)! }])],
        naps: naps(sleepRecord, date, zone),
        ...(batteryResponse !== undefined ? { bodyBatteryInstant: bodyBatteryPoint(batteryResponse, date, zone) } : {}),
        authoritativeFactKeys: ["sleep", "sleep_score", "resting_heart_rate", "night_heart_rate", "oxygen_saturation", "minimum_oxygen_saturation", "respiration_rate", "body_battery", "body_battery_min", "body_battery_max", "steps",
          ...dailyMetricKeys, ...(hrvResponse !== undefined ? ["hrv_rmssd"] : []), ...(batteryResponse !== undefined ? ["body_battery_instant"] : [])]
      });
    }
    const activities: ProviderActivityRecord[] = [];
    const seen = new Set<string>();
    const pageSize = 99;
    let complete = false;
    for (let page = 0; page < 21; page++) {
      const pageData = await get(`/activitylist-service/activities/search/activities?start=${page * pageSize}&limit=${pageSize}&startDate=${activityFromDate}&endDate=${activityToDate}&excludeChildren=true&sortOrder=asc`);
      if (!Array.isArray(pageData) || pageData.length > pageSize) invalid();
      if (activities.length + pageData.length > 2_000) invalid();
      for (const value of pageData) {
        const summary = asRecord(value);
        const id = profileId(summary.activityId);
        if (seen.has(id)) invalid();
        seen.add(id);
        const owner = profileId(summary.ownerId);
        accountIds.add(owner);
        const detail = asRecord(await get(`/activity-service/activity/${id}`));
        if (profileId(detail.activityId) !== id || profileId(detail.userProfileId) !== owner) invalid();
        const data = asRecord(detail.summaryDTO);
        const activityTimezone = validTimezone(asRecord(detail.timeZoneUnitDTO).timeZone);
        const occurredAt = gmtTimestamp(data.startTimeGMT);
        const localDate = requiredString(data.startTimeLocal, 64).slice(0, 10);
        if (!activityDates.includes(localDate) || dateInTimezone(occurredAt, activityTimezone) !== localDate) invalid();
        const durationSeconds = numberOrNull(data.duration, 0, 604_800);
        if (durationSeconds === null) invalid();
        activities.push({
          identity: id, fileType: "fit", occurredAt, localDate, timezone: activityTimezone,
          name: requiredString(detail.activityName, 256), durationSeconds: Math.round(durationSeconds),
          distanceMeters: numberOrNull(data.distance, 0, 10_000_000),
          trainingLoad: null, trainingLoadBasis: null, trainingLoadBasisVersion: null,
          averageHeartRate: numberOrNull(data.averageHR, 0, 300), maximumHeartRate: numberOrNull(data.maxHR, 0, 300),
          deviceName: null, garminAttributed: isGarminManufacturer(optionalRecord(detail.metadataDTO).manufacturer ?? summary.manufacturer),
          trainingStressScore: numberOrNull(data.trainingStressScore, 0, 10_000),
          providerExerciseLoad: numberOrNull(data.activityTrainingLoad, 0, 100_000),
          providerExerciseLoadBasis: data.activityTrainingLoad == null ? null : "garmin_activity_training_load_v1",
          aerobicTrainingEffect: numberOrNull(data.trainingEffect, 0, 5), anaerobicTrainingEffect: numberOrNull(data.anaerobicTrainingEffect, 0, 5),
          caloriesKcal: numberOrNull(data.calories, 0, 100_000), averagePowerWatts: numberOrNull(data.averagePower, 0, 10_000),
          normalizedPowerWatts: numberOrNull(data.normalizedPower, 0, 10_000), maximumPowerWatts: numberOrNull(data.maxPower, 0, 10_000),
          intensityFactor: data.intensityFactor == null ? null : numberOrNull(data.intensityFactor, 0, 1000)! / 100,
          bodyBatteryDelta: numberOrNull(data.differenceBodyBattery, -100, 100)
        });
      }
      if (pageData.length < pageSize) { complete = true; break; }
    }
    if (!complete || accountIds.size > 1) invalid();
    this.assertScope(scope);
    return { wellness, activities, connectedDays, bodyMeasurements: weighIns, incomplete, externalUserId: accountIds.values().next().value ?? null };
  }

  /** Downloads and validates the original ZIP; returns null only for an absent file or a valid ZIP without FIT. */
  public async originalActivityFile(apiKey: string, activityId: string, scope = "unbound", options?: ProviderReadOptions): Promise<Uint8Array | null> {
    if (!/^[1-9]\d{0,19}$/.test(activityId)) invalid();
    await options?.beforeRequest?.();
    const token = await this.token(apiKey, scope);
    try {
      await options?.beforeRequest?.();
      const body = await this.read(`/download-service/files/activity/${activityId}`, {
        headers: { authorization: `Bearer ${token}`, accept: "application/zip, application/x-zip-compressed, application/octet-stream" }
      }, true);
      this.assertScope(scope);
      return body === null ? null : extractOriginalFit(body);
    } catch (error) {
      if (error instanceof IntegrationProviderError && error.failureCode === "authorization_required") this.tokens.delete(this.cacheKey(apiKey, scope));
      throw error;
    }
  }

  private async token(apiKey: string, scope: string): Promise<string> {
    this.assertScope(scope);
    const key = this.cacheKey(apiKey, scope);
    let entry = this.tokens.get(key);
    if (entry) {
      const cached = await entry.promise;
      this.assertScope(scope);
      if (cached.expiresAt > Date.now() + 60_000) return cached.token;
      if (this.tokens.get(key) === entry) this.tokens.delete(key);
      entry = this.tokens.get(key);
    }
    if (!entry) {
      if (this.tokens.size >= 100) this.tokens.delete(this.tokens.keys().next().value!);
      entry = { promise: this.authenticate(apiKey) };
      this.tokens.set(key, entry);
    }
    try {
      const value = await entry.promise;
      this.assertScope(scope);
      return value.token;
    }
    catch (error) { if (this.tokens.get(key) === entry) this.tokens.delete(key); throw error; }
  }

  private cacheKey(apiKey: string, scope: string): string { return `${fingerprint(apiKey)}:${fingerprint(scope)}`; }

  private assertScope(scope: string): void {
    if (this.revocationsExhausted || this.revokedScopes.has(fingerprint(scope))) throw new IntegrationProviderError("authorization_required");
  }

  private async authenticate(apiKey: string): Promise<{ token: string; expiresAt: number }> {
    if (!apiKey || apiKey.length > 4096 || /[\s\u0000-\u001f\u007f]/.test(apiKey)) throw new IntegrationProviderError("authorization_required");
    const body = await this.read(tokenPath, { method: "POST", headers: { authorization: `ApiKey ${apiKey}`, accept: "*/*" } });
    if (!body || body.length > 16_384) invalid();
    const token = body.toString("utf8").trim();
    try {
      if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) invalid();
      const claims = asRecord(JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString("utf8")));
      if (typeof claims.exp !== "number" || !Number.isSafeInteger(claims.exp) || claims.exp * 1000 <= Date.now()) invalid();
      return { token, expiresAt: Math.min(claims.exp * 1000, Date.now() + dayMs) };
    } catch { invalid(); }
  }

  private async json(path: string, token: string, deadline?: number): Promise<unknown> {
    const bytes = await this.read(path, { headers: { authorization: `Bearer ${token}`, accept: "application/json" } }, false, deadline);
    if (bytes === null) return null;
    try { return JSON.parse(bytes.toString("utf8")) as unknown; } catch { invalid(); }
  }

  private async read(path: string, init: RequestInit, file = false, deadline = Date.now() + 10_000): Promise<Buffer | null> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), Math.max(1, Math.min(10_000, deadline - Date.now())));
    try {
      const response = await this.request(`${origin}${path}`, { ...init, redirect: "error", signal: controller.signal });
      if (response.status === 204 || (file && response.status === 404)) { await response.body?.cancel(); return null; }
      if (!response.ok) {
        await response.body?.cancel();
        throw new IntegrationProviderError(response.status === 401 || response.status === 403 ? "authorization_required" : response.status === 429 ? "provider_rate_limited" : "provider_unavailable");
      }
      if (Number(response.headers.get("content-length")) > maxBytes) {
        await response.body?.cancel();
        throw file ? new ActivityDetailsReadError("limit_exceeded") : new IntegrationProviderError("provider_response_invalid");
      }
      if (!response.body) invalid();
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.byteLength;
        if (size > maxBytes) throw file ? new ActivityDetailsReadError("limit_exceeded") : new IntegrationProviderError("provider_response_invalid");
        chunks.push(chunk);
      }
      if (!size) invalid();
      return Buffer.concat(chunks);
    } catch (error) {
      if (error instanceof IntegrationProviderError) throw error;
      throw new IntegrationProviderError(controller.signal.aborted ? "provider_timeout" : "provider_unavailable");
    } finally { clearTimeout(timeout); }
  }
}

function fingerprint(value: string): string { return createHash("sha256").update(value).digest("hex"); }
function asRecord(value: unknown): RecordValue { if (!value || typeof value !== "object" || Array.isArray(value)) invalid(); return value as RecordValue; }
function optionalRecord(value: unknown): RecordValue { return value == null ? {} : asRecord(value); }
function profileId(value: unknown): string {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return String(value);
  if (typeof value === "string" && /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= 9_223_372_036_854_775_807n) return value;
  invalid();
}
function requiredString(value: unknown, max: number): string { if (typeof value !== "string" || !value || value.length > max) invalid(); return value; }
function numberOrNull(value: unknown, min: number, max: number): number | null {
  if (value == null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) invalid();
  return value;
}
function validTimezone(value: unknown): string {
  const zone = requiredString(value, 64);
  if (zone.toLowerCase() === "gmt") return "UTC";
  try { new Intl.DateTimeFormat("en", { timeZone: zone }).format(); } catch { invalid(); }
  return zone;
}
function gmtTimestamp(value: unknown): string {
  const input = requiredString(value, 64);
  if (!/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z)?$/.test(input)) invalid();
  const date = new Date(input.replace(" ", "T").replace(/Z$/, "") + "Z");
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== input.slice(0, 10)) invalid();
  return date.toISOString();
}

function pairedLocalCutoff(value: unknown, gmt: string | null): string | null {
  if (typeof value !== "string" || gmt === null) return null;
  const match = /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d:\d\d(?:\.\d{1,9})?)(Z|[+-]\d\d:\d\d)?$/.exec(value);
  if (!match) return null;
  const wall = Date.parse(`${match[1]}T${match[2]}Z`);
  const instant = Date.parse(gmt);
  if (!Number.isFinite(wall) || Math.abs(wall - instant) > 14 * 3_600_000 || (wall - instant) % 60_000 !== 0)
    return null;
  if (match[3] && Date.parse(`${match[1]}T${match[2]}${match[3]}`) !== instant)
    return null;
  const normalized = new Date(wall).toISOString();
  return normalized.slice(0, 10) === match[1] ? normalized.slice(0, -1) : null;
}
function dateInTimezone(value: string, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(value));
  const part = (type: string) => parts.find((item) => item.type === type)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
function dateRange(from: string, to: string): string[] {
  const start = Date.parse(`${from}T00:00:00Z`), end = Date.parse(`${to}T00:00:00Z`);
  if (!/^\d{4}-\d\d-\d\d$/.test(from) || !/^\d{4}-\d\d-\d\d$/.test(to) || !Number.isFinite(start) || !Number.isFinite(end) || end < start || (end - start) / dayMs >= 31 || new Date(start).toISOString().slice(0, 10) !== from || new Date(end).toISOString().slice(0, 10) !== to) invalid();
  return Array.from({ length: (end - start) / dayMs + 1 }, (_, index) => new Date(start + index * dayMs).toISOString().slice(0, 10));
}
function invalid(): never { throw new IntegrationProviderError("provider_response_invalid"); }

const dailyMetricKeys = ["stress_average", "stress_maximum", "stress_rest_minutes", "stress_low_minutes", "stress_medium_minutes", "stress_high_minutes", "stress_activity_minutes", "stress_uncategorized_minutes", "body_battery_charged", "body_battery_drained", "daily_respiration_rate", "daily_respiration_rate_minimum", "daily_respiration_rate_maximum", "daily_oxygen_saturation", "daily_minimum_oxygen_saturation"] as const;
function isGarminManufacturer(value: unknown): boolean { return typeof value === "string" && value.trim().toLowerCase() === "garmin"; }
