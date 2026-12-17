import type { FromSchema } from "json-schema-to-ts";

import {
  SourceReferenceInputSchema,
  SourceReferenceSchema
} from "./source-reference.js";

const nullableUuidSchema = {
  anyOf: [
    { type: "string", format: "uuid" },
    { type: "null" }
  ]
} as const;

const nullableTextSchema = {
  anyOf: [
    { type: "string", minLength: 1, maxLength: 4096 },
    { type: "null" }
  ]
} as const;

const nullableShortTextSchema = {
  anyOf: [
    { type: "string", minLength: 1, maxLength: 256 },
    { type: "null" }
  ]
} as const;

const nullableConfidenceSchema = {
  anyOf: [
    { type: "number", minimum: 0, maximum: 1, multipleOf: 0.001 },
    { type: "null" }
  ]
} as const;

export const CatalogVisibilitySchema = {
  type: "string",
  enum: ["shared", "private"]
} as const;

export const NutritionUnitSchema = {
  type: "string",
  enum: ["g", "ml", "serving", "piece"]
} as const;

const extendedNutrientProperties = {
  fiberG: { type: ["number", "null"], minimum: 0, maximum: 10000, multipleOf: 0.001 },
  alcoholG: { type: ["number", "null"], minimum: 0, maximum: 10000, multipleOf: 0.001 },
  carbsBasis: { enum: ["available", "total_including_fiber", "available_with_polyols", null] },
  caloriesSource: { enum: ["declared", "estimated", "calculated", null] }
} as const;

export const NutrientValuesSchema = {
  type: "object",
  additionalProperties: false,
  required: ["caloriesKcal", "proteinG", "fatG", "carbsG"],
  properties: {
    ...extendedNutrientProperties,
    caloriesKcal: {
      type: "number",
      minimum: 0,
      maximum: 100000,
      multipleOf: 0.001
    },
    proteinG: {
      type: "number",
      minimum: 0,
      maximum: 10000,
      multipleOf: 0.001
    },
    fatG: {
      type: "number",
      minimum: 0,
      maximum: 10000,
      multipleOf: 0.001
    },
    carbsG: {
      type: "number",
      minimum: 0,
      maximum: 10000,
      multipleOf: 0.001
    }
  }
} as const;

/** Typed nutrition snapshot for one exact reference quantity or intake. */
export type NutrientValues = FromSchema<typeof NutrientValuesSchema>;

export const PartialNutrientValuesSchema = {
  type: "object",
  additionalProperties: false,
  required: ["caloriesKcal", "proteinG", "fatG", "carbsG"],
  properties: {
    ...extendedNutrientProperties,
    caloriesKcal: { type: ["number", "null"], minimum: 0, maximum: 100000, multipleOf: 0.001 },
    proteinG: { type: ["number", "null"], minimum: 0, maximum: 10000, multipleOf: 0.001 },
    fatG: { type: ["number", "null"], minimum: 0, maximum: 10000, multipleOf: 0.001 },
    carbsG: { type: ["number", "null"], minimum: 0, maximum: 10000, multipleOf: 0.001 }
  }
} as const;

/** Nutrients read from historical evidence; null means unknown, never zero. */
export type PartialNutrientValues = FromSchema<typeof PartialNutrientValuesSchema>;

const aggregateNutrientNumber = { type: ["number", "null"], minimum: 0 } as const;

/** Totals span independently valid portions and may exceed any one portion's bounds. */
export const NutrientTotalsSchema = {
  ...PartialNutrientValuesSchema,
  properties: {
    caloriesKcal: aggregateNutrientNumber,
    proteinG: aggregateNutrientNumber,
    fatG: aggregateNutrientNumber,
    carbsG: aggregateNutrientNumber,
    fiberG: aggregateNutrientNumber,
    alcoholG: aggregateNutrientNumber,
    carbsBasis: extendedNutrientProperties.carbsBasis
  }
} as const;

export const NutritionCompletenessSchema = {
  type: "string",
  enum: ["complete", "partial"]
} as const;

/** Catalog writes may omit a declared energy value by explicitly providing null for calculation. */
const catalogNutrientInputSchema = {
  ...NutrientValuesSchema,
  properties: {
    ...NutrientValuesSchema.properties,
    caloriesKcal: PartialNutrientValuesSchema.properties.caloriesKcal
  }
} as const;

