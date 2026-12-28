CREATE TABLE "garmin_history_progress" (
	"connection_id" uuid NOT NULL,
	"consent_id" uuid NOT NULL,
	"source" varchar(32) NOT NULL,
	"cursor_before" date NOT NULL,
	"last_attempt_at" timestamp with time zone,
	"attempt_token" uuid,
	CONSTRAINT "garmin_history_pk" PRIMARY KEY("connection_id","source"),
	CONSTRAINT "garmin_history_source_check" CHECK ("garmin_history_progress"."source" in ('summary', 'battery', 'sleep', 'pulse', 'hrv', 'vo2', 'fitness_age', 'activities', 'nutrition', 'weight'))
);
--> statement-breakpoint
ALTER TABLE "garmin_history_progress" ADD CONSTRAINT "garmin_history_connection_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."integration_connections"("id") ON DELETE cascade ON UPDATE no action;