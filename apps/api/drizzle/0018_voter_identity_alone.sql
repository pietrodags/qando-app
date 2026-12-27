-- The column `anonymous`, which the schema no longer has, stays because the version of the API
-- before still inserts it while this one starts.
ALTER TABLE "events" DROP CONSTRAINT "events_voter_identity_check";
