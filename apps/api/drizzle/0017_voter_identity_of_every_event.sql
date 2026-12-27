UPDATE "events" SET "voter_identity" = CASE WHEN "anonymous" THEN 'anonymous' ELSE 'named' END::"voter_identity"
WHERE "voter_identity" IS NULL;--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "voter_identity" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "events" DROP CONSTRAINT "events_voter_identity_check";--> statement-breakpoint
-- The column stays because the version of the API before still inserts it while this one starts.
ALTER TABLE "events" ALTER COLUMN "anonymous" DROP NOT NULL;
