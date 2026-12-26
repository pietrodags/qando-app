UPDATE "users" SET "name" = "last"."organizer_name"
FROM (
  SELECT DISTINCT ON ("owner_id") "owner_id", "organizer_name"
  FROM "events"
  ORDER BY "owner_id", "created_at" DESC
) AS "last"
WHERE "last"."owner_id" = "users"."id";--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "organizer_name" DROP NOT NULL;
