import { ConnectedDailyFitnessSummaryListSchema, ConnectedNutritionDayResultSchema, BodyCompositionObservationListSchema, ConnectedProviderDateQuerySchema, ConnectedNutritionDayQuerySchema } from "@shape-of-you/contracts";
import {
  AcceptProgressionCandidateSchema,
  ActivityRecordingModeSchema,
  ActivateTrainingProgramVersionSchema,
  BodyMeasurementSessionHistorySchema,
  BodyMeasurementSessionIdParamsSchema,
  BodyMeasurementSessionListSchema,
  BodyMeasurementSessionSchema,
  BrandSchema,
  CatalogIdParamsSchema,
  CorrectBodyMeasurementSessionSchema,
  CorrectDailyContextNoteSchema,
  CorrectMealSchema,
  CorrectWorkoutSessionSchema,
  ConfirmWorkoutActivityLinkSchema,
  ConfirmWorkoutActivityLinkResultSchema,
  CreateBodyMeasurementSessionSchema,
  CreateDailyContextNoteSchema,
  CreateBrandSchema,
  CreateBrandVersionSchema,
  CreateFoodSchema,
  CreateFoodVersionSchema,
  CreateIngredientSchema,
  CreateIngredientVersionSchema,
  CreateMealSchema,
  CreatePhysicalGoalSchema,
  CreatePhysicalGoalVersionSchema,
  CorrectWeightMeasurementSchema,
  CreateWeightMeasurementSchema,
  CreateExerciseSchema,
  CreateExerciseVersionSchema,
  CreateTrainingProgramSchema,
  CreateTrainingProgramVersionSchema,
  CreateWorkoutSessionSchema,
  ErrorResponseSchema,
  FoodOverlaySchema,
  FiberTargetSchema,
  RecentEnergyBalanceSchema,
  RecentEnergyBalanceQuerySchema,
  FoodSchema,
  HealthResponseSchema,
  IngredientSchema,
  ListBodyMeasurementSessionsQuerySchema,
  ListPhysicalGoalsQuerySchema,
  ListMealsQuerySchema,
  ListWeightMeasurementsQuerySchema,
  ListWorkoutSessionsQuerySchema,
  PhysicalGoalHistorySchema,
  PhysicalGoalIdParamsSchema,
  PhysicalGoalListSchema,
  PhysicalGoalSchema,
  PhysicalGoalTransitionSchema,
  PhysicalGoalVersionParamsSchema,
  DailyNutritionTotalsQuerySchema,
  DailyNutritionTotalsSchema,
  DailyContextNoteHistorySchema,
  DailyContextNoteIdParamsSchema,
  DailyContextNoteListSchema,
  DailyContextNoteSchema,
  ListDailyContextNotesQuerySchema,
  MealHistorySchema,
  MealIdParamsSchema,
  MealListSchema,
  MealSchema,
  ReadinessResponseSchema,
  ExerciseOverlaySchema,
  ExerciseSchema,
  PersonalRecordListSchema,
  ProgressionCandidateListSchema,
  TrainingIdParamsSchema,
  TrainingProgramSchema,
  SetTrustedExternalActivityTitleSchema,
  SetTrustedExternalActivityTitleResultSchema,
  SetActivityRecordingModeSchema,
  SetActivityRecordingModeResultSchema,
  TrustedExternalActivityTitleListSchema,
  TrainingVersionParamsSchema,
  UpsertExerciseOverlaySchema,
  WeightMeasurementHistorySchema,
  WeightMeasurementIdParamsSchema,
  WeightMeasurementListSchema,
  WeightMeasurementSchema,
  WorkoutSessionHistorySchema,
  WorkoutSessionListSchema,
  WorkoutSessionSchema,
  UpsertFoodOverlaySchema,
  CorrectRecoveryObservationSchema,
  CreateRecoveryAssessmentSchema,
  CreateRecoveryConnectionSchema,
  CreateRecoveryObservationSchema,
  GrantRecoveryConsentSchema,
  ListRecoveryAssessmentsQuerySchema,
  ListRecoveryObservationsQuerySchema,
  RecoveryAssessmentListSchema,
  RecoveryAssessmentSchema,
  RecoveryConnectionListSchema,
  RecoveryConnectionSchema,
  RecoveryConsentSchema,
  RecoveryErasureRequestSchema,
  RecoveryIdParamsSchema,
  RecoveryObservationHistorySchema,
  RecoveryObservationListSchema,
  RecoveryObservationSchema,
  RevokeRecoveryConsentSchema,
  CoachingRecommendationHistorySchema,
  CoachingRecommendationIdParamsSchema,
  CoachingRecommendationListSchema,
  CoachingRecommendationSchema,
  CreateCoachingRecommendationDecisionSchema,
  CreateTrainingAdjustmentRecommendationSchema,
  ListCoachingRecommendationsQuerySchema,
  ClarifyIntakeItemSchema,
  CreateIntakeRequestSchema,
  DecideIntakeItemSchema,
  IntakeItemParamsSchema,
  IntakeRequestIdParamsSchema,
  IntakeRequestSchema,
  DailyProjectionQuerySchema,
  DailyProjectionSchema,
  DailyAssessmentResultSchema,
  DailyDecisionContextResultSchema,
  PersonPreferencesSchema,
  UpdatePersonPreferencesSchema,
  ProgressOverviewQuerySchema,
  ProgressOverviewSchema,
  ProgressDataCoverageQuerySchema,
  ProgressDataCoverageSchema,
  PersonalInsightsQuerySchema,
  PersonalInsightsResultSchema,
  DisconnectIntegrationSchema,
  GarminIntervalsConnectionSchema,
  GarminPersonalConnectionSchema,
  CheckGarminPersonalKeySchema,
  ConnectGarminPersonalSchema,
  GarminPersonalKeyCheckSchema,
  GarminCutoverPreviewSchema,
  GarminCutoverStatusSchema,
  GarminCutoverCoverageChangedSchema,
  PreviewGarminCutoverSchema,
  ScheduleGarminCutoverSchema,
  RetryGarminCutoverSchema,
  CancelGarminCutoverSchema,
  IntegrationAuthorizationStartSchema,
  StartGarminIntervalsAuthorizationSchema
} from "@shape-of-you/contracts";

