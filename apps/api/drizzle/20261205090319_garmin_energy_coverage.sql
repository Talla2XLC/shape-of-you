ALTER TABLE "connected_daily_fitness" ADD COLUMN "energy_observed_through" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "connected_daily_fitness" ADD COLUMN "energy_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "connected_daily_fitness" ADD COLUMN "energy_observed_through_local" varchar(23);
