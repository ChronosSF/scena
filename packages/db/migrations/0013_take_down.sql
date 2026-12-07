ALTER TABLE "pages" ADD COLUMN "taken_down" jsonb;--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "links_checked_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "pages_links_checked_at" ON "pages" USING btree ("links_checked_at" NULLS FIRST,"id") WHERE "pages"."published_revision_id" is not null;--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_taken_down_rule" CHECK ("pages"."taken_down" is null or ("pages"."published_revision_id" is null and "pages"."taken_down"->>'by' in ('check', 'admin')));