const nutrientCoverageState = { enum: ["complete", "partial", "unknown"] } as const;

/** Describes coverage among recorded items independently for each numeric nutrient. */
export const NutrientCoverageSchema = {
  type: "object",
  additionalProperties: false,
  required: ["caloriesKcal", "proteinG", "fatG", "carbsG", "fiberG", "alcoholG"],
  properties: {
    caloriesKcal: nutrientCoverageState,
    proteinG: nutrientCoverageState,
    fatG: nutrientCoverageState,
    carbsG: nutrientCoverageState,
    fiberG: nutrientCoverageState,
    alcoholG: nutrientCoverageState
  }
} as const;

/** Coverage state for the six recorded numeric nutrients. */
export type NutrientCoverage = FromSchema<typeof NutrientCoverageSchema>;

const catalogIdentityProperties = {
  id: { type: "string", format: "uuid" },
  visibility: CatalogVisibilitySchema,
  ownerPersonId: nullableUuidSchema,
  lockVersion: { type: "integer", minimum: 0 },
  createdAt: { type: "string", format: "date-time" }
} as const;

const createCatalogIdentityProperties = {
  visibility: CatalogVisibilitySchema
} as const;

export const BrandVersionSchema = {
  type: "object",
  additionalProperties: false,
  required: ["id", "version", "name", "type", "note", "createdAt"],
  properties: {
    id: { type: "string", format: "uuid" },
    version: { type: "integer", minimum: 1 },
    name: { type: "string", minLength: 1, maxLength: 256 },
    type: nullableShortTextSchema,
    note: nullableTextSchema,
    createdAt: { type: "string", format: "date-time" }
  }
} as const;

export const BrandSchema = {
  $id: "NutritionBrand",
  type: "object",
  additionalProperties: false,
  required: [
    "id",
    "visibility",
    "ownerPersonId",
    "lockVersion",
    "createdAt",
    "currentVersion"
  ],
  properties: {
    ...catalogIdentityProperties,
    currentVersion: BrandVersionSchema
  }
} as const;

/** Versioned shared or private nutrition brand. */
export type Brand = FromSchema<typeof BrandSchema>;

const brandVersionInputProperties = {
  name: { type: "string", minLength: 1, maxLength: 256 },
  type: nullableShortTextSchema,
  note: nullableTextSchema
} as const;

export const CreateBrandSchema = {
  $id: "CreateNutritionBrand",
  type: "object",
  additionalProperties: false,
  required: ["visibility", "name"],
  properties: {
    ...createCatalogIdentityProperties,
    ...brandVersionInputProperties
  }
} as const;

/** Command creating a Brand and its first immutable revision. */
export type CreateBrand = FromSchema<typeof CreateBrandSchema>;

export const CreateBrandVersionSchema = {
  $id: "CreateNutritionBrandVersion",
  type: "object",
  additionalProperties: false,
  required: ["expectedLockVersion", "name"],
  properties: {
    expectedLockVersion: { type: "integer", minimum: 0 },
    ...brandVersionInputProperties
  }
} as const;

/** Command appending and activating a Brand revision. */
export type CreateBrandVersion = FromSchema<
  typeof CreateBrandVersionSchema
>;

export const IngredientVersionSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "id",
    "version",
    "name",
    "category",
    "referenceQuantity",
    "referenceUnit",
    "nutrients",
    "createdAt"
  ],
  properties: {
    id: { type: "string", format: "uuid" },
    version: { type: "integer", minimum: 1 },
    name: { type: "string", minLength: 1, maxLength: 256 },
    category: nullableShortTextSchema,
    referenceQuantity: {
      type: "number",
      exclusiveMinimum: 0,
      maximum: 100000,
      multipleOf: 0.001
    },
    referenceUnit: NutritionUnitSchema,
    nutrients: NutrientValuesSchema,
    createdAt: { type: "string", format: "date-time" }
  }
} as const;

export const IngredientSchema = {
  $id: "NutritionIngredient",
  type: "object",
  additionalProperties: false,
  required: [
    "id",
    "visibility",
    "ownerPersonId",
    "lockVersion",
    "createdAt",
    "currentVersion"
  ],
  properties: {
    ...catalogIdentityProperties,
    currentVersion: IngredientVersionSchema
  }
} as const;