function integrationPaths(): Record<string, object> {
  const direct = Object.fromEntries([
    ["", "get", null, GarminPersonalConnectionSchema, "Read direct Garmin connection"],
    ["/check", "post", CheckGarminPersonalKeySchema, GarminPersonalKeyCheckSchema, "Check a personal key without importing data"],
    ["/connect", "post", ConnectGarminPersonalSchema, GarminPersonalConnectionSchema, "Connect or renew a personal Garmin key"],
    ["/disconnect", "post", DisconnectIntegrationSchema, GarminPersonalConnectionSchema, "Stop local Garmin imports and discard the personal key"],
    ["/historical-import", "post", null, GarminPersonalConnectionSchema, "Request historical Garmin import"],
    ["/sync", "post", null, GarminPersonalConnectionSchema, "Request or join a current Garmin sync; requires browser session, same-origin and X-CSRF-Token"],
    ["/cutover", "get", null, GarminCutoverStatusSchema, "Read a Person-owned future cutover"],
    ["/cutover/preview", "post", PreviewGarminCutoverSchema, GarminCutoverPreviewSchema, "Preview a future import boundary and mapping gaps"],
    ["/cutover/schedule", "post", ScheduleGarminCutoverSchema, GarminCutoverStatusSchema, "Verify a candidate key and schedule the acknowledged boundary"],
    ["/cutover/retry", "post", RetryGarminCutoverSchema, GarminCutoverStatusSchema, "Retry using the encrypted pending key"],
    ["/cutover/cancel", "post", CancelGarminCutoverSchema, GarminCutoverStatusSchema, "Cancel a cutover before activation"]
  ].map(([suffix, method, input, output, summary]) => [`/v1/integrations/garmin-personal${suffix}`, {
    [method as string]: {
      tags: ["integrations"], summary,
      ...(suffix === "/sync" ? { parameters: [{ name: "X-CSRF-Token", in: "header", required: true, schema: { type: "string" } }],
        requestBody: { required: false, content: { "application/json": { schema: { type: "object", additionalProperties: false, properties: {} } } } } } : {}),
      ...(input ? { requestBody: { required: true, content: { "application/json": { schema: input } } } } : {}),
      responses: {
        [suffix === "/sync" ? "202" : "200"]: { description: suffix === "/sync" ? "Sync requested or already pending; not proof of successful import" : "Safe connection result", content: { "application/json": { schema: output } } },
        ...(suffix === "/sync" ? { "409": { description: "This connection cannot currently import" }, "503": { description: "Direct Garmin sync is unavailable" } } : {}),
        ...(suffix === "/cutover/schedule" || suffix === "/cutover/retry" ? {
          "409": { description: "Stale state or newly discovered coverage requiring explicit confirmation", content: {
            "application/json": { schema: { anyOf: [ErrorResponseSchema, GarminCutoverCoverageChangedSchema] } }
          } }
        } : {})
      }
    }
  }]));
  return {
    ...direct,
    "/v1/integrations/garmin-intervals": {
      get: {
        tags: ["integrations"],
        summary: "Read Garmin via Intervals.icu connection and sync state",
        responses: { "200": { description: "Safe connection projection", content: { "application/json": { schema: GarminIntervalsConnectionSchema } } } }
      }
    },
    "/v1/integrations/garmin-intervals/authorization": {
      post: {
        tags: ["integrations"], summary: "Start Person-bound Intervals.icu OAuth",
        requestBody: { required: true, content: { "application/json": { schema: StartGarminIntervalsAuthorizationSchema } } },
        responses: { "200": { description: "Top-level authorization URL", content: { "application/json": { schema: IntegrationAuthorizationStartSchema } } } }
      }
    },
    "/v1/integrations/garmin-intervals/disconnect": {
      post: {
        tags: ["integrations"], summary: "Stop import and retry provider disconnect",
        requestBody: { required: true, content: { "application/json": { schema: DisconnectIntegrationSchema } } },
        responses: { "200": { description: "Disconnected connection projection", content: { "application/json": { schema: GarminIntervalsConnectionSchema } } } }
      }
    },
    "/v1/integrations/garmin-intervals/historical-import": {
      post: {
        tags: ["integrations"], summary: "Start or resume an explicit historical import",
        responses: {
          "200": { description: "Connection projection with historical import state", content: { "application/json": { schema: GarminIntervalsConnectionSchema } } }
        }
      }
    }
  };
}

function schemaParameter(
  name: string,
  location: "path" | "query",
  required: boolean,
  schema: object
): object {
  return { name, in: location, required, schema };
}

function bodyMeasurementPaths(): Record<string, object> {
  return {
    "/v1/body-measurement-sessions": {
      post: {
        tags: ["body-measurements"],
        summary: "Create an immutable body measurement session",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: CreateBodyMeasurementSessionSchema
            }
          }
        },
        responses: {
          "200": {
            description: "Existing session for the dedupe key",
            content: {
              "application/json": {
                schema: BodyMeasurementSessionSchema
              }
            }
          },
          "201": {
            description: "Session created",
            content: {
              "application/json": {
                schema: BodyMeasurementSessionSchema
              }
            }
          },
          "400": {
            description: "Invalid request",
            content: {
              "application/json": { schema: ErrorResponseSchema }
            }
          }
        }
      },
      get: {
        tags: ["body-measurements"],
        summary: "List current body measurement sessions",
        parameters: [
          schemaParameter(
            "limit",
            "query",
            false,
            ListBodyMeasurementSessionsQuerySchema.properties.limit
          ),
          schemaParameter(
            "cursor",
            "query",
            false,
            ListBodyMeasurementSessionsQuerySchema.properties.cursor
          ),
          schemaParameter(
            "metric",
            "query",
            false,
            ListBodyMeasurementSessionsQuerySchema.properties.metric
          )
        ],
        responses: {
          "200": {
            description: "Stable session page",
            content: {
              "application/json": {
                schema: BodyMeasurementSessionListSchema
              }
            }
          }
        }
      }
    },
    "/v1/body-measurement-sessions/{id}": {
      get: {
        tags: ["body-measurements"],
        summary: "Read a body measurement session",
        parameters: [
          schemaParameter(
            "id",
            "path",
            true,
            BodyMeasurementSessionIdParamsSchema.properties.id
          )
        ],
        responses: {
          "200": {
            description: "Session found",
            content: {
              "application/json": {
                schema: BodyMeasurementSessionSchema
              }
            }
          },
          "404": {
            description: "Session not found",
            content: {
              "application/json": { schema: ErrorResponseSchema }
            }
          }
        }
      }
    },
    "/v1/body-measurement-sessions/{id}/corrections": {
      post: {
        tags: ["body-measurements"],
        summary: "Append a full body session correction",
        parameters: [
          schemaParameter(
            "id",
            "path",
            true,
            BodyMeasurementSessionIdParamsSchema.properties.id
          )
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: CorrectBodyMeasurementSessionSchema
            }
          }
        },
        responses: {
          "200": {
            description: "Existing idempotent correction",
            content: {
              "application/json": {
                schema: BodyMeasurementSessionSchema
              }
            }
          },
          "201": {
            description: "Correction appended",
            content: {
              "application/json": {
                schema: BodyMeasurementSessionSchema
              }
            }
          },
          "409": {
            description: "Session already superseded",
            content: {
              "application/json": { schema: ErrorResponseSchema }
            }
          }
        }
      }
    },
    "/v1/body-measurement-sessions/{id}/history": {
      get: {
        tags: ["body-measurements"],
        summary: "Read the complete body session correction chain",
        parameters: [
          schemaParameter(
            "id",
            "path",
            true,
            BodyMeasurementSessionIdParamsSchema.properties.id
          )
        ],
        responses: {
          "200": {
            description: "Original-to-current session chain",
            content: {
              "application/json": {
                schema: BodyMeasurementSessionHistorySchema
              }
            }
          }
        }
      }
    }
  };
}

