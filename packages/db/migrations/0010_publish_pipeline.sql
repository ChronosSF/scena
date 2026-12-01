CREATE TABLE "publish_attempts" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "publish_attempts_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" uuid NOT NULL,
	"attempted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "publish_attempts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "page_revisions" ADD COLUMN "html_sha256" text;--> statement-breakpoint
ALTER TABLE "publish_attempts" ADD CONSTRAINT "publish_attempts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "publish_attempts_user_id_at" ON "publish_attempts" USING btree ("user_id","attempted_at");--> statement-breakpoint
-- NOT VALID, written by hand after drizzle-kit wrote the rest: the check holds for every row
-- written from now on, and is not run over the rows already there. No row can be filled in
-- later (0009), and the revisions a development machine published before the pipeline existed
-- have no HTML; production has none of those. docs/adr/0014-publish-pipeline.md
ALTER TABLE "page_revisions" ADD CONSTRAINT "page_revisions_html_rule" CHECK ("page_revisions"."html_sha256" is not null and "page_revisions"."html_sha256" ~ '^[0-9a-f]{64}$') NOT VALID;