/** Versioned shared or private nutrition ingredient. */
export type Ingredient = FromSchema<typeof IngredientSchema>;

const ingredientVersionInputProperties = {
  name: { type: "string", minLength: 1, maxLength: 256 },
  category: nullableShortTextSchema,
  referenceQuantity: {
    type: "number",
    exclusiveMinimum: 0,
    maximum: 100000,
    multipleOf: 0.001
  },
  referenceUnit: NutritionUnitSchema,
  nutrients: catalogNutrientInputSchema
} as const;

export const CreateIngredientSchema = {
  $id: "CreateNutritionIngredient",
  type: "object",
  additionalProperties: false,
  required: [
    "visibility",
    "name",
    "referenceQuantity",
    "referenceUnit",
    "nutrients"
  ],
  properties: {
    ...createCatalogIdentityProperties,
    ...ingredientVersionInputProperties
  }
} as const;

/** Command creating an Ingredient and its first immutable revision. */
export type CreateIngredient = FromSchema<
  typeof CreateIngredientSchema
>;

export const CreateIngredientVersionSchema = {
  $id: "CreateNutritionIngredientVersion",
  type: "object",
  additionalProperties: false,
  required: [
    "expectedLockVersion",
    "name",
    "referenceQuantity",
    "referenceUnit",
    "nutrients"
  ],
  properties: {
    expectedLockVersion: { type: "integer", minimum: 0 },
    ...ingredientVersionInputProperties
  }
} as const;

/** Command appending and activating an Ingredient revision. */
export type CreateIngredientVersion = FromSchema<
  typeof CreateIngredientVersionSchema
>;

export const FoodCompositionInputSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "ingredientVersionId",
    "quantity",
    "unit",
    "required"
  ],
  properties: {
    ingredientVersionId: { type: "string", format: "uuid" },
    quantity: {
      type: "number",
      exclusiveMinimum: 0,
      maximum: 100000,
      multipleOf: 0.001
    },
    unit: NutritionUnitSchema,
    preparation: nullableShortTextSchema,
    required: { type: "boolean" },
    note: nullableTextSchema,
    confidence: nullableConfidenceSchema
  }
} as const;

export type FoodCompositionInput = FromSchema<
  typeof FoodCompositionInputSchema
>;

export const FoodVersionSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "id",
    "version",
    "name",
    "type",
    "category",
    "referenceQuantity",
    "referenceUnit",
    "nutrients",
    "brandVersionId",
    "composition",
    "createdAt"
  ],
  properties: {
    id: { type: "string", format: "uuid" },
    version: { type: "integer", minimum: 1 },
    name: { type: "string", minLength: 1, maxLength: 256 },
    type: nullableShortTextSchema,
    category: nullableShortTextSchema,
    referenceQuantity: {
      type: "number",
      exclusiveMinimum: 0,
      maximum: 100000,
      multipleOf: 0.001
    },
    referenceUnit: NutritionUnitSchema,
    nutrients: NutrientValuesSchema,
    brandVersionId: nullableUuidSchema,
    composition: {
      type: "array",
      maxItems: 100,
      items: FoodCompositionInputSchema
    },
    createdAt: { type: "string", format: "date-time" }
  }
} as const;

export const FoodSchema = {
  $id: "NutritionFood",
  type: "object",
  additionalProperties: false,
  required: [
    "id",
    "visibility",
    "ownerPersonId",
    "lockVersion",
    "createdAt",
    "currentVersion"
  ],
  properties: {
    ...catalogIdentityProperties,
    currentVersion: FoodVersionSchema
  }
} as const;

/** Stable food identity and its current immutable revision. */
export type Food = FromSchema<typeof FoodSchema>;

const foodVersionInputProperties = {
  name: { type: "string", minLength: 1, maxLength: 256 },
  type: nullableShortTextSchema,
  category: nullableShortTextSchema,
  referenceQuantity: {
    type: "number",
    exclusiveMinimum: 0,
    maximum: 100000,
    multipleOf: 0.001
  },
  referenceUnit: NutritionUnitSchema,
  nutrients: catalogNutrientInputSchema,
  brandVersionId: nullableUuidSchema,
  composition: {
    type: "array",
    maxItems: 100,
    items: FoodCompositionInputSchema
  }
} as const;

