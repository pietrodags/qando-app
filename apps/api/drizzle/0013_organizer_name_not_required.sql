-- Only an event created since the deployment of the migration before, which read the older ones, and
-- since its account's last update: an API that named the event alone created it.
UPDATE "users" SET "name" = "last"."organizer_name"
FROM (
  SELECT DISTINCT ON ("owner_id") "owner_id", "organizer_name", "created_at"
  FROM "events"
  ORDER BY "owner_id", "created_at" DESC
) AS "last"
WHERE "last"."owner_id" = "users"."id" AND "last"."created_at" > "users"."updated_at"
  AND "last"."created_at" > '2026-12-26 15:26:00+00';--> statement-breakpoint
-- The column stays because the version of the API before still inserts it while this one starts.
ALTER TABLE "events" ALTER COLUMN "organizer_name" DROP NOT NULL;
