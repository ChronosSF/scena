CREATE TABLE "handles_held" (
	"handle" "citext" PRIMARY KEY NOT NULL,
	"held_until" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "handles_held" ENABLE ROW LEVEL SECURITY;