-- `events` before `event_voters`, as a vote takes them (see `0022_event_voters.sql`).
ALTER TABLE "events" ADD COLUMN "voter_list_id" uuid;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_voter_list_whole" CHECK (("events"."voter_list_name" IS NULL) = ("events"."voter_list_id" IS NULL));--> statement-breakpoint
ALTER TABLE "event_voters" ADD COLUMN "link_sent" boolean DEFAULT false NOT NULL;
