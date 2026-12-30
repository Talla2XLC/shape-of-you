CREATE TABLE "account_checks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"session_id" uuid,
	"purpose" text NOT NULL,
	"address" text,
	"proof" "bytea" NOT NULL,
	"revision" integer NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"verified" boolean DEFAULT false NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "account_logout_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"subject" uuid NOT NULL,
	"sid" text NOT NULL,
	"client_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "account_rate_limits" (
	"bucket" "bytea" PRIMARY KEY NOT NULL,
	"attempts" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "totp_recovery_sessions" ALTER COLUMN "totp_credential_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "identity_accounts" ADD COLUMN "recovery_email" text;--> statement-breakpoint
ALTER TABLE "identity_accounts" ADD COLUMN "language_revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "identity_accounts" ADD COLUMN "recovery_revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "oauth_sessions" ADD COLUMN "device" text;--> statement-breakpoint
ALTER TABLE "totp_recovery_sessions" ADD COLUMN "verified_email" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "account_checks" ADD CONSTRAINT "account_checks_account_id_identity_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."identity_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_checks" ADD CONSTRAINT "account_checks_session_id_oauth_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."oauth_sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_checks_owner_idx" ON "account_checks" USING btree ("account_id");--> statement-breakpoint
ALTER TABLE "identity_accounts" ADD CONSTRAINT "account_recovery_email_unique" UNIQUE("recovery_email");--> statement-breakpoint
CREATE FUNCTION soy_enqueue_logout() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO account_logout_events (id, subject, sid, client_id)
  SELECT gen_random_uuid(), NEW.account_id, NEW.provider_uid, client_id
  FROM oauth_session_authorizations WHERE session_id = NEW.id;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER enqueue_browser_logout AFTER UPDATE OF revoked_at ON oauth_sessions
FOR EACH ROW WHEN (OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL)
EXECUTE FUNCTION soy_enqueue_logout();
