ALTER TABLE "page_revisions" ADD COLUMN "work" integer;--> statement-breakpoint
-- NOT VALID, written by hand after drizzle-kit wrote the rest: the check holds for every row
-- written from now on, and is not run over the rows already there. No row can be filled in later
-- (0009), and every row written before this one is a publish of its own, whose work is read as its
-- own number (revisions.ts). docs/adr/0011-page-revisions.md
ALTER TABLE "page_revisions" ADD CONSTRAINT "page_revisions_work_rule" CHECK ("page_revisions"."work" is not null and "page_revisions"."work" between 1 and "page_revisions"."number") NOT VALID;
