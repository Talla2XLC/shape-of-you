import { describe, expect, it, vi } from "vitest";

import { coverageDirectionLabel, coverageExplanation, coverageSummary, createLatestRequestGate, dayRoute, evidenceDate, formatCoverageFreshness, formatCoverageGap, insightEvidenceLinks, insightSources, isIanaTimezone, isLocalDate, trailingRange, type PersonalInsight, type ProgressDataDirection } from "../app/lib/progress";

describe("progress route contracts", () => {
  it("uses only the record date for drill-down and rejects unexpected links", async () => {
    const request = vi.fn().mockResolvedValue(new Response(JSON.stringify({ localDate: "2026-12-28" })));
    vi.stubGlobal("fetch", request);
    try {
      expect(await evidenceDate("/api/v1/weight-measurements/w1")).toBe("2026-12-28");
      await expect(evidenceDate("/unrelated")).rejects.toThrow();
      expect(request).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("builds trailing inclusive presets", () => {
    expect(trailingRange("2026-08-18", 7)).toEqual({ from: "2026-08-12", to: "2026-08-18" });
    expect(trailingRange("2026-03-01", 30)).toEqual({ from: "2026-01-31", to: "2026-03-01" });
    expect(trailingRange("2026-08-18", 365)).toEqual({ from: "2025-08-19", to: "2026-08-18" });
  });

  it("accepts only real dates and IANA timezones", () => {
    expect(isLocalDate("2026-02-28")).toBe(true);
    expect(isLocalDate("2026-02-30")).toBe(false);
    expect(isLocalDate("9999-99-99")).toBe(false);
    expect(isIanaTimezone("Europe/Moscow")).toBe(true);
    expect(isIanaTimezone("Mars/Olympus_Mons")).toBe(false);
  });

  it("encodes the dated drill-down query", () => {
    expect(dayRoute("2026-08-18", "Europe/Moscow")).toBe("/days/2026-08-18?timezone=Europe%2FMoscow");
  });

  it("allows only the newest request token to update state", () => {
    const gate = createLatestRequestGate();
    const first = gate.begin();
    const second = gate.begin();
    expect(gate.isCurrent(first)).toBe(false);
    expect(gate.isCurrent(second)).toBe(true);
  });

  it("explains provider-neutral readiness without health claims", () => {
    const direction: ProgressDataDirection = {
      key: "nutrition", firstDataDate: "2026-06-01", lastDataDate: "2026-08-17", freshnessDays: 1,
      coverage28: { windowDays: 28, from: "2026-07-21", to: "2026-08-17", recordedDays: 23, usableDays: 21 },
      coverage90: { windowDays: 90, from: "2026-05-20", to: "2026-08-17", recordedDays: 60, usableDays: 58 },
      gaps: { significantGapCount: 1, longestGapDays: 4 }, status: "good", reasons: ["partial_records"]
    };
    expect(coverageDirectionLabel("resting_heart_rate")).toBe("Resting heart rate");
    expect(formatCoverageFreshness(1)).toBe("Last recorded yesterday");
    expect(coverageExplanation(direction)).toContain("full-day intake is not proven");
    expect(coverageExplanation(direction)).not.toMatch(/health score|medical assessment/iu);
    expect(coverageSummary(direction)).toBe("Useful pattern context is available.");
    expect(formatCoverageGap(1)).toBe("1 day without usable data");
    expect(formatCoverageGap(2)).toBe("2 days without usable data");
  });

  it("labels only the evidence owners returned by the API", () => {
    const insight: PersonalInsight = {
      kind: "training_rhythm", from: "2026-08-01", to: "2026-09-25",
      statement: "Recorded training days differ across periods.", uncertainty: "high",
      sampleDays: 5, comparisonDays: 2, limitation: "Only recorded training is counted.",
      evidence: { weightMeasurementIds: [], workoutSessionIds: ["s1"], externalActivityIds: ["a1"], recoveryObservationIds: [] }
    };
    expect(insightSources(insight)).toBe("workout sessions, connected activities");
    expect(insightEvidenceLinks(insight)).toEqual([{ label: "Workout session 1", href: "/api/v1/training/sessions/s1" }]);
  });
});
