CREATE TYPE "public"."onboarding_email" AS ENUM('welcome', 'reminder-1', 'reminder-2', 'live');--> statement-breakpoint
CREATE TABLE "onboarding_emails" (
	"user_id" uuid NOT NULL,
	"kind" "onboarding_email" NOT NULL,
	"key_sha256" text,
	"claimed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "onboarding_emails_user_id_kind_pk" PRIMARY KEY("user_id","kind"),
	CONSTRAINT "onboarding_emails_key_unique" UNIQUE("key_sha256"),
	CONSTRAINT "onboarding_emails_key_rule" CHECK (("onboarding_emails"."key_sha256" is not null and "onboarding_emails"."key_sha256" ~ '^[0-9a-f]{64}$') = ("onboarding_emails"."kind" in ('reminder-1', 'reminder-2')))
);
--> statement-breakpoint
ALTER TABLE "onboarding_emails" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "emails_stopped_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "onboarding_emails" ADD CONSTRAINT "onboarding_emails_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;