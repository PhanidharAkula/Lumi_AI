-- 32_admin_get_activity_stats.sql
--
-- Admin-only: per-person study activity, for the admin Overview's activation
-- funnel ("signed up -> made cards -> reviewed -> came back") and the People
-- table's "last active" column.
--
-- admin_get_user_stats() only knows about classes and files. That is enough to
-- see who stalled before adding material, but not whether the people who did
-- add material ever studied or returned, which is the question that matters
-- for retention.
--
-- Read-only, additive and idempotent. Run 31_create_study_days_table.sql first
-- (this reads public.study_days). The admin page works without this function
-- and shows the shorter funnel until it exists.

CREATE OR REPLACE FUNCTION public.admin_get_activity_stats()
RETURNS TABLE(
  user_id uuid,
  decks_count integer,
  cards_reviewed integer,
  tests_count integer,
  chats_count integer,
  study_days integer,
  last_active_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.is_admin IS TRUE
  ) THEN
    RAISE EXCEPTION 'Access denied. Admin privileges required.';
  END IF;

  RETURN QUERY
  SELECT
    u.id,
    (SELECT count(*)::int FROM public.flashcard_history d WHERE d.user_id = u.id),
    (SELECT count(*)::int FROM public.flashcard_srs s
      WHERE s.user_id = u.id AND s.last_reviewed_at IS NOT NULL),
    (SELECT count(*)::int FROM public.quiz_history q WHERE q.user_id = u.id),
    (SELECT count(*)::int FROM public.conversations c WHERE c.user_id = u.id),
    (SELECT count(*)::int FROM public.study_days sd WHERE sd.user_id = u.id),
    GREATEST(
      (SELECT max(s.last_reviewed_at) FROM public.flashcard_srs s WHERE s.user_id = u.id),
      (SELECT max(q.created_at) FROM public.quiz_history q WHERE q.user_id = u.id),
      (SELECT max(c.updated_at) FROM public.conversations c WHERE c.user_id = u.id),
      (SELECT max(d.created_at) FROM public.flashcard_history d WHERE d.user_id = u.id)
    )
  FROM auth.users u;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_get_activity_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_activity_stats() TO authenticated;

COMMENT ON FUNCTION public.admin_get_activity_stats() IS
'Admin-only: per-user counts of card sets, reviewed cards, tests, chats and study days, plus the last activity time. Bypasses RLS; checks profiles.is_admin.';
