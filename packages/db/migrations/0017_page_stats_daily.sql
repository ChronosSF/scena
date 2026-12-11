CREATE TABLE "page_stats_daily" (
	"page_id" uuid NOT NULL,
	"day" date NOT NULL,
	"slot_id" text NOT NULL,
	"device" text NOT NULL,
	"referrer_host" text NOT NULL,
	"count" bigint NOT NULL,
	CONSTRAINT "page_stats_daily_pkey" PRIMARY KEY("page_id","day","slot_id","device","referrer_host"),
	CONSTRAINT "page_stats_daily_count_rule" CHECK ("page_stats_daily"."count" >= 1),
	CONSTRAINT "page_stats_daily_click_rule" CHECK ("page_stats_daily"."slot_id" = '' or ("page_stats_daily"."device" = '' and "page_stats_daily"."referrer_host" = ''))
);
--> statement-breakpoint
ALTER TABLE "page_stats_daily" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "page_stats_days" (
	"day" date PRIMARY KEY NOT NULL,
	"counted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "page_stats_days" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "page_stats_daily" ADD CONSTRAINT "page_stats_daily_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;