import type {
  FoodCompositionInput,
  MealItemInput,
  NutrientCoverage,
  PartialNutrientValues,
  UpsertFoodOverlay
} from "@shape-of-you/contracts";

import { DomainValidationError } from "./errors.js";

function round(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

/** Numeric nutrients tracked independently of source metadata. */
export const nutrientKeys = ["caloriesKcal", "proteinG", "fatG", "carbsG", "fiberG", "alcoholG"] as const;

/** Converts known total carbohydrates, then estimates missing energy only from compatible evidence. */
export function resolveNutrientEnergy(input: PartialNutrientValues): PartialNutrientValues {
  let { carbsG, carbsBasis } = input;
  if (carbsBasis === "total_including_fiber" && carbsG !== null && input.fiberG != null) {
    if (carbsG < input.fiberG) throw new DomainValidationError("Total carbohydrate cannot be less than fiber");
    carbsG = round(carbsG - input.fiberG);
    carbsBasis = "available";
  }
  const normalized = { ...input, carbsG, carbsBasis: carbsBasis ?? null };
  if (input.caloriesKcal !== null && input.caloriesSource !== "calculated") return normalized;

  const { proteinG, fatG, fiberG, alcoholG } = input;
  if (carbsBasis !== "available" || carbsG === null || proteinG === null ||
    fatG === null || fiberG == null || alcoholG == null) {
    return { ...normalized, caloriesKcal: null, caloriesSource: null };
  }
  const caloriesKcal = round(4 * proteinG + 9 * fatG + 4 * carbsG + 2 * fiberG + 7 * alcoholG);
  if (caloriesKcal > 100000) throw new DomainValidationError("Calculated calories exceed the supported range");
  return { ...normalized, caloriesKcal, caloriesSource: "calculated" };
}

/** Sums immutable snapshots, with a null total whenever a recorded item is missing that nutrient. */
export function sumMealNutrition(items: readonly Pick<MealItemInput, "nutrients">[]): PartialNutrientValues {
  const sum = (key: typeof nutrientKeys[number]): number | null =>
    items.some((item) => item.nutrients[key] == null)
      ? null
      : round(items.reduce((total, item) => total + (item.nutrients[key] ?? 0), 0));
  const carbsG = sum("carbsG");
  const bases = items.map(({ nutrients }) => nutrients.carbsBasis);
  const carbsBasis = carbsG === null || bases.length === 0 ? null
    : bases.every(basis => basis === "available" || basis === "available_with_polyols")
      ? bases.includes("available_with_polyols") ? "available_with_polyols" : "available"
      : bases.every(basis => basis === "total_including_fiber") ? "total_including_fiber" : null;
  return {
    caloriesKcal: sum("caloriesKcal"),
    proteinG: sum("proteinG"),
    fatG: sum("fatG"),
    carbsG,
    carbsBasis,
    fiberG: sum("fiberG"),
    alcoholG: sum("alcoholG")
  };
}

/** Classifies each nutrient from counts of known values among saved items. */
export function nutrientCoverage(itemCount: number, known: Record<typeof nutrientKeys[number], number>): NutrientCoverage {
  const state = (key: typeof nutrientKeys[number]) =>
    known[key] === 0 ? "unknown" : known[key] === itemCount ? "complete" : "partial";
  return {
    caloriesKcal: state("caloriesKcal"),
    proteinG: state("proteinG"),
    fatG: state("fatG"),
    carbsG: state("carbsG"),
    fiberG: state("fiberG"),
    alcoholG: state("alcoholG")
  };
}

/** Calculates ethanol energy for the known quantities, including on a partially covered day. */
export function ethanolCalories(knownAlcoholG: number | null): number | null {
  return knownAlcoholG === null ? null : round(knownAlcoholG * 7);
}

/**
 * Validates that one ingredient revision appears at most once per FoodVersion.
 *
 * @param composition - Proposed immutable Food composition.
 * @throws DomainValidationError when a revision is duplicated.
 */
export function validateFoodComposition(
  composition: readonly FoodCompositionInput[]
): void {
  const ids = new Set<string>();
  for (const item of composition) {
    if (ids.has(item.ingredientVersionId)) {
      throw new DomainValidationError(
        "Food composition cannot repeat an IngredientVersion"
      );
    }
    ids.add(item.ingredientVersionId);
  }
}

/**
 * Validates the nullable preferred-serving pair used by a Person overlay.
 *
 * @param overlay - Validated transport input.
 * @throws DomainValidationError when quantity and unit are not both present.
 */
export function validateFoodOverlay(
  overlay: UpsertFoodOverlay
): void {
  if (
    (overlay.preferredQuantity === null) !==
    (overlay.preferredUnit === null)
  ) {
    throw new DomainValidationError(
      "preferredQuantity and preferredUnit must be supplied together"
    );
  }
}

/**
 * Tests whether a Person may use a shared or private catalog entity.
 *
 * @param visibility - Catalog visibility.
 * @param ownerPersonId - Owner for a private entity, otherwise null.
 * @param personId - Active Person.
 * @returns True for shared entities or private entities owned by the Person.
 */
export function canAccessCatalogEntity(
  visibility: "shared" | "private",
  ownerPersonId: string | null,
  personId: string
): boolean {
  return visibility === "shared" || ownerPersonId === personId;
}