function physicalGoalPaths(): Record<string, object> {
  const goalResponse = {
    description: "PhysicalGoal aggregate",
    content: {
      "application/json": { schema: PhysicalGoalSchema }
    }
  };
  const transitionBody = {
    required: true,
    content: {
      "application/json": { schema: PhysicalGoalTransitionSchema }
    }
  };
  return {
    "/v1/physical-goals": {
      post: {
        tags: ["physical-goals"],
        summary: "Create a goal and first draft version",
        requestBody: {
          required: true,
          content: {
            "application/json": { schema: CreatePhysicalGoalSchema }
          }
        },
        responses: { "200": goalResponse, "201": goalResponse }
      },
      get: {
        tags: ["physical-goals"],
        summary: "List goals by lifecycle status",
        parameters: [
          schemaParameter(
            "status",
            "query",
            false,
            ListPhysicalGoalsQuerySchema.properties.status
          )
        ],
        responses: {
          "200": {
            description: "Goal list",
            content: {
              "application/json": { schema: PhysicalGoalListSchema }
            }
          }
        }
      }
    },
    "/v1/physical-goals/{id}": {
      get: {
        tags: ["physical-goals"],
        summary: "Read one PhysicalGoal",
        parameters: [
          schemaParameter(
            "id",
            "path",
            true,
            PhysicalGoalIdParamsSchema.properties.id
          )
        ],
        responses: { "200": goalResponse }
      }
    },
    "/v1/physical-goals/{id}/versions": {
      post: {
        tags: ["physical-goals"],
        summary: "Append an immutable draft version",
        parameters: [
          schemaParameter(
            "id",
            "path",
            true,
            PhysicalGoalIdParamsSchema.properties.id
          )
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: CreatePhysicalGoalVersionSchema
            }
          }
        },
        responses: { "200": goalResponse, "201": goalResponse }
      }
    },
    "/v1/physical-goals/{id}/versions/{version}/activate": {
      post: {
        tags: ["physical-goals"],
        summary: "Activate one immutable version",
        parameters: [
          schemaParameter(
            "id",
            "path",
            true,
            PhysicalGoalVersionParamsSchema.properties.id
          ),
          schemaParameter(
            "version",
            "path",
            true,
            PhysicalGoalVersionParamsSchema.properties.version
          )
        ],
        requestBody: transitionBody,
        responses: { "200": goalResponse }
      }
    },
    "/v1/physical-goals/{id}/complete": {
      post: {
        tags: ["physical-goals"],
        summary: "Complete an active goal",
        parameters: [
          schemaParameter(
            "id",
            "path",
            true,
            PhysicalGoalIdParamsSchema.properties.id
          )
        ],
        requestBody: transitionBody,
        responses: { "200": goalResponse }
      }
    },
    "/v1/physical-goals/{id}/cancel": {
      post: {
        tags: ["physical-goals"],
        summary: "Cancel a draft or active goal",
        parameters: [
          schemaParameter(
            "id",
            "path",
            true,
            PhysicalGoalIdParamsSchema.properties.id
          )
        ],
        requestBody: transitionBody,
        responses: { "200": goalResponse }
      }
    },
    "/v1/physical-goals/{id}/history": {
      get: {
        tags: ["physical-goals"],
        summary: "Read every immutable goal version",
        parameters: [
          schemaParameter(
            "id",
            "path",
            true,
            PhysicalGoalIdParamsSchema.properties.id
          )
        ],
        responses: {
          "200": {
            description: "Goal and immutable versions",
            content: {
              "application/json": { schema: PhysicalGoalHistorySchema }
            }
          }
        }
      }
    }
  };
}

function nutritionCatalogPaths(): Record<string, object> {
  const idParameter = schemaParameter(
    "id",
    "path",
    true,
    CatalogIdParamsSchema.properties.id
  );
  const operation = (
    summary: string,
    requestSchema: object,
    responseSchema: object
  ) => ({
    tags: ["nutrition-catalog"],
    summary,
    requestBody: {
      required: true,
      content: { "application/json": { schema: requestSchema } }
    },
    responses: {
      "200": {
        description: "Catalog entry updated",
        content: { "application/json": { schema: responseSchema } }
      },
      "201": {
        description: "Catalog entry created",
        content: { "application/json": { schema: responseSchema } }
      }
    }
  });
  const read = (summary: string, responseSchema: object) => ({
    tags: ["nutrition-catalog"],
    summary,
    parameters: [idParameter],
    responses: {
      "200": {
        description: "Accessible catalog entry",
        content: { "application/json": { schema: responseSchema } }
      },
      "404": {
        description: "Catalog entry is absent or inaccessible",
        content: { "application/json": { schema: ErrorResponseSchema } }
      }
    }
  });
  return {
    "/v1/nutrition/catalog/brands": {
      post: operation("Create Brand", CreateBrandSchema, BrandSchema)
    },
    "/v1/nutrition/catalog/brands/{id}": {
      get: read("Read Brand", BrandSchema)
    },
    "/v1/nutrition/catalog/brands/{id}/versions": {
      post: {
        ...operation(
          "Append immutable Brand version",
          CreateBrandVersionSchema,
          BrandSchema
        ),
        parameters: [idParameter]
      }
    },
    "/v1/nutrition/catalog/ingredients": {
      post: operation(
        "Create Ingredient",
        CreateIngredientSchema,
        IngredientSchema
      )
    },
    "/v1/nutrition/catalog/ingredients/{id}": {
      get: read("Read Ingredient", IngredientSchema)
    },
    "/v1/nutrition/catalog/ingredients/{id}/versions": {
      post: {
        ...operation(
          "Append immutable Ingredient version",
          CreateIngredientVersionSchema,
          IngredientSchema
        ),
        parameters: [idParameter]
      }
    },
    "/v1/nutrition/catalog/foods": {
      post: operation("Create Food", CreateFoodSchema, FoodSchema)
    },
    "/v1/nutrition/catalog/foods/{id}": {
      get: read("Read Food", FoodSchema)
    },
    "/v1/nutrition/catalog/foods/{id}/versions": {
      post: {
        ...operation(
          "Append immutable Food version",
          CreateFoodVersionSchema,
          FoodSchema
        ),
        parameters: [idParameter]
      }
    },
    "/v1/nutrition/catalog/foods/{id}/overlay": {
      put: {
        ...operation(
          "Replace Person-owned Food preferences",
          UpsertFoodOverlaySchema,
          FoodOverlaySchema
        ),
        parameters: [idParameter]
      }
    }
  };
}

