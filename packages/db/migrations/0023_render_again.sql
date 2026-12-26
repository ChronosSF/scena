CREATE TABLE "replaced_files" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"replaced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "replaced_files" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "page_revisions" ADD COLUMN "card" uuid;--> statement-breakpoint
ALTER TABLE "replaced_files" ADD CONSTRAINT "replaced_files_revision_id_page_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."page_revisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_revisions" ADD CONSTRAINT "page_revisions_card_fk" FOREIGN KEY ("page_id","card") REFERENCES "public"."page_revisions"("page_id","id") ON DELETE no action ON UPDATE no action;