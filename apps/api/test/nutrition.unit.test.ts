import { Ajv } from "ajv";
import addFormats from "ajv-formats";
import { describe, expect, it } from "vitest";

import {
  MealItemInputSchema,
  type FoodCompositionInput,
  type MealItemInput,
  type UpsertFoodOverlay
} from "@shape-of-you/contracts";

import {
  canAccessCatalogEntity,
  sumMealNutrition,
  resolveNutrientEnergy,
  nutrientCoverage,
  ethanolCalories,
  validateFoodComposition,
  validateFoodOverlay
} from "../src/domain/nutrition.js";

const item = (
  caloriesKcal: number | null,
  proteinG: number | null,
  fatG: number | null,
  carbsG: number | null
): MealItemInput => ({
  foodVersionId: null,
  label: "Snapshot",
  amountKind: "quantified",
  quantity: 1,
  unit: "serving",
  amountDescription: null,
  estimateMethod: null,
  amountConfidence: null,
  nutrients: { caloriesKcal, proteinG, fatG, carbsG }
});

const ajv = new Ajv({ allErrors: true, multipleOfPrecision: 6, strict: false });
const installFormats = addFormats as unknown as (instance: Ajv) => Ajv;
installFormats(ajv);
const validateMealItem = ajv.compile(MealItemInputSchema);

const amountItem = (overrides: Record<string, unknown>) => ({
  foodVersionId: null,
  label: "Чечевичный суп",
  amountKind: "unknown",
  quantity: null,
  unit: null,
  amountDescription: null,
  estimateMethod: null,
  amountConfidence: null,
  nutrients: {
    caloriesKcal: null,
    proteinG: null,
    fatG: null,
    carbsG: null
  },
  ...overrides
});

