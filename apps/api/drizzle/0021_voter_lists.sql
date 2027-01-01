CREATE TABLE "voter_list_people" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"list_id" uuid NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "voter_lists" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "voter_list_people" ADD CONSTRAINT "voter_list_people_list_id_voter_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."voter_lists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voter_lists" ADD CONSTRAINT "voter_lists_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "voter_list_people_list_id_idx" ON "voter_list_people" USING btree ("list_id");--> statement-breakpoint
CREATE INDEX "voter_lists_owner_id_idx" ON "voter_lists" USING btree ("owner_id");