-- Before the update: a vote that came between it and the changes of the table would hold what they
-- wait for while it waits for the row, and PostgreSQL would end one of the two.
LOCK TABLE "events" IN ACCESS EXCLUSIVE MODE;--> statement-breakpoint
UPDATE "events" SET "voter_identity" = CASE WHEN "anonymous" THEN 'anonymous' ELSE 'named' END::"voter_identity"
WHERE "voter_identity" IS NULL;--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "voter_identity" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "anonymous" DROP NOT NULL;
