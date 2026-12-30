CREATE TABLE "browser_logins" (
	"digest" text PRIMARY KEY NOT NULL,
	"csrf_digest" text NOT NULL,
	"issuer" text NOT NULL,
	"client" text NOT NULL,
	"subject" text NOT NULL,
	"sid" text NOT NULL,
	"person_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"closing" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "browser_logout_receipts" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "journal_revisions" (
	"person_id" uuid PRIMARY KEY NOT NULL,
	"revision" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "browser_logins" ADD CONSTRAINT "browser_logins_person_id_persons_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."persons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "browser_logins_sid_idx" ON "browser_logins" USING btree ("sid");--> statement-breakpoint
CREATE INDEX "browser_logins_expiry_idx" ON "browser_logins" USING btree ("expires_at");--> statement-breakpoint
CREATE FUNCTION soy_mark_journal_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO journal_revisions (person_id, revision)
  VALUES (COALESCE(NEW.person_id, OLD.person_id), gen_random_uuid())
  ON CONFLICT (person_id) DO UPDATE SET revision = EXCLUDED.revision;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
DO $$
DECLARE
  source_table text;
BEGIN
  FOREACH source_table IN ARRAY ARRAY[
    'weight_measurements','meals','meal_withdrawals','workout_sessions',
    'body_measurement_sessions','body_composition_observations','daily_context_notes',
    'connected_daily_fitness','connected_nutrition_days','integration_activity_facts',
    'integration_connections','recovery_observations','recovery_erasure_requests',
    'recovery_connections','training_programs','training_program_versions','physical_goals',
    'physical_goal_versions','coaching_settings_journal','coaching_daily_recommendation_feedback'
  ] LOOP
    EXECUTE format('CREATE TRIGGER journal_changed AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION soy_mark_journal_changed()', source_table);
  END LOOP;
END;
$$;
