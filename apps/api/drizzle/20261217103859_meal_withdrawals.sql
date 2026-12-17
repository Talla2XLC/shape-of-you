CREATE TABLE "meal_withdrawals" (
	"meal_id" uuid PRIMARY KEY NOT NULL,
	"person_id" uuid NOT NULL,
	"reason" varchar(512) NOT NULL,
	"dedupe_key" varchar(256) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "meal_withdrawals" ADD CONSTRAINT "meal_withdrawals_person_id_persons_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."persons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_withdrawals" ADD CONSTRAINT "meal_withdrawals_meal_person_fk" FOREIGN KEY ("meal_id","person_id") REFERENCES "public"."meals"("id","person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "meal_withdrawals_person_dedupe_uq" ON "meal_withdrawals" USING btree ("person_id","dedupe_key");