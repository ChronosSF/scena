CREATE TABLE "domains" (
	"hostname" text PRIMARY KEY NOT NULL,
	"page_id" uuid,
	"cloudflare_id" text,
	"status" text,
	"ssl_status" text,
	"checked_at" timestamp with time zone,
	"connected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"live_since" timestamp with time zone,
	"disconnect_at" timestamp with time zone,
	"held_until" timestamp with time zone,
	CONSTRAINT "domains_page_hostname" UNIQUE("page_id","hostname"),
	CONSTRAINT "domains_hostname_rule" CHECK ("domains"."hostname" ~ '^[a-z0-9][a-z0-9.-]{0,252}$'),
	CONSTRAINT "domains_held_rule" CHECK ("domains"."held_until" is not null or ("domains"."page_id" is not null and "domains"."cloudflare_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "domains" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "domain" text;--> statement-breakpoint
ALTER TABLE "domains" ADD CONSTRAINT "domains_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_domain_fk" FOREIGN KEY ("id","domain") REFERENCES "public"."domains"("page_id","hostname") ON DELETE no action ON UPDATE no action;