describe("Nutrition domain", () => {
  it("validates every Meal amount evidence shape", () => {
    const valid = [
      amountItem({}),
      amountItem({
        amountKind: "described",
        amountDescription: "большая тарелка"
      }),
      amountItem({
        amountKind: "quantified",
        quantity: 250,
        unit: "g"
      }),
      amountItem({
        amountKind: "estimated",
        quantity: 250,
        unit: "g",
        amountDescription: "примерно полтарелки",
        estimateMethod: "text",
        amountConfidence: 0.6
      }),
      amountItem({
        amountKind: "estimated",
        quantity: 220,
        unit: "g",
        estimateMethod: "photo",
        amountConfidence: 0.65
      })
    ];
    const invalid = [
      amountItem({ quantity: 1, unit: "serving" }),
      amountItem({ amountKind: "described" }),
      amountItem({
        amountKind: "described",
        amountDescription: "большая тарелка",
        quantity: 250,
        unit: "g"
      }),
      amountItem({ amountKind: "quantified", quantity: 250 }),
      amountItem({
        amountKind: "quantified",
        quantity: 250,
        unit: "g",
        estimateMethod: "text"
      }),
      amountItem({
        amountKind: "estimated",
        quantity: 250,
        unit: "g",
        amountConfidence: 0.6
      }),
      amountItem({
        amountKind: "estimated",
        quantity: 250,
        unit: "g",
        estimateMethod: "photo"
      })
    ];

    for (const candidate of valid) {
      expect(
        validateMealItem(candidate),
        JSON.stringify(validateMealItem.errors)
      ).toBe(true);
    }
    for (const candidate of invalid) {
      expect(validateMealItem(candidate)).toBe(false);
    }
  });

  it("sums immutable Meal snapshots with contract precision", () => {
    expect(
      sumMealNutrition([
        item(100.111, 10.111, 4.111, 20.111),
        item(50.222, 5.222, 2.222, 10.222)
      ])
    ).toEqual({
      caloriesKcal: 150.333,
      proteinG: 15.333,
      fatG: 6.333,
      carbsG: 30.333,
      carbsBasis: null,
      fiberG: null,
      alcoholG: null
    });
  });

  it("preserves unknown nutrient totals instead of inventing zero", () => {
    expect(sumMealNutrition([
      item(100, 10, 4, 20),
      item(null, null, 2, 5)
    ])).toEqual({
      caloriesKcal: null,
      proteinG: null,
      fatG: 6,
      carbsG: 25,
      carbsBasis: null,
      fiberG: null,
      alcoholG: null
    });
  });

  it("does not present a mixed-basis sum as available carbohydrate", () => {
    const legacy = item(100, 10, 4, 20);
    const normalized = { nutrients: { ...legacy.nutrients, carbsBasis: "available" as const } };
    expect(sumMealNutrition([normalized, legacy])).toMatchObject({ carbsG: 40, carbsBasis: null });
    expect(sumMealNutrition([normalized])).toMatchObject({ carbsG: 20, carbsBasis: "available" });
  });

  it("normalizes fiber-inclusive carbohydrates and estimates only from compatible known nutrients", () => {
    const input = { caloriesKcal: null, proteinG: 10, fatG: 5, carbsG: 20,
      fiberG: 5, alcoholG: 3, carbsBasis: "total_including_fiber" } as const;
    expect(resolveNutrientEnergy(input)).toMatchObject({
      carbsG: 15, carbsBasis: "available", caloriesKcal: 176, caloriesSource: "calculated"
    });
    expect(resolveNutrientEnergy({ ...input, caloriesKcal: 0, caloriesSource: "declared" })).toMatchObject({
      carbsG: 15, caloriesKcal: 0, caloriesSource: "declared"
    });
    expect(resolveNutrientEnergy({ ...input, alcoholG: null }).caloriesKcal).toBeNull();
    expect(resolveNutrientEnergy({ ...input, carbsBasis: null }).caloriesKcal).toBeNull();
    expect(resolveNutrientEnergy({ ...input, carbsBasis: "available_with_polyols" }).caloriesKcal).toBeNull();
    expect(resolveNutrientEnergy({ ...input, alcoholG: 0 }).caloriesKcal).toBe(155);
    expect(() => resolveNutrientEnergy({ ...input, fiberG: 21 })).toThrow("Total carbohydrate");
  });

  it("exposes independent coverage and calories from known ethanol", () => {
    expect(nutrientCoverage(2, {
      caloriesKcal: 2, proteinG: 2, fatG: 0, carbsG: 2, fiberG: 1, alcoholG: 0
    })).toMatchObject({ caloriesKcal: "complete", fatG: "unknown", fiberG: "partial", alcoholG: "unknown" });
    expect(ethanolCalories(9)).toBe(63);
    expect(ethanolCalories(null)).toBeNull();
  });

  it("rejects duplicate IngredientVersion references", () => {
    const composition: FoodCompositionInput[] = [
      {
        ingredientVersionId:
          "00000000-0000-4000-8000-000000000001",
        quantity: 100,
        unit: "g",
        preparation: null,
        required: true,
        note: null,
        confidence: null
      },
      {
        ingredientVersionId:
          "00000000-0000-4000-8000-000000000001",
        quantity: 50,
        unit: "g",
        preparation: null,
        required: true,
        note: null,
        confidence: null
      }
    ];

    expect(() => validateFoodComposition(composition)).toThrow(
      "cannot repeat"
    );
  });

  it("requires a complete preferred serving pair", () => {
    const overlay: UpsertFoodOverlay = {
      alias: null,
      favorite: false,
      hidden: false,
      preferredQuantity: 100,
      preferredUnit: null
    };

    expect(() => validateFoodOverlay(overlay)).toThrow(
      "must be supplied together"
    );
  });

  it("allows shared entries and isolates private entries by Person", () => {
    expect(canAccessCatalogEntity("shared", null, "person-a")).toBe(true);
    expect(
      canAccessCatalogEntity("private", "person-a", "person-a")
    ).toBe(true);
    expect(
      canAccessCatalogEntity("private", "person-a", "person-b")
    ).toBe(false);
  });
});