function mealPaths(): Record<string, object> {
  const mealIdParameter = schemaParameter(
    "id",
    "path",
    true,
    MealIdParamsSchema.properties.id
  );
  return {
    "/v1/nutrition/meals": {
      post: {
        tags: ["nutrition-meals"],
        summary: "Create an immutable Meal snapshot",
        requestBody: {
          required: true,
          content: {
            "application/json": { schema: CreateMealSchema }
          }
        },
        responses: {
          "200": {
            description: "Existing Meal for the dedupe key",
            content: { "application/json": { schema: MealSchema } }
          },
          "201": {
            description: "Meal created",
            content: { "application/json": { schema: MealSchema } }
          }
        }
      },
      get: {
        tags: ["nutrition-meals"],
        summary: "List current Meal snapshots",
        parameters: [
          schemaParameter(
            "limit",
            "query",
            false,
            ListMealsQuerySchema.properties.limit
          ),
          schemaParameter(
            "cursor",
            "query",
            false,
            ListMealsQuerySchema.properties.cursor
          ),
          schemaParameter(
            "localDate",
            "query",
            false,
            ListMealsQuerySchema.properties.localDate
          )
        ],
        responses: {
          "200": {
            description: "Current Meal page",
            content: { "application/json": { schema: MealListSchema } }
          }
        }
      }
    },
    "/v1/nutrition/meals/{id}": {
      get: {
        tags: ["nutrition-meals"],
        summary: "Read one Meal snapshot",
        parameters: [mealIdParameter],
        responses: {
          "200": {
            description: "Meal found",
            content: { "application/json": { schema: MealSchema } }
          },
          "404": {
            description: "Meal not found",
            content: { "application/json": { schema: ErrorResponseSchema } }
          }
        }
      }
    },
    "/v1/nutrition/meals/{id}/corrections": {
      post: {
        tags: ["nutrition-meals"],
        summary: "Append a full Meal correction",
        parameters: [mealIdParameter],
        requestBody: {
          required: true,
          content: {
            "application/json": { schema: CorrectMealSchema }
          }
        },
        responses: {
          "200": {
            description: "Existing idempotent correction",
            content: { "application/json": { schema: MealSchema } }
          },
          "201": {
            description: "Correction appended",
            content: { "application/json": { schema: MealSchema } }
          }
        }
      }
    },
    "/v1/nutrition/meals/{id}/history": {
      get: {
        tags: ["nutrition-meals"],
        summary: "Read the complete Meal correction chain",
        parameters: [mealIdParameter],
        responses: {
          "200": {
            description: "Original-to-current Meal chain",
            content: {
              "application/json": { schema: MealHistorySchema }
            }
          }
        }
      }
    },
    "/v1/nutrition/fiber-target": {
      get: {
        tags: ["nutrition-meals"],
        summary: "Read the Person's daily fiber target",
        responses: { "200": { description: "Daily fiber target", content: { "application/json": { schema: FiberTargetSchema } } } }
      },
      put: {
        tags: ["nutrition-meals"],
        summary: "Set or clear the Person's daily fiber target",
        requestBody: { required: true, content: { "application/json": { schema: FiberTargetSchema } } },
        responses: { "200": { description: "Daily fiber target", content: { "application/json": { schema: FiberTargetSchema } } } }
      }
    },
    "/v1/nutrition/daily-totals": {
      get: {
        tags: ["nutrition-meals"],
        summary: "Calculate current daily nutrition totals",
        parameters: [
          schemaParameter(
            "localDate",
            "query",
            true,
            DailyNutritionTotalsQuerySchema.properties.localDate
          )
        ],
        responses: {
          "200": {
            description: "Daily totals",
            content: {
              "application/json": {
                schema: DailyNutritionTotalsSchema
              }
            }
          }
        }
      }
    }
  };
}

