-- `events` before `participations`, as a vote takes them: one on its way would hold the first and
-- wait for the second while this waits for the first, and PostgreSQL would end one of the two.
ALTER TABLE "events" ADD COLUMN "voter_list_name" text;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_voter_list_named" CHECK ("events"."voter_list_name" IS NULL OR "events"."voter_identity" = 'named');--> statement-breakpoint
CREATE TABLE "event_voters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "event_voters_event_id_id_unique" UNIQUE("event_id","id")
);
--> statement-breakpoint
ALTER TABLE "event_voters" ADD CONSTRAINT "event_voters_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "participations" DROP CONSTRAINT "participations_reachable";--> statement-breakpoint
ALTER TABLE "participations" ADD COLUMN "voter_id" uuid;--> statement-breakpoint
ALTER TABLE "participations" ADD CONSTRAINT "participations_voter_id_unique" UNIQUE("voter_id");--> statement-breakpoint
ALTER TABLE "participations" ADD CONSTRAINT "participations_voter_same_event_fk" FOREIGN KEY ("voter_id","event_id") REFERENCES "public"."event_voters"("id","event_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "participations" ADD CONSTRAINT "participations_reachable" CHECK ("participations"."edit_token_hash" IS NOT NULL OR "participations"."by_organizer" OR "participations"."voter_id" IS NOT NULL);
