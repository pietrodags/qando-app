CREATE TYPE "public"."voter_identity" AS ENUM('anonymous', 'named', 'verified');--> statement-breakpoint
CREATE TABLE "email_proofs" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"event_id" uuid NOT NULL,
	"email_fingerprint" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "voter_identity" "voter_identity";--> statement-breakpoint
ALTER TABLE "participations" ADD COLUMN "email_fingerprint" text;--> statement-breakpoint
ALTER TABLE "email_proofs" ADD CONSTRAINT "email_proofs_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "email_proofs_event_email_idx" ON "email_proofs" USING btree ("event_id","email_fingerprint");--> statement-breakpoint
ALTER TABLE "participations" ADD CONSTRAINT "participations_event_email_unique" UNIQUE("event_id","email_fingerprint");--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_voter_identity_check" CHECK (("events"."voter_identity" = 'anonymous') = "events"."anonymous");