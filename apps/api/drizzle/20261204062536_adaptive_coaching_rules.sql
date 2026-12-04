CREATE TABLE "adaptive_coaching_rules" (
	"person_id" uuid PRIMARY KEY NOT NULL,
	"revision" integer NOT NULL,
	"mode" text NOT NULL,
	"strength_sessions_min" integer NOT NULL,
	"strength_sessions_max" integer NOT NULL,
	"moderate_aerobic_minutes_target" integer NOT NULL,
	"gradual_aerobic_build" boolean NOT NULL,
	"preserve_program" boolean NOT NULL,
	CONSTRAINT "adaptive_coaching_rules_revision_check" CHECK ("adaptive_coaching_rules"."revision" > 0),
	CONSTRAINT "adaptive_coaching_rules_mode_check" CHECK ("adaptive_coaching_rules"."mode" = 'adaptive'),
	CONSTRAINT "adaptive_coaching_rules_strength_check" CHECK ("adaptive_coaching_rules"."strength_sessions_min" >= 0 AND "adaptive_coaching_rules"."strength_sessions_max" >= "adaptive_coaching_rules"."strength_sessions_min"),
	CONSTRAINT "adaptive_coaching_rules_aerobic_check" CHECK ("adaptive_coaching_rules"."moderate_aerobic_minutes_target" >= 0)
);
--> statement-breakpoint
ALTER TABLE "adaptive_coaching_rules" ADD CONSTRAINT "adaptive_coaching_rules_person_id_persons_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."persons"("id") ON DELETE no action ON UPDATE no action;