function trainingPaths(): Record<string, object> {
  const idParameter = schemaParameter(
    "id",
    "path",
    true,
    TrainingIdParamsSchema.properties.id
  );
  const versionIdParameter = schemaParameter(
    "versionId",
    "path",
    true,
    TrainingVersionParamsSchema.properties.versionId
  );
  const response = (schema: object, description: string): object => ({
    description,
    content: { "application/json": { schema } }
  });
  const request = (schema: object): object => ({
    required: true,
    content: { "application/json": { schema } }
  });

  return {
    "/v1/training/catalog/exercises": {
      post: {
        tags: ["training-catalog"],
        summary: "Create an Exercise and its first immutable revision",
        requestBody: request(CreateExerciseSchema),
        responses: {
          "201": response(ExerciseSchema, "Exercise created"),
          "400": response(ErrorResponseSchema, "Invalid request")
        }
      }
    },
    "/v1/training/catalog/exercises/{id}": {
      get: {
        tags: ["training-catalog"],
        summary: "Read an accessible Exercise",
        parameters: [idParameter],
        responses: {
          "200": response(ExerciseSchema, "Exercise found"),
          "404": response(ErrorResponseSchema, "Exercise not found")
        }
      }
    },
    "/v1/training/catalog/exercises/{id}/versions": {
      post: {
        tags: ["training-catalog"],
        summary: "Append and select an immutable Exercise revision",
        parameters: [idParameter],
        requestBody: request(CreateExerciseVersionSchema),
        responses: {
          "200": response(ExerciseSchema, "Exercise revision appended"),
          "409": response(ErrorResponseSchema, "Optimistic-lock conflict")
        }
      }
    },
    "/v1/training/catalog/exercises/{id}/overlay": {
      put: {
        tags: ["training-catalog"],
        summary: "Replace a Person-owned Exercise overlay",
        parameters: [idParameter],
        requestBody: request(UpsertExerciseOverlaySchema),
        responses: {
          "200": response(ExerciseOverlaySchema, "Overlay replaced")
        }
      }
    },
    "/v1/training/programs": {
      post: {
        tags: ["training-programs"],
        summary: "Create a program with its first inactive version",
        requestBody: request(CreateTrainingProgramSchema),
        responses: {
          "201": response(TrainingProgramSchema, "Program created")
        }
      }
    },
    "/v1/training/programs/active": {
      get: {
        tags: ["training-programs"],
        summary: "Read the single explicitly active program",
        responses: {
          "200": response(TrainingProgramSchema, "Active program"),
          "404": response(ErrorResponseSchema, "No active program")
        }
      }
    },
    "/v1/training/programs/{id}": {
      get: {
        tags: ["training-programs"],
        summary: "Read one Person-owned program",
        parameters: [idParameter],
        responses: {
          "200": response(TrainingProgramSchema, "Program found")
        }
      }
    },
    "/v1/training/programs/{id}/versions": {
      post: {
        tags: ["training-programs"],
        summary: "Append one immutable inactive program version",
        parameters: [idParameter],
        requestBody: request(CreateTrainingProgramVersionSchema),
        responses: {
          "200": response(TrainingProgramSchema, "Program version appended")
        }
      }
    },
    "/v1/training/programs/{id}/versions/{versionId}/external-titles": {
      get: {
        tags: ["training-programs"],
        summary: "Read confirmed external activity titles for one program version",
        parameters: [idParameter, versionIdParameter],
        responses: { "200": response(TrustedExternalActivityTitleListSchema, "Trusted titles") }
      }
    },
    "/v1/training/programs/external-title-trust": {
      put: {
        tags: ["training-programs"],
        summary: "Confirm, replace, or revoke one external activity title",
        requestBody: request(SetTrustedExternalActivityTitleSchema),
        responses: {
          "200": response(SetTrustedExternalActivityTitleResultSchema, "Current title authority"),
          "409": response(ErrorResponseSchema, "Title already belongs to another workout")
        }
      }
    },
    "/v1/training/activity-recording-mode": {
      get: {
        tags: ["training-programs"],
        summary: "Read confirmed generic Garmin strength recording mode",
        responses: { "200": response(ActivityRecordingModeSchema, "Current recording mode") }
      },
      put: {
        tags: ["training-programs"],
        summary: "Confirm, replace, or revoke generic Garmin strength recording mode",
        requestBody: request(SetActivityRecordingModeSchema),
        responses: { "200": response(SetActivityRecordingModeResultSchema, "Current recording mode authority") }
      }
    },
    "/v1/training/programs/{id}/versions/{versionId}/activate": {
      post: {
        tags: ["training-programs"],
        summary: "Explicitly activate one program version",
        parameters: [idParameter, versionIdParameter],
        requestBody: request(ActivateTrainingProgramVersionSchema),
        responses: {
          "200": response(TrainingProgramSchema, "Program version activated"),
          "409": response(ErrorResponseSchema, "Optimistic-lock conflict")
        }
      }
    },
    "/v1/training/programs/{id}/progression-candidates/accept": {
      post: {
        tags: ["training-progression"],
        summary: "Accept a still-valid suggestion as an inactive version",
        parameters: [idParameter],
        requestBody: request(AcceptProgressionCandidateSchema),
        responses: {
          "200": response(TrainingProgramSchema, "Draft version created"),
          "409": response(ErrorResponseSchema, "Candidate is stale")
        }
      }
    },
    "/v1/training/session-activity-links/confirm": {
      post: {
        tags: ["training-sessions"],
        summary: "Confirm one exact current WorkoutSession and ExternalActivity pair",
        requestBody: request(ConfirmWorkoutActivityLinkSchema),
        responses: { "200": response(ConfirmWorkoutActivityLinkResultSchema, "Explicit link outcome") }
      }
    },
    "/v1/training/sessions": {
      post: {
        tags: ["training-sessions"],
        summary: "Create an immutable WorkoutSession",
        requestBody: request(CreateWorkoutSessionSchema),
        responses: {
          "200": response(WorkoutSessionSchema, "Existing idempotent session"),
          "201": response(WorkoutSessionSchema, "Session created")
        }
      },
      get: {
        tags: ["training-sessions"],
        summary: "List bounded current WorkoutSessions",
        parameters: [
          schemaParameter(
            "limit",
            "query",
            false,
            ListWorkoutSessionsQuerySchema.properties.limit
          ),
          schemaParameter(
            "localDate",
            "query",
            false,
            ListWorkoutSessionsQuerySchema.properties.localDate
          )
        ],
        responses: {
          "200": response(WorkoutSessionListSchema, "Current sessions")
        }
      }
    },
    "/v1/training/sessions/{id}": {
      get: {
        tags: ["training-sessions"],
        summary: "Read one immutable WorkoutSession",
        parameters: [idParameter],
        responses: {
          "200": response(WorkoutSessionSchema, "Session found")
        }
      }
    },
    "/v1/training/sessions/{id}/corrections": {
      post: {
        tags: ["training-sessions"],
        summary: "Append a full immutable session replacement",
        parameters: [idParameter],
        requestBody: request(CorrectWorkoutSessionSchema),
        responses: {
          "200": response(WorkoutSessionSchema, "Existing correction"),
          "201": response(WorkoutSessionSchema, "Correction appended"),
          "409": response(ErrorResponseSchema, "Session already superseded")
        }
      }
    },
    "/v1/training/sessions/{id}/history": {
      get: {
        tags: ["training-sessions"],
        summary: "Read a complete session correction chain",
        parameters: [idParameter],
        responses: {
          "200": response(WorkoutSessionHistorySchema, "Correction chain")
        }
      }
    },
    "/v1/training/personal-records": {
      get: {
        tags: ["training-projections"],
        summary: "Calculate current strength records",
        responses: {
          "200": response(PersonalRecordListSchema, "Current records")
        }
      }
    },
    "/v1/training/progression-candidates": {
      get: {
        tags: ["training-progression"],
        summary: "Calculate eligible progression suggestions",
        responses: {
          "200": response(
            ProgressionCandidateListSchema,
            "Current progression candidates"
          )
        }
      }
    }
  };
}

function recoveryPaths(): Record<string, object> {
  const idParameter = schemaParameter("id", "path", true, RecoveryIdParamsSchema.properties.id);
  const response = (schema: object, description: string): object => ({
    description,
    content: { "application/json": { schema } }
  });
  const request = (schema: object): object => ({
    required: true,
    content: { "application/json": { schema } }
  });
  return {
    "/v1/recovery/connections": {
      get: {
        tags: ["recovery-consent"],
        summary: "List Person-owned logical device connections",
        responses: { "200": response(RecoveryConnectionListSchema, "Connections") }
      },
      post: {
        tags: ["recovery-consent"],
        summary: "Create a Person-owned logical device connection",
        requestBody: request(CreateRecoveryConnectionSchema),
        responses: { "201": response(RecoveryConnectionSchema, "Connection created") }
      }
    },
    "/v1/recovery/erasure-requests/{id}": {
      get: {
        tags: ["recovery-consent"],
        summary: "Read a connection erasure lifecycle status",
        parameters: [idParameter],
        responses: {
          "200": response(RecoveryErasureRequestSchema, "Erasure request found"),
          "404": response(ErrorResponseSchema, "Erasure request not found")
        }
      }
    },
    "/v1/recovery/connections/{id}/consents": {
      post: {
        tags: ["recovery-consent"],
        summary: "Grant explicit typed device-data consent",
        parameters: [idParameter],
        requestBody: request(GrantRecoveryConsentSchema),
        responses: { "201": response(RecoveryConsentSchema, "Consent granted") }
      }
    },
    "/v1/recovery/consents/{id}/revoke": {
      post: {
        tags: ["recovery-consent"],
        summary: "Revoke future device ingestion",
        parameters: [idParameter],
        requestBody: request(RevokeRecoveryConsentSchema),
        responses: { "200": response(RecoveryConsentSchema, "Consent revoked") }
      }
    },
    "/v1/recovery/observations": {
      post: {
        tags: ["recovery-observations"],
        summary: "Create an immutable typed Recovery observation",
        requestBody: request(CreateRecoveryObservationSchema),
        responses: {
          "200": response(RecoveryObservationSchema, "Existing idempotent observation"),
          "201": response(RecoveryObservationSchema, "Observation created")
        }
      },
      get: {
        tags: ["recovery-observations"],
        summary: "List current Recovery observations",
        parameters: [
          schemaParameter("limit", "query", false, ListRecoveryObservationsQuerySchema.properties.limit),
          schemaParameter("kind", "query", false, ListRecoveryObservationsQuerySchema.properties.kind),
          schemaParameter("metric", "query", false, ListRecoveryObservationsQuerySchema.properties.metric),
          schemaParameter("localDate", "query", false, ListRecoveryObservationsQuerySchema.properties.localDate)
        ],
        responses: { "200": response(RecoveryObservationListSchema, "Current observations") }
      }
    },
    "/v1/recovery/observations/{id}": {
      get: {
        tags: ["recovery-observations"],
        summary: "Read one immutable Recovery observation",
        parameters: [idParameter],
        responses: { "200": response(RecoveryObservationSchema, "Observation found") }
      }
    },
    "/v1/recovery/observations/{id}/corrections": {
      post: {
        tags: ["recovery-observations"],
        summary: "Append a full immutable observation replacement",
        parameters: [idParameter],
        requestBody: request(CorrectRecoveryObservationSchema),
        responses: {
          "200": response(RecoveryObservationSchema, "Existing correction"),
          "201": response(RecoveryObservationSchema, "Correction appended")
        }
      }
    },
    "/v1/recovery/observations/{id}/history": {
      get: {
        tags: ["recovery-observations"],
        summary: "Read the observation correction chain",
        parameters: [idParameter],
        responses: { "200": response(RecoveryObservationHistorySchema, "Correction chain") }
      }
    },
    "/v1/recovery/assessments": {
      post: {
        tags: ["recovery-assessments"],
        summary: "Create a deterministic policy-pinned assessment",
        requestBody: request(CreateRecoveryAssessmentSchema),
        responses: {
          "200": response(RecoveryAssessmentSchema, "Existing idempotent assessment"),
          "201": response(RecoveryAssessmentSchema, "Assessment created")
        }
      },
      get: {
        tags: ["recovery-assessments"],
        summary: "List immutable Recovery assessments",
        parameters: [schemaParameter("limit", "query", false, ListRecoveryAssessmentsQuerySchema.properties.limit)],
        responses: { "200": response(RecoveryAssessmentListSchema, "Assessments") }
      }
    },
    "/v1/recovery/assessments/{id}": {
      get: {
        tags: ["recovery-assessments"],
        summary: "Read one immutable Recovery assessment",
        parameters: [idParameter],
        responses: { "200": response(RecoveryAssessmentSchema, "Assessment found") }
      }
    }
  };
}

function coachingPaths(): Record<string, object> {
  const idParameter = schemaParameter(
    "id",
    "path",
    true,
    CoachingRecommendationIdParamsSchema.properties.id
  );
  const response = (schema: object, description: string): object => ({
    description,
    content: { "application/json": { schema } }
  });
  const request = (schema: object): object => ({
    required: true,
    content: { "application/json": { schema } }
  });
  return {
    "/v1/coaching/recommendations/training-adjustments": {
      post: {
        tags: ["coaching-recommendations"],
        summary: "Evaluate one typed Training adjustment recommendation",
        requestBody: request(CreateTrainingAdjustmentRecommendationSchema),
        responses: {
          "200": response(CoachingRecommendationSchema, "Existing idempotent recommendation"),
          "201": response(CoachingRecommendationSchema, "Recommendation created")
        }
      }
    },
    "/v1/coaching/recommendations": {
      get: {
        tags: ["coaching-recommendations"],
        summary: "List recommendation projections",
        parameters: [
          schemaParameter("limit", "query", false, ListCoachingRecommendationsQuerySchema.properties.limit),
          schemaParameter("state", "query", false, ListCoachingRecommendationsQuerySchema.properties.state)
        ],
        responses: { "200": response(CoachingRecommendationListSchema, "Recommendations") }
      }
    },
    "/v1/coaching/recommendations/{id}": {
      get: {
        tags: ["coaching-recommendations"],
        summary: "Read one recommendation projection",
        parameters: [idParameter],
        responses: { "200": response(CoachingRecommendationSchema, "Recommendation found") }
      }
    },
    "/v1/coaching/recommendations/{id}/history": {
      get: {
        tags: ["coaching-recommendations"],
        summary: "Read immutable recommendation and decision history",
        parameters: [idParameter],
        responses: { "200": response(CoachingRecommendationHistorySchema, "Recommendation history") }
      }
    },
    "/v1/coaching/recommendations/{id}/decisions": {
      post: {
        tags: ["coaching-decisions"],
        summary: "Record one explicit terminal recommendation decision",
        parameters: [idParameter],
        requestBody: request(CreateCoachingRecommendationDecisionSchema),
        responses: {
          "200": response(CoachingRecommendationSchema, "Existing idempotent decision"),
          "201": response(CoachingRecommendationSchema, "Decision recorded"),
          "409": response(ErrorResponseSchema, "Decision conflicts or recommendation expired")
        }
      }
    }
  };
}

function connectedProviderDataPaths(): Record<string, object> {
  return Object.fromEntries([
    ["fitness", ConnectedProviderDateQuerySchema, ConnectedDailyFitnessSummaryListSchema, "Read imported Training day summaries"],
    ["nutrition", ConnectedNutritionDayQuerySchema, ConnectedNutritionDayResultSchema, "Read external intake separately from recorded Meals"],
    ["body-composition", ConnectedProviderDateQuerySchema, BodyCompositionObservationListSchema, "Read imported Physical State composition"]
  ].map(([path, query, output, summary]) => [`/v1/connected-data/${path}`, { get: {
    tags: ["connected-provider-data"], summary,
    parameters: Object.entries((query as typeof ConnectedProviderDateQuerySchema).properties).map(([name, schema]) => schemaParameter(name, "query", path === "nutrition", schema)),
    responses: {
      "200": { description: "Current authorized source facts", content: { "application/json": { schema: output } } },
      "400": { description: "Invalid query", content: { "application/json": { schema: ErrorResponseSchema } } },
      "503": { description: "Source fact storage is unavailable", content: { "application/json": { schema: ErrorResponseSchema } } }
    }
  } }]));
}

function dailyProjectionPaths(): Record<string, object> {
  return {
    "/v1/energy-balance": {
      get: {
        tags: ["daily-projections"],
        summary: "Read the energy balance over seven previous local dates",
        parameters: [
          schemaParameter("localDate", "query", true, DailyProjectionQuerySchema.properties.localDate),
          schemaParameter("timezone", "query", true, DailyProjectionQuerySchema.properties.timezone),
          schemaParameter("incompleteIntakeDates", "query", false, RecentEnergyBalanceQuerySchema.properties.incompleteIntakeDates)
        ],
        responses: {
          "200": { description: "Recent energy balance and weight trend coverage", content: { "application/json": { schema: RecentEnergyBalanceSchema } } }
        }
      }
    },
    "/v1/day-projections": {
      get: {
        tags: ["daily-projections"],
        summary: "Read current facts for a Person-local date",
        parameters: [
          schemaParameter("localDate", "query", true, DailyProjectionQuerySchema.properties.localDate),
          schemaParameter("timezone", "query", true, DailyProjectionQuerySchema.properties.timezone)
        ],
        responses: {
          "200": { description: "Daily projection", content: { "application/json": { schema: DailyProjectionSchema } } },
          "400": { description: "Invalid date or timezone", content: { "application/json": { schema: ErrorResponseSchema } } }
        }
      }
    }
  };
}

function dailyAssessmentPaths(): Record<string, object> {
  return {
    "/v1/daily-assessment/context": {
      get: {
        tags: ["daily-assessment"],
        summary: "Read current facts for an agent-owned daily decision",
        responses: { "200": { description: "Current non-prescriptive context", content: { "application/json": { schema: DailyDecisionContextResultSchema } } } }
      }
    },
    "/v1/daily-assessment": {
      get: {
        tags: ["daily-assessment"],
        summary: "Read the current API-owned daily assessment and next action",
        responses: { "200": { description: "Current deterministic assessment", content: { "application/json": { schema: DailyAssessmentResultSchema } } } }
      }
    },
    "/v1/daily-assessment/preferences": {
      get: {
        tags: ["daily-assessment"],
        summary: "Read Person-owned daily assessment preferences",
        responses: { "200": { description: "Person preferences", content: { "application/json": { schema: PersonPreferencesSchema } } } }
      },
      put: {
        tags: ["daily-assessment"],
        summary: "Replace the Person-owned local timezone",
        requestBody: { required: true, content: { "application/json": { schema: UpdatePersonPreferencesSchema } } },
        responses: { "200": { description: "Updated Person preferences", content: { "application/json": { schema: PersonPreferencesSchema } } } }
      }
    }
  };
}

function dailyContextNotePaths(): Record<string, object> {
  const idParameter = schemaParameter(
    "id",
    "path",
    true,
    DailyContextNoteIdParamsSchema.properties.id
  );
  return {
    "/v1/daily-context-notes": {
      post: {
        tags: ["daily-context-notes"],
        summary: "Create an immutable Person-local context note",
        requestBody: {
          required: true,
          content: { "application/json": { schema: CreateDailyContextNoteSchema } }
        },
        responses: {
          "200": { description: "Existing idempotent note", content: { "application/json": { schema: DailyContextNoteSchema } } },
          "201": { description: "Context note created", content: { "application/json": { schema: DailyContextNoteSchema } } }
        }
      },
      get: {
        tags: ["daily-context-notes"],
        summary: "List current notes for one Person-local date",
        parameters: [
          schemaParameter("localDate", "query", true, ListDailyContextNotesQuerySchema.properties.localDate)
        ],
        responses: {
          "200": { description: "Current context notes", content: { "application/json": { schema: DailyContextNoteListSchema } } }
        }
      }
    },
    "/v1/daily-context-notes/{id}/corrections": {
      post: {
        tags: ["daily-context-notes"],
        summary: "Append an immutable context note correction",
        parameters: [idParameter],
        requestBody: {
          required: true,
          content: { "application/json": { schema: CorrectDailyContextNoteSchema } }
        },
        responses: {
          "200": { description: "Existing idempotent correction", content: { "application/json": { schema: DailyContextNoteSchema } } },
          "201": { description: "Correction created", content: { "application/json": { schema: DailyContextNoteSchema } } }
        }
      }
    },
    "/v1/daily-context-notes/{id}/history": {
      get: {
        tags: ["daily-context-notes"],
        summary: "Read the append-only context note correction chain",
        parameters: [idParameter],
        responses: {
          "200": { description: "Context note history", content: { "application/json": { schema: DailyContextNoteHistorySchema } } }
        }
      }
    }
  };
}

function progressOverviewPaths(): Record<string, object> {
  return {
    "/v1/progress-overview": {
      get: {
        tags: ["progress-overview"],
        summary: "Read a bounded sparse progress overview",
        parameters: [
          schemaParameter("from", "query", true, ProgressOverviewQuerySchema.properties.from),
          schemaParameter("to", "query", true, ProgressOverviewQuerySchema.properties.to),
          schemaParameter("timezone", "query", true, ProgressOverviewQuerySchema.properties.timezone)
        ],
        responses: {
          "200": { description: "Progress overview", content: { "application/json": { schema: ProgressOverviewSchema } } },
          "400": { description: "Invalid or unbounded range", content: { "application/json": { schema: ErrorResponseSchema } } }
        }
      }
    },
    "/v1/progress-data-coverage": {
      get: {
        tags: ["progress-overview"],
        summary: "Read provider-neutral profile data coverage",
        parameters: [
          schemaParameter("localDate", "query", true, ProgressDataCoverageQuerySchema.properties.localDate),
          schemaParameter("timezone", "query", true, ProgressDataCoverageQuerySchema.properties.timezone)
        ],
        responses: {
          "200": { description: "Profile data coverage", content: { "application/json": { schema: ProgressDataCoverageSchema } } },
          "400": { description: "Invalid Person-local context", content: { "application/json": { schema: ErrorResponseSchema } } }
        }
      }
    },
    "/v1/personal-insights": {
      get: {
        tags: ["progress-overview"],
        summary: "Read evidence-gated personal observations over completed days",
        parameters: [
          schemaParameter("localDate", "query", true, PersonalInsightsQuerySchema.properties.localDate),
          schemaParameter("timezone", "query", true, PersonalInsightsQuerySchema.properties.timezone)
        ],
        responses: {
          "200": { description: "Current personal insights", content: { "application/json": { schema: PersonalInsightsResultSchema } } },
          "400": { description: "Invalid Person-local context", content: { "application/json": { schema: ErrorResponseSchema } } }
        }
      }
    }
  };
}

function intakePaths(): Record<string, object> {
  const response = (schema: object, description: string): object => ({
    description,
    content: { "application/json": { schema } }
  });
  const request = (schema: object): object => ({
    required: true,
    content: { "application/json": { schema } }
  });
  const requestId = schemaParameter(
    "id",
    "path",
    true,
    IntakeRequestIdParamsSchema.properties.id
  );
  const itemId = schemaParameter(
    "itemId",
    "path",
    true,
    IntakeItemParamsSchema.properties.itemId
  );
  return {
    "/v1/intake/requests": {
      post: {
        tags: ["intake"],
        summary: "Durably accept one natural-language message",
        requestBody: request(CreateIntakeRequestSchema),
        responses: {
          "202": response(IntakeRequestSchema, "Message queued for parsing")
        }
      }
    },
    "/v1/intake/requests/{id}": {
      get: {
        tags: ["intake"],
        summary: "Read current Intake progress",
        parameters: [requestId],
        responses: {
          "200": response(IntakeRequestSchema, "Current Intake projection"),
          "404": response(ErrorResponseSchema, "Request not found")
        }
      }
    },
    "/v1/intake/requests/{id}/items/{itemId}/clarification": {
      post: {
        tags: ["intake"],
        summary: "Submit one clarification answer",
        parameters: [requestId, itemId],
        requestBody: request(ClarifyIntakeItemSchema),
        responses: {
          "202": response(IntakeRequestSchema, "Clarification queued"),
          "409": response(ErrorResponseSchema, "Item state conflicts")
        }
      }
    },
    "/v1/intake/requests/{id}/items/{itemId}/decision": {
      post: {
        tags: ["intake"],
        summary: "Confirm or reject one parsed item",
        parameters: [requestId, itemId],
        requestBody: request(DecideIntakeItemSchema),
        responses: {
          "202": response(IntakeRequestSchema, "Decision accepted"),
          "409": response(ErrorResponseSchema, "Item state conflicts")
        }
      }
    }
  };
}

/**
 * Builds the public OpenAPI document from the shared runtime schemas.
 *
 * @returns OpenAPI 3.1 document for the current API surface.
 */
export function createOpenApiDocument(): object {
  return {
    openapi: "3.1.0",
    info: {
      title: "Shape of You API",
      description: "Initial modular backend API",
      version: "0.1.0"
    },
    paths: {
      "/health": {
        get: {
          tags: ["system"],
          summary: "Process liveness",
          responses: {
            "200": {
              description: "Process is alive",
              content: {
                "application/json": { schema: HealthResponseSchema }
              }
            }
          }
        }
      },
      "/ready": {
        get: {
          tags: ["system"],
          summary: "PostgreSQL readiness",
          responses: {
            "200": {
              description: "Dependencies are ready",
              content: {
                "application/json": { schema: ReadinessResponseSchema }
              }
            },
            "503": {
              description: "A required dependency is unavailable",
              content: {
                "application/json": { schema: ReadinessResponseSchema }
              }
            }
          }
        }
      },
      "/v1/weight-measurements": {
        post: {
          tags: ["weight-measurements"],
          summary: "Create an immutable weight measurement",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: CreateWeightMeasurementSchema }
            }
          },
          responses: {
            "200": {
              description: "Existing measurement for the dedupe key",
              content: {
                "application/json": { schema: WeightMeasurementSchema }
              }
            },
            "201": {
              description: "Measurement created",
              content: {
                "application/json": { schema: WeightMeasurementSchema }
              }
            },
            "400": {
              description: "Invalid request",
              content: {
                "application/json": { schema: ErrorResponseSchema }
              }
            }
          }
        },
        get: {
          tags: ["weight-measurements"],
          summary: "List weight measurements in stable descending order",
          parameters: [
            schemaParameter(
              "limit",
              "query",
              false,
              ListWeightMeasurementsQuerySchema.properties.limit
            ),
            schemaParameter(
              "cursor",
              "query",
              false,
              ListWeightMeasurementsQuerySchema.properties.cursor
            )
          ],
          responses: {
            "200": {
              description: "One stable page",
              content: {
                "application/json": { schema: WeightMeasurementListSchema }
              }
            },
            "400": {
              description: "Invalid request",
              content: {
                "application/json": { schema: ErrorResponseSchema }
              }
            }
          }
        }
      },
      "/v1/weight-measurements/{id}": {
        get: {
          tags: ["weight-measurements"],
          summary: "Read a weight measurement by id",
          parameters: [
            schemaParameter(
              "id",
              "path",
              true,
              WeightMeasurementIdParamsSchema.properties.id
            )
          ],
          responses: {
            "200": {
              description: "Measurement found",
              content: {
                "application/json": { schema: WeightMeasurementSchema }
              }
            },
            "400": {
              description: "Invalid identifier",
              content: {
                "application/json": { schema: ErrorResponseSchema }
              }
            },
            "404": {
              description: "Measurement not found",
              content: {
                "application/json": { schema: ErrorResponseSchema }
              }
            }
          }
        }
      },
      "/v1/weight-measurements/{id}/corrections": {
        post: {
          tags: ["weight-measurements"],
          summary: "Append an immutable correction",
          parameters: [
            schemaParameter(
              "id",
              "path",
              true,
              WeightMeasurementIdParamsSchema.properties.id
            )
          ],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: CorrectWeightMeasurementSchema
              }
            }
          },
          responses: {
            "200": {
              description: "Existing idempotent correction",
              content: {
                "application/json": { schema: WeightMeasurementSchema }
              }
            },
            "201": {
              description: "Correction appended",
              content: {
                "application/json": { schema: WeightMeasurementSchema }
              }
            },
            "404": {
              description: "Measurement not found",
              content: {
                "application/json": { schema: ErrorResponseSchema }
              }
            },
            "409": {
              description: "Measurement was already superseded",
              content: {
                "application/json": { schema: ErrorResponseSchema }
              }
            }
          }
        }
      },
      "/v1/weight-measurements/{id}/history": {
        get: {
          tags: ["weight-measurements"],
          summary: "Read the complete correction chain",
          parameters: [
            schemaParameter(
              "id",
              "path",
              true,
              WeightMeasurementIdParamsSchema.properties.id
            )
          ],
          responses: {
            "200": {
              description: "Original-to-current correction chain",
              content: {
                "application/json": {
                  schema: WeightMeasurementHistorySchema
                }
              }
            },
            "404": {
              description: "Measurement not found",
              content: {
                "application/json": { schema: ErrorResponseSchema }
              }
            }
          }
        }
      },
      ...bodyMeasurementPaths(),
      ...physicalGoalPaths(),
      ...nutritionCatalogPaths(),
      ...mealPaths(),
      ...trainingPaths(),
      ...recoveryPaths(),
      ...coachingPaths(),
      ...dailyContextNotePaths(),
      ...dailyProjectionPaths(),
      ...connectedProviderDataPaths(),
      ...dailyAssessmentPaths(),
      ...progressOverviewPaths(),
      ...intakePaths(),
      ...integrationPaths()
    }
  };
}
