-- Written by hand (drizzle-kit generate --custom): drizzle-kit does not write triggers.
-- A page's revisions are what it showed at its address each time it was published, and are never
-- changed: no row of page_revisions is updated, and none is removed while its page exists. A row
-- goes only with its page (the foreign key's cascade, as when an account is deleted), which the
-- delete tells by the page no longer being there. Emptying the table is refused too. This holds
-- for every role, the tables' owner included, which row-level security does not limit.
-- docs/adr/0011-page-revisions.md
CREATE FUNCTION public.page_revisions_immutable() RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- the page is gone already: this is its revisions going with it
    IF NOT EXISTS (SELECT 1 FROM public.pages WHERE id = OLD.page_id) THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'a page revision is never changed or removed (%), only removed with its page', lower(TG_OP)
    USING ERRCODE = 'restrict_violation';
END
$$;--> statement-breakpoint
CREATE TRIGGER page_revisions_immutable BEFORE UPDATE OR DELETE ON public.page_revisions
  FOR EACH ROW EXECUTE FUNCTION public.page_revisions_immutable();--> statement-breakpoint
CREATE TRIGGER page_revisions_not_emptied BEFORE TRUNCATE ON public.page_revisions
  FOR EACH STATEMENT EXECUTE FUNCTION public.page_revisions_immutable();
