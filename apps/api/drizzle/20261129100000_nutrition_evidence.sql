CREATE TYPE "public"."nutrition_calories_source" AS ENUM('declared', 'estimated', 'calculated');
--> statement-breakpoint
CREATE TYPE "public"."nutrition_carbs_basis" AS ENUM('available', 'total_including_fiber', 'available_with_polyols');
--> statement-breakpoint
ALTER TABLE "meal_items" ADD COLUMN "fiber_g" numeric(12, 3);
--> statement-breakpoint
ALTER TABLE "meal_items" ADD COLUMN "alcohol_g" numeric(12, 3);
--> statement-breakpoint
ALTER TABLE "meal_items" ADD COLUMN "carbs_basis" "nutrition_carbs_basis";
--> statement-breakpoint
ALTER TABLE "meal_items" ADD COLUMN "calories_source" "nutrition_calories_source";
--> statement-breakpoint
ALTER TABLE "nutrition_food_versions" ADD COLUMN "fiber_g" numeric(12, 3);
--> statement-breakpoint
ALTER TABLE "nutrition_food_versions" ADD COLUMN "alcohol_g" numeric(12, 3);
--> statement-breakpoint
ALTER TABLE "nutrition_food_versions" ADD COLUMN "carbs_basis" "nutrition_carbs_basis";
--> statement-breakpoint
ALTER TABLE "nutrition_food_versions" ADD COLUMN "calories_source" "nutrition_calories_source";
--> statement-breakpoint
ALTER TABLE "nutrition_ingredient_versions" ADD COLUMN "fiber_g" numeric(12, 3);
--> statement-breakpoint
ALTER TABLE "nutrition_ingredient_versions" ADD COLUMN "alcohol_g" numeric(12, 3);
--> statement-breakpoint
ALTER TABLE "nutrition_ingredient_versions" ADD COLUMN "carbs_basis" "nutrition_carbs_basis";
--> statement-breakpoint
ALTER TABLE "nutrition_ingredient_versions" ADD COLUMN "calories_source" "nutrition_calories_source";
--> statement-breakpoint
ALTER TABLE "persons" ADD COLUMN "fiber_target_g" numeric(8, 3);
--> statement-breakpoint
ALTER TABLE "meal_items" ADD CONSTRAINT "meal_item_extra_nutrient_range" CHECK ("meal_items"."fiber_g" BETWEEN 0 AND 10000 AND "meal_items"."alcohol_g" BETWEEN 0 AND 10000);
--> statement-breakpoint
ALTER TABLE "nutrition_food_versions" ADD CONSTRAINT "food_version_extra_nutrient_range" CHECK ("nutrition_food_versions"."fiber_g" BETWEEN 0 AND 10000 AND "nutrition_food_versions"."alcohol_g" BETWEEN 0 AND 10000);
--> statement-breakpoint
ALTER TABLE "nutrition_ingredient_versions" ADD CONSTRAINT "ingredient_version_extra_nutrient_range" CHECK ("nutrition_ingredient_versions"."fiber_g" BETWEEN 0 AND 10000 AND "nutrition_ingredient_versions"."alcohol_g" BETWEEN 0 AND 10000);
--> statement-breakpoint
ALTER TABLE "persons" ADD CONSTRAINT "persons_fiber_target_range" CHECK ("persons"."fiber_target_g" > 0 AND "persons"."fiber_target_g" <= 1000);
