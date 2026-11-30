CREATE TYPE "public"."activation_step" AS ENUM('opened', 'changed', 'signed-in', 'published');--> statement-breakpoint
CREATE TABLE "activation_steps" (
	"visitor" uuid NOT NULL,
	"step" "activation_step" NOT NULL,
	"user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "activation_steps_pkey" PRIMARY KEY("visitor","step")
);
--> statement-breakpoint
ALTER TABLE "activation_steps" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "activation_steps" ADD CONSTRAINT "activation_steps_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activation_steps_step_created_at" ON "activation_steps" USING btree ("step","created_at");--> statement-breakpoint
CREATE INDEX "activation_steps_user_id" ON "activation_steps" USING btree ("user_id");