export const CreateFoodSchema = {
  $id: "CreateNutritionFood",
  type: "object",
  additionalProperties: false,
  required: [
    "visibility",
    "name",
    "referenceQuantity",
    "referenceUnit",
    "nutrients",
    "composition"
  ],
  properties: {
    ...createCatalogIdentityProperties,
    ...foodVersionInputProperties
  }
} as const;

/** Command creating a Food and its first immutable version. */
export type CreateFood = FromSchema<typeof CreateFoodSchema>;

export const CreateFoodVersionSchema = {
  $id: "CreateNutritionFoodVersion",
  type: "object",
  additionalProperties: false,
  required: [
    "expectedLockVersion",
    "name",
    "referenceQuantity",
    "referenceUnit",
    "nutrients",
    "composition"
  ],
  properties: {
    expectedLockVersion: { type: "integer", minimum: 0 },
    ...foodVersionInputProperties
  }
} as const;

/** Command appending and activating an immutable Food version. */
export type CreateFoodVersion = FromSchema<
  typeof CreateFoodVersionSchema
>;

export const CatalogIdParamsSchema = {
  $id: "NutritionCatalogIdParams",
  type: "object",
  additionalProperties: false,
  required: ["id"],
  properties: {
    id: { type: "string", format: "uuid" }
  }
} as const;

export type CatalogIdParams = FromSchema<typeof CatalogIdParamsSchema>;

export const UpsertFoodOverlaySchema = {
  $id: "UpsertNutritionFoodOverlay",
  type: "object",
  additionalProperties: false,
  required: ["alias", "favorite", "hidden", "preferredQuantity", "preferredUnit"],
  properties: {
    alias: nullableShortTextSchema,
    favorite: { type: "boolean" },
    hidden: { type: "boolean" },
    preferredQuantity: {
      anyOf: [
        {
          type: "number",
          exclusiveMinimum: 0,
          maximum: 100000,
          multipleOf: 0.001
        },
        { type: "null" }
      ]
    },
    preferredUnit: {
      anyOf: [NutritionUnitSchema, { type: "null" }]
    }
  }
} as const;

export type UpsertFoodOverlay = FromSchema<
  typeof UpsertFoodOverlaySchema
>;

export const FoodOverlaySchema = {
  $id: "NutritionFoodOverlay",
  type: "object",
  additionalProperties: false,
  required: [
    "personId",
    "foodId",
    "alias",
    "favorite",
    "hidden",
    "preferredQuantity",
    "preferredUnit",
    "updatedAt"
  ],
  properties: {
    personId: { type: "string", format: "uuid" },
    foodId: { type: "string", format: "uuid" },
    ...UpsertFoodOverlaySchema.properties,
    updatedAt: { type: "string", format: "date-time" }
  }
} as const;

export type FoodOverlay = FromSchema<typeof FoodOverlaySchema>;

export const MealKindSchema = {
  type: "string",
  enum: ["breakfast", "lunch", "dinner", "snack", "other"]
} as const;

export const MealTemporalPrecisionSchema = {
  type: "string",
  enum: ["instant", "local_date"]
} as const;

export const MealItemAmountKindSchema = {
  type: "string",
  enum: ["unknown", "described", "quantified", "estimated"]
} as const;

export const MealItemEstimateMethodSchema = {
  anyOf: [
    { type: "string", enum: ["text", "photo"] },
    { type: "null" }
  ]
} as const;

const nullableMealItemQuantitySchema = {
  anyOf: [
    {
      type: "number",
      exclusiveMinimum: 0,
      maximum: 100000,
      multipleOf: 0.001
    },
    { type: "null" }
  ]
} as const;

const nullableNutritionUnitSchema = {
  anyOf: [NutritionUnitSchema, { type: "null" }]
} as const;

const nullableAmountDescriptionSchema = {
  anyOf: [
    { type: "string", minLength: 1, maxLength: 256 },
    { type: "null" }
  ]
} as const;

const MealItemInputSchemaQuantitySchema = {
  type: "number",
  exclusiveMinimum: 0,
  maximum: 100000,
  multipleOf: 0.001
} as const;

