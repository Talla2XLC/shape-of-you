CREATE TABLE "coaching_settings_journal" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"changed" boolean NOT NULL,
	"source" text NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"before" jsonb,
	"after" jsonb NOT NULL,
	"idempotency_key" varchar(128),
	"edits" jsonb,
	CONSTRAINT "coach_settings_journal_person_key" UNIQUE("person_id","idempotency_key"),
	CONSTRAINT "coach_settings_journal_source" CHECK ((
    "coaching_settings_journal"."source" = 'mcp' AND "coaching_settings_journal"."idempotency_key" IS NOT NULL AND "coaching_settings_journal"."edits" IS NOT NULL AND "coaching_settings_journal"."before" IS NOT NULL
  ) OR (
    "coaching_settings_journal"."source" IN ('migration', 'legacy_mcp') AND "coaching_settings_journal"."changed" AND "coaching_settings_journal"."idempotency_key" IS NULL AND "coaching_settings_journal"."edits" IS NULL
    AND ("coaching_settings_journal"."before" IS NULL) = ("coaching_settings_journal"."source" = 'migration')
  ))
);
--> statement-breakpoint
ALTER TABLE "adaptive_coaching_rules" ALTER COLUMN "mode" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "adaptive_coaching_rules" ALTER COLUMN "strength_sessions_min" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "adaptive_coaching_rules" ALTER COLUMN "strength_sessions_max" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "adaptive_coaching_rules" ALTER COLUMN "moderate_aerobic_minutes_target" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "adaptive_coaching_rules" ALTER COLUMN "gradual_aerobic_build" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "adaptive_coaching_rules" ALTER COLUMN "preserve_program" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "adaptive_coaching_rules" ADD COLUMN "preferences" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "coaching_settings_journal" ADD CONSTRAINT "coach_settings_journal_profile_fk" FOREIGN KEY ("person_id") REFERENCES "public"."adaptive_coaching_rules"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "coach_settings_journal_effective_rev" ON "coaching_settings_journal" USING btree ("person_id","revision") WHERE "coaching_settings_journal"."changed";--> statement-breakpoint
ALTER TABLE "adaptive_coaching_rules" ADD CONSTRAINT "adaptive_coaching_rules_complete_block" CHECK (num_nonnulls("adaptive_coaching_rules"."mode", "adaptive_coaching_rules"."strength_sessions_min",
    "adaptive_coaching_rules"."strength_sessions_max", "adaptive_coaching_rules"."moderate_aerobic_minutes_target", "adaptive_coaching_rules"."gradual_aerobic_build",
    "adaptive_coaching_rules"."preserve_program") IN (0, 6));--> statement-breakpoint
ALTER TABLE "adaptive_coaching_rules" ADD CONSTRAINT "adaptive_coaching_preferences_object" CHECK (jsonb_typeof("adaptive_coaching_rules"."preferences") = 'object');--> statement-breakpoint
INSERT INTO "coaching_settings_journal" ("person_id", "revision", "changed", "source", "recorded_at", "after")
SELECT "person_id", "revision", true, 'migration', statement_timestamp(),
  jsonb_build_object(
    'revision', "revision",
    'adaptiveRules', jsonb_build_object(
      'mode', "mode",
      'strengthSessionsMin', "strength_sessions_min",
      'strengthSessionsMax', "strength_sessions_max",
      'moderateAerobicMinutesTarget', "moderate_aerobic_minutes_target",
      'gradualAerobicBuild', "gradual_aerobic_build",
      'preserveProgram', "preserve_program"
    ),
    'preferences', "preferences"
  )
FROM "adaptive_coaching_rules";
--> statement-breakpoint
CREATE FUNCTION "require_coach_settings_journal"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "coaching_settings_journal"
    WHERE "person_id" = NEW."person_id" AND "revision" = NEW."revision" AND "changed"
  ) THEN
    RAISE EXCEPTION 'Coaching settings revision has no journal entry'
      USING ERRCODE = '23514', CONSTRAINT = 'coach_settings_revision_has_journal';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "coach_settings_revision_has_journal"
AFTER INSERT OR UPDATE OF "revision" ON "adaptive_coaching_rules"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
EXECUTE FUNCTION "require_coach_settings_journal"();
