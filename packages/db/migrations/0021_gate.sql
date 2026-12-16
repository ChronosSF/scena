CREATE TYPE "public"."question_answer" AS ENUM('very', 'somewhat', 'not');--> statement-breakpoint
CREATE TABLE "questions" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"key_sha256" text NOT NULL,
	"sent_at" timestamp with time zone,
	"answer" "question_answer",
	"answered_at" timestamp with time zone,
	CONSTRAINT "questions_key_unique" UNIQUE("key_sha256"),
	CONSTRAINT "questions_key_rule" CHECK ("questions"."key_sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "questions_answer_rule" CHECK (("questions"."answer" is null) = ("questions"."answered_at" is null))
);
--> statement-breakpoint
ALTER TABLE "questions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "waiting_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;