const MealItemAmountEvidenceSchema = {
  allOf: [
    {
      if: { properties: { amountKind: { const: "unknown" } } },
      then: {
        properties: {
          quantity: { const: null },
          unit: { const: null },
          amountDescription: { const: null },
          estimateMethod: { const: null },
          amountConfidence: { const: null }
        }
      }
    },
    {
      if: { properties: { amountKind: { const: "described" } } },
      then: {
        properties: {
          quantity: { const: null },
          unit: { const: null },
          amountDescription: { type: "string", minLength: 1, maxLength: 256 },
          estimateMethod: { const: null },
          amountConfidence: { const: null }
        }
      }
    },
    {
      if: { properties: { amountKind: { const: "quantified" } } },
      then: {
        properties: {
          quantity: MealItemInputSchemaQuantitySchema,
          unit: NutritionUnitSchema,
          estimateMethod: { const: null },
          amountConfidence: { const: null }
        }
      }
    },
    {
      if: { properties: { amountKind: { const: "estimated" } } },
      then: {
        properties: {
          quantity: MealItemInputSchemaQuantitySchema,
          unit: NutritionUnitSchema,
          estimateMethod: { type: "string", enum: ["text", "photo"] },
          amountConfidence: {
            type: "number",
            minimum: 0,
            maximum: 1,
            multipleOf: 0.001
          }
        }
      }
    }
  ]
} as const;

export const MealItemInputSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "foodVersionId",
    "label",
    "amountKind",
    "quantity",
    "unit",
    "amountDescription",
    "estimateMethod",
    "amountConfidence",
    "nutrients"
  ],
  properties: {
    foodVersionId: nullableUuidSchema,
    label: { type: "string", minLength: 1, maxLength: 256 },
    amountKind: MealItemAmountKindSchema,
    quantity: nullableMealItemQuantitySchema,
    unit: nullableNutritionUnitSchema,
    amountDescription: nullableAmountDescriptionSchema,
    estimateMethod: MealItemEstimateMethodSchema,
    amountConfidence: nullableConfidenceSchema,
    nutrients: PartialNutrientValuesSchema
  },
  ...MealItemAmountEvidenceSchema
} as const;

export type MealItemInput = FromSchema<typeof MealItemInputSchema>;

export const MealItemSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "position",
    "foodVersionId",
    "label",
    "amountKind",
    "quantity",
    "unit",
    "amountDescription",
    "estimateMethod",
    "amountConfidence",
    "nutrients"
  ],
  properties: {
    position: { type: "integer", minimum: 1 },
    foodVersionId: nullableUuidSchema,
    label: { type: "string", minLength: 1, maxLength: 256 },
    amountKind: MealItemAmountKindSchema,
    quantity: MealItemInputSchema.properties.quantity,
    unit: nullableNutritionUnitSchema,
    amountDescription: nullableAmountDescriptionSchema,
    estimateMethod: MealItemEstimateMethodSchema,
    amountConfidence: nullableConfidenceSchema,
    nutrients: PartialNutrientValuesSchema
  },
  ...MealItemAmountEvidenceSchema
} as const;

export type MealItem = FromSchema<typeof MealItemSchema>;

export const MealSchema = {
  $id: "NutritionMeal",
  type: "object",
  additionalProperties: false,
  required: [
    "id",
    "personId",
    "occurredAt",
    "temporalPrecision",
    "localDate",
    "timezone",
    "kind",
    "description",
    "note",
    "photoMediaId",
    "items",
    "totals",
    "nutritionCompleteness",
    "sourceReference",
    "dedupeKey",
    "confidence",
    "supersedesId",
    "correctionReason",
    "createdAt"
  ],
  properties: {
    id: { type: "string", format: "uuid" },
    personId: { type: "string", format: "uuid" },
    occurredAt: {
      anyOf: [
        { type: "string", format: "date-time" },
        { type: "null" }
      ]
    },
    temporalPrecision: MealTemporalPrecisionSchema,
    localDate: { type: "string", format: "date" },
    timezone: { type: "string", minLength: 1, maxLength: 64 },
    kind: MealKindSchema,
    description: nullableTextSchema,
    note: nullableTextSchema,
    photoMediaId: nullableUuidSchema,
    items: {
      type: "array",
      minItems: 1,
      maxItems: 100,
      items: MealItemSchema
    },
    totals: NutrientTotalsSchema,
    nutritionCompleteness: NutritionCompletenessSchema,
    nutrientCoverage: NutrientCoverageSchema,
    alcoholCaloriesKcal: { type: ["number", "null"], minimum: 0 },
    sourceReference: SourceReferenceSchema,
    dedupeKey: { type: "string", minLength: 1, maxLength: 256 },
    confidence: nullableConfidenceSchema,
    supersedesId: nullableUuidSchema,
    correctionReason: {
      anyOf: [
        { type: "string", minLength: 1, maxLength: 512 },
        { type: "null" }
      ]
    },
    createdAt: { type: "string", format: "date-time" }
  }
} as const;

/** Immutable person-owned meal snapshot. */
export type Meal = FromSchema<typeof MealSchema>;

const mealInputProperties = {
  occurredAt: { type: "string", format: "date-time" },
  timezone: { type: "string", minLength: 1, maxLength: 64 },
  kind: MealKindSchema,
  description: nullableTextSchema,
  note: nullableTextSchema,
  photoMediaId: nullableUuidSchema,
  items: {
    type: "array",
    minItems: 1,
    maxItems: 100,
    items: MealItemInputSchema
  },
  sourceReference: SourceReferenceInputSchema,
  dedupeKey: { type: "string", minLength: 1, maxLength: 256 },
  confidence: nullableConfidenceSchema
} as const;

export const CreateMealSchema = {
  $id: "CreateNutritionMeal",
  type: "object",
  additionalProperties: false,
  required: [
    "occurredAt",
    "timezone",
    "kind",
    "items",
    "sourceReference",
    "dedupeKey"
  ],
  properties: mealInputProperties
} as const;

/** Command creating one idempotent Meal fact. */
export type CreateMeal = FromSchema<typeof CreateMealSchema>;

export const CorrectMealSchema = {
  $id: "CorrectNutritionMeal",
  type: "object",
  additionalProperties: false,
  required: [
    "occurredAt",
    "timezone",
    "kind",
    "items",
    "sourceReference",
    "dedupeKey",
    "reason"
  ],
  properties: {
    ...mealInputProperties,
    reason: { type: "string", minLength: 1, maxLength: 512 }
  }
} as const;

/** Full replacement command for append-only Meal correction. */
export type CorrectMeal = FromSchema<typeof CorrectMealSchema>;

/** Command excluding an exact current Meal after explicit Person consent. */
export const DeleteMealSchema = {
  $id: "DeleteNutritionMeal",
  type: "object",
  additionalProperties: false,
  required: ["id", "reason", "dedupeKey"],
  properties: {
    id: { type: "string", format: "uuid" },
    reason: { type: "string", minLength: 1, maxLength: 512 },
    dedupeKey: { type: "string", minLength: 1, maxLength: 256 }
  }
} as const;

/** Person-authorized withdrawal command with a stable retry key. */
export type DeleteMeal = FromSchema<typeof DeleteMealSchema>;

/** Immutable receipt for excluding one Meal from current Nutrition. */
export const MealWithdrawalSchema = {
  type: "object",
  additionalProperties: false,
  required: ["mealId", "localDate", "reason", "dedupeKey", "createdAt"],
  properties: {
    mealId: { type: "string", format: "uuid" },
    localDate: { type: "string", format: "date" },
    reason: { type: "string", minLength: 1, maxLength: 512 },
    dedupeKey: { type: "string", minLength: 1, maxLength: 256 },
    createdAt: { type: "string", format: "date-time" }
  }
} as const;

/** Canonical immutable receipt, including the affected Person-local date. */
export type MealWithdrawal = FromSchema<typeof MealWithdrawalSchema>;

/** Successful terminal withdrawal or a replay with the exact command key and content. */
export const DeleteMealResultSchema = {
  $id: "DeleteNutritionMealResult",
  type: "object",
  additionalProperties: false,
  required: ["outcome", "withdrawal"],
  properties: {
    outcome: { enum: ["withdrawn", "already_withdrawn"] },
    withdrawal: MealWithdrawalSchema
  }
} as const;

/** A successful delete returns the receipt committed by Nutrition. */
export type DeleteMealResult = FromSchema<typeof DeleteMealResultSchema>;

/** Stable recovery states for a rejected or unverified delete command. */
export const DeleteMealFailureSchema = {
  type: "object",
  additionalProperties: false,
  required: ["state", "reason"],
  properties: {
    state: { enum: ["not_saved", "unknown"] },
    reason: { enum: ["invalid_input", "stale_or_missing_target", "retryable_failure"] }
  }
} as const;

/** Structured MCP failure for a Meal withdrawal. */
export type DeleteMealFailure = FromSchema<typeof DeleteMealFailureSchema>;

/** Advertised MCP output supports SDK validation of both success and failure. */
export const DeleteMealMcpOutputSchema = {
  $id: "DeleteNutritionMealMcpOutput",
  type: "object",
  oneOf: [DeleteMealResultSchema, DeleteMealFailureSchema]
} as const;

export const MealIdParamsSchema = {
  ...CatalogIdParamsSchema,
  $id: "NutritionMealIdParams"
} as const;

export type MealIdParams = FromSchema<typeof MealIdParamsSchema>;

export const ListMealsQuerySchema = {
  $id: "ListNutritionMealsQuery",
  type: "object",
  additionalProperties: false,
  properties: {
    limit: { type: "integer", minimum: 1, maximum: 100, default: 50 },
    cursor: { type: "string", minLength: 1, maxLength: 1024 },
    localDate: { type: "string", format: "date" }
  }
} as const;

export type ListMealsQuery = FromSchema<typeof ListMealsQuerySchema>;

export const MealListSchema = {
  $id: "NutritionMealList",
  type: "object",
  additionalProperties: false,
  required: ["items", "nextCursor"],
  properties: {
    items: { type: "array", items: MealSchema },
    nextCursor: {
      anyOf: [
        { type: "string", minLength: 1 },
        { type: "null" }
      ]
    }
  }
} as const;

export type MealList = FromSchema<typeof MealListSchema>;

export const MealHistorySchema = {
  $id: "NutritionMealHistory",
  type: "object",
  additionalProperties: false,
  required: ["items"],
  properties: {
    items: { type: "array", minItems: 1, items: MealSchema },
    withdrawal: MealWithdrawalSchema
  }
} as const;

export type MealHistory = FromSchema<typeof MealHistorySchema>;

export const DailyNutritionTotalsQuerySchema = {
  $id: "DailyNutritionTotalsQuery",
  type: "object",
  additionalProperties: false,
  required: ["localDate"],
  properties: {
    localDate: { type: "string", format: "date" }
  }
} as const;

export type DailyNutritionTotalsQuery = FromSchema<
  typeof DailyNutritionTotalsQuerySchema
>;

export const DailyNutritionTotalsSchema = {
  $id: "DailyNutritionTotals",
  type: "object",
  additionalProperties: false,
  required: ["personId", "localDate", "mealCount", "totals", "nutritionCompleteness", "incompleteMealCount"],
  properties: {
    personId: { type: "string", format: "uuid" },
    localDate: { type: "string", format: "date" },
    mealCount: { type: "integer", minimum: 0 },
    totals: NutrientTotalsSchema,
    nutritionCompleteness: NutritionCompletenessSchema,
    nutrientCoverage: NutrientCoverageSchema,
    alcoholCaloriesKcal: { type: ["number", "null"], minimum: 0 },
    incompleteMealCount: { type: "integer", minimum: 0 }
  }
} as const;

/** Current factual nutrition totals for one Person-local date. */
export type DailyNutritionTotals = FromSchema<
  typeof DailyNutritionTotalsSchema
>;


/** Person-owned daily fiber target; null clears or indicates an unset preference. */
export const FiberTargetSchema = {
  $id: "FiberTarget",
  type: "object",
  additionalProperties: false,
  required: ["fiberTargetG"],
  properties: {
    fiberTargetG: { type: ["number", "null"], exclusiveMinimum: 0, maximum: 1000, multipleOf: 0.001 }
  }
} as const;

/** Daily fiber goal of the active Person, if configured. */
export type FiberTarget = FromSchema<typeof FiberTargetSchema>;
