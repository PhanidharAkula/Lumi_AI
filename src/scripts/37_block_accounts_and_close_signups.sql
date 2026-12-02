-- 37_block_accounts_and_close_signups.sql
-- Two of the admin's controls need the database (2026-12-02).
--
-- 1) Block an account (Admin, People).
--    A blocked account keeps everything it has and can still sign in, read
--    and review. Lumi does nothing for it: the app's server reads
--    profiles.is_blocked on every AI call and refuses (api/_ratelimit.ts,
--    stoppedFor), and its uploads are refused here, by the storage limit.
--    An admin cannot be blocked, and nobody can block themselves.
--
-- 2) Close sign-ups (Admin, Controls).
--    While app_settings.signups_open is false, no new account can be made:
--    the row a sign-in would add to auth.users is refused, so Google's
--    sign-in comes back without an account. Everyone who already has one
--    signs in as usual. The sign-in page asks signups_open() first and says
--    so before anyone tries.
--
-- Run in the Supabase SQL editor as project owner, AFTER script 36 (part 3
-- redefines its storage_limit()). Safe to run twice. Nothing is dropped; the
-- live app does not read any of this, and with sign-ups open (the default:
-- there is no row) and nobody blocked, everything works as before.
--
-- Written against the scripts in this folder and NOT run anywhere: there is
-- no copy of the database to try it on. After running it:
--     SELECT public.signups_open();          -- true
--     SELECT public.storage_limit();         -- 104857600
-- then sign in to the app and add a file, to see that uploads still work.
--
-- To take it back:
--     DROP TRIGGER IF EXISTS refuse_new_accounts_while_closed ON auth.users;
--     and run part 2 of script 36 again (storage_limit without the block).
-- The column and functions can stay: nothing reads them then.

-- 1) The column ------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_blocked BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.profiles.is_blocked IS
  'True while an admin has turned Lumi off for this account (admin_set_user_blocked).';

-- 2) Who is blocked, for the Admin screen -----------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_blocked_users()
RETURNS TABLE(user_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT COALESCE(
    (SELECT p.is_admin FROM public.profiles p WHERE p.id = auth.uid()),
    false
  ) THEN
    RAISE EXCEPTION 'Access denied. Admin privileges required.';
  END IF;

  RETURN QUERY
  SELECT p.id FROM public.profiles p WHERE p.is_blocked = true;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_get_blocked_users() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.admin_get_blocked_users() TO authenticated;

-- 3) Block an account, or unblock it ----------------------------------------
CREATE OR REPLACE FUNCTION public.admin_set_user_blocked(
  target_user_id uuid,
  make_blocked boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  updated_count integer;
BEGIN
  IF NOT COALESCE(
    (SELECT p.is_admin FROM public.profiles p WHERE p.id = auth.uid()),
    false
  ) THEN
    RAISE EXCEPTION 'Access denied. Admin privileges required.';
  END IF;

  IF target_user_id = auth.uid() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'self');
  END IF;
  IF COALESCE(make_blocked, false) AND COALESCE(
    (SELECT p.is_admin FROM public.profiles p WHERE p.id = target_user_id),
    false
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'admin');
  END IF;

  UPDATE public.profiles
  SET is_blocked = COALESCE(make_blocked, false)
  WHERE id = target_user_id;
  GET DIAGNOSTICS updated_count = ROW_COUNT;

  IF updated_count = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'no_such_user');
  END IF;
  RETURN jsonb_build_object('ok', true, 'is_blocked', COALESCE(make_blocked, false));
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_set_user_blocked(uuid, boolean) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.admin_set_user_blocked(uuid, boolean) TO authenticated;

-- 4) A blocked account adds no files ------------------------------------------
-- Script 36's limit, with nothing for a blocked account. The policy of
-- script 36 ("Stay within the storage limit") asks this function, so it
-- needs no change.
CREATE OR REPLACE FUNCTION public.storage_limit()
RETURNS BIGINT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN COALESCE(
      (SELECT p.is_blocked FROM public.profiles p WHERE p.id = auth.uid()),
      false
    )
    THEN 0::BIGINT
    WHEN COALESCE(
      (SELECT p.is_pro FROM public.profiles p WHERE p.id = auth.uid()),
      false
    )
    THEN 524288000::BIGINT
    ELSE 104857600::BIGINT
  END;
$$;

REVOKE EXECUTE ON FUNCTION public.storage_limit() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.storage_limit() TO authenticated;

-- 5) Whether new accounts can be made ---------------------------------------
-- Asked by the sign-in page before anyone is signed in, so anon may call it.
-- It says only open or closed. Open when the setting was never written.
CREATE OR REPLACE FUNCTION public.signups_open()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (SELECT s.value = 'false'::jsonb
       FROM public.app_settings s
      WHERE s.key = 'signups_open') IS NOT TRUE,
    true
  );
$$;

REVOKE EXECUTE ON FUNCTION public.signups_open() FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.signups_open() TO anon, authenticated;

-- 6) Refuse a new account while sign-ups are closed ---------------------------
CREATE OR REPLACE FUNCTION public.refuse_new_account_while_closed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.signups_open() THEN
    -- The sign-in service turns this into "Database error saving new user"
    -- on the way back to the app, which AuthRedirect reads as sign-ups
    -- being closed (it asks signups_open() to be sure).
    RAISE EXCEPTION 'Lumi is not taking new accounts.';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.refuse_new_account_while_closed() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS refuse_new_accounts_while_closed ON auth.users;
CREATE TRIGGER refuse_new_accounts_while_closed
BEFORE INSERT ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.refuse_new_account_while_closed();
