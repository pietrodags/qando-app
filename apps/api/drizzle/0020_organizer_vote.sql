ALTER TABLE "participations" ALTER COLUMN "edit_token_hash" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "participations" ADD COLUMN "by_organizer" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "participations_one_by_organizer" ON "participations" USING btree ("event_id") WHERE "participations"."by_organizer";--> statement-breakpoint
ALTER TABLE "participations" ADD CONSTRAINT "participations_reachable" CHECK ("participations"."edit_token_hash" IS NOT NULL OR "participations"."by_organizer");