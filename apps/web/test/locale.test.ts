import { describe, expect, it } from "vitest";
import { uiText } from "../app/lib/ui-text";
import { mealCount, trainingRhythm } from "../app/lib/locale";

describe("account interface translations", () => {
  it("has two non-empty translations for every key", () => {
    for (const [key, pair] of Object.entries(uiText)) {
      expect(pair.en.trim(), key).not.toBe("");
      expect(pair.ru.trim(), key).not.toBe("");
    }
  });

  it("uses counts for training comparisons and localizes meal plurals", () => {
    expect(trainingRhythm(15, 8)).toBe("Дней с тренировками за последние 28 завершённых дней — 15, за предыдущие 28 — 8.");
    expect(mealCount(11, "ru")).toBe("11 приёмов пищи");
    expect(mealCount(21, "ru")).toBe("21 приём пищи");
    expect(mealCount(2, "en")).toBe("2 meals");
  });
});
