-- 34_pro_users.sql
-- Pro accounts. A person is on Pro when profiles.is_pro is true. For now an
-- admin sets it by hand from the Admin screen; when subscriptions exist, the
-- payment webhook sets the same column and nothing else has to change.
--
-- What Pro unlocks is decided in the app's server code (api/), which reads
-- this column with the person's own sign-in: a larger weekly limit, "Take
-- more care", listening to answers, more storage.
--
-- A person cannot set it for themselves: UPDATE on profiles is not granted
-- to signed-in users (see 23_security_hardening.sql), and the function below
-- checks that the caller is an admin.
--
-- Nothing existing is dropped or changed, so the app that is live today
-- carries on as it is. Safe to run twice.
-- Run in the Supabase SQL editor as project owner.

-- 1) The column ------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_pro BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.profiles.is_pro IS
  'True while the account is on Pro. Set by an admin (admin_set_user_pro) or, later, by the subscription webhook.';

-- 2) Who is on Pro, for the Admin screen -----------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_pro_users()
RETURNS TABLE(user_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  is_admin_user boolean;
BEGIN
  SELECT p.is_admin INTO is_admin_user
  FROM public.profiles p
  WHERE p.id = auth.uid();

  IF NOT COALESCE(is_admin_user, false) THEN
    RAISE EXCEPTION 'Access denied. Admin privileges required.';
  END IF;

  RETURN QUERY
  SELECT p.id FROM public.profiles p WHERE p.is_pro = true;
END;
$$;

-- 3) Put an account on Pro, or take it off ---------------------------------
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
  updated_count integer;
BEGIN
  SELECT p.is_admin INTO is_admin_user
  FROM public.profiles p
  WHERE p.id = auth.uid();

  IF NOT COALESCE(is_admin_user, false) THEN
    RAISE EXCEPTION 'Access denied. Admin privileges required.';
  END IF;

  -- An admin may put their own account on Pro: that is how it is tried out.
  UPDATE public.profiles
  SET is_pro = COALESCE(make_pro, false)
  WHERE id = target_user_id;
  GET DIAGNOSTICS updated_count = ROW_COUNT;

  IF updated_count = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'no_such_user');
  END IF;
  RETURN jsonb_build_object('ok', true, 'is_pro', COALESCE(make_pro, false));
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_get_pro_users()             FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_set_user_pro(uuid, boolean) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.admin_get_pro_users()             TO authenticated;
GRANT  EXECUTE ON FUNCTION public.admin_set_user_pro(uuid, boolean) TO authenticated;
