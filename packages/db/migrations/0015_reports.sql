CREATE TYPE "public"."report_closing" AS ENUM('taken-down', 'dismissed');--> statement-breakpoint
CREATE TYPE "public"."report_reason" AS ENUM('phishing', 'impersonation', 'illegal', 'other');--> statement-breakpoint
CREATE TABLE "reports" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "reports_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"page_id" uuid NOT NULL,
	"reason" "report_reason" NOT NULL,
	"text" text NOT NULL,
	"email" text,
	"reported_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_as" "report_closing",
	CONSTRAINT "reports_text_rule" CHECK (char_length("reports"."text") <= 1000),
	CONSTRAINT "reports_email_rule" CHECK ("reports"."email" is null or char_length("reports"."email") between 3 and 254),
	CONSTRAINT "reports_closed_rule" CHECK (("reports"."closed_at" is null) = ("reports"."closed_as" is null) and ("reports"."closed_at" is null or "reports"."email" is null))
);
--> statement-breakpoint
ALTER TABLE "reports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reports_open" ON "reports" USING btree ("page_id") WHERE "reports"."closed_at" is null;--> statement-breakpoint
CREATE INDEX "reports_reported_at" ON "reports" USING btree ("reported_at");