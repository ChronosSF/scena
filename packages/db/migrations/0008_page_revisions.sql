CREATE TABLE "page_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"page_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"scene_id" text NOT NULL,
	"scene_version" text NOT NULL,
	"document" jsonb NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_by" uuid NOT NULL,
	CONSTRAINT "page_revisions_page_number" UNIQUE("page_id","number"),
	CONSTRAINT "page_revisions_page_id" UNIQUE("page_id","id"),
	CONSTRAINT "page_revisions_number_rule" CHECK ("page_revisions"."number" >= 1)
);
--> statement-breakpoint
ALTER TABLE "page_revisions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "published_revision_id" uuid;--> statement-breakpoint
ALTER TABLE "page_revisions" ADD CONSTRAINT "page_revisions_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_published_revision_fk" FOREIGN KEY ("id","published_revision_id") REFERENCES "public"."page_revisions"("page_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_published_rule" CHECK (("pages"."status" = 'published') = ("pages"."published_revision_id" is not null));