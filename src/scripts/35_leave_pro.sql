-- 35_leave_pro.sql
-- 1) Lets a person take their OWN account off Pro (the "Go back to Free"
--    button on the plans page). It can only ever switch Pro off, and only
--    for the caller: getting on Pro still takes an admin
--    (admin_set_user_pro, script 34) or, later, a subscription.
-- 2) Thirty days to trim. Someone who leaves Pro while keeping more than the
--    free plan holds (100 MB) is given a date thirty days on, kept in
--    profiles.trim_by. The app shows it and asks them to delete down to the
--    limit by then. Nothing here deletes anything: the date is information.
--    Going back on Pro clears it.
--
-- admin_set_user_pro is replaced with a version that sets and clears the
-- same date, so it does not matter which way an account leaves Pro. Nothing
-- else that exists is changed. Safe to run twice.
-- Run in the Supabase SQL editor as project owner.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS trim_by TIMESTAMPTZ;

COMMENT ON COLUMN public.profiles.trim_by IS
  'Set when an account leaves Pro while keeping more than the free plan holds: the date by which it is asked to be under the limit. NULL otherwise.';

-- What one person keeps, in bytes, as the app adds it up.
CREATE OR REPLACE FUNCTION public.kept_bytes(target uuid)
RETURNS bigint
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(SUM(GREATEST(COALESCE(f.size, 0), 0)), 0)::bigint
  FROM public.files f
  WHERE f.user_id = target;
$$;
REVOKE EXECUTE ON FUNCTION public.kept_bytes(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.leave_pro()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  me uuid := auth.uid();
  by_when timestamptz;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Not signed in.';
  END IF;
  -- 104857600 bytes is the free plan's 100 MB (PLAN.storageBytes in the app).
  IF public.kept_bytes(me) > 104857600 THEN
    by_when := now() + interval '30 days';
  END IF;
  UPDATE public.profiles
  SET is_pro = false, trim_by = by_when
  WHERE id = me AND is_pro = true;
  RETURN jsonb_build_object('ok', true, 'is_pro', false, 'trim_by', by_when);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.leave_pro() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.leave_pro() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_user_pro(
  target_user_id uuid,
  make_pro boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  is_admin_user boolean;
  was_pro boolean;
  by_when timestamptz;
  updated_count integer;
BEGIN
  SELECT p.is_admin INTO is_admin_user
  FROM public.profiles p
  WHERE p.id = auth.uid();

  IF NOT COALESCE(is_admin_user, false) THEN
    RAISE EXCEPTION 'Access denied. Admin privileges required.';
  END IF;

  SELECT p.is_pro INTO was_pro FROM public.profiles p WHERE p.id = target_user_id;

  -- Taken off Pro while keeping more than the free plan holds: thirty days.
  IF NOT COALESCE(make_pro, false)
     AND COALESCE(was_pro, false)
     AND public.kept_bytes(target_user_id) > 104857600 THEN
    by_when := now() + interval '30 days';
  END IF;

  UPDATE public.profiles
  SET is_pro = COALESCE(make_pro, false),
      -- On Pro: no date. Off it: the new date, or the one already running.
      trim_by = CASE
        WHEN COALESCE(make_pro, false) THEN NULL
        WHEN COALESCE(was_pro, false) THEN by_when
        ELSE trim_by
      END
  WHERE id = target_user_id;
  GET DIAGNOSTICS updated_count = ROW_COUNT;

  IF updated_count = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'no_such_user');
  END IF;
  RETURN jsonb_build_object('ok', true, 'is_pro', COALESCE(make_pro, false));
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_set_user_pro(uuid, boolean) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.admin_set_user_pro(uuid, boolean) TO authenticated;
