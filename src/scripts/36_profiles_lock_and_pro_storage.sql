-- 36_profiles_lock_and_pro_storage.sql
-- Two things found by the security audit of 2026-12-02.
--
-- 1) A second lock on profiles.
--    profiles holds is_admin and is_pro. Today the only thing between a
--    signed-in person and "UPDATE profiles SET is_admin = true" is that the
--    table has no UPDATE policy: the right to write every column, those two
--    included, is still granted to the browser's roles (read from the live
--    database: has_column_privilege('authenticated', 'public.profiles',
--    'is_admin', 'UPDATE') is true). One policy added later for a harmless
--    reason ("people can change their own name") would hand every account
--    the admin switch.
--    This takes the right itself away. Nothing in the app writes to profiles
--    from the browser: the row is made by a trigger, and region, admin and
--    Pro are changed through functions that run as the owner. Those are not
--    affected.
--
-- 2) The storage limit follows the plan.
--    Script 33's rule refuses an upload once a person keeps 100 MB, for
--    everyone. An account on Pro is told it has 500 MB and would be refused at
--    100 MB. The rule now asks what this person's limit is.
--
-- Additive and safe to run twice. Run in the Supabase SQL editor as project
-- owner. Written against the scripts in this folder and the live database's
-- catalog, and NOT run anywhere: there is no copy of the database to try it
-- on. After running it, add a file in the app to see that uploads still
-- work, and check in the SQL editor that
--
--     SELECT public.storage_limit();
--
-- answers 104857600 (nobody is signed in there, so the free limit).
--
-- To take it back:
--     GRANT INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
--     and run the policy at the end of script 33 again.

-- 1) Nobody writes to profiles from the browser ------------------------------
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.profiles FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.profiles FROM authenticated;
-- Reading one's own row stays as it is (the SELECT policy of script 23).

-- 2) What this person may keep, in bytes -------------------------------------
-- 104857600 is 100 MB and 524288000 is 500 MB: the figures in
-- src/data/plan.ts (PLAN.storageBytes and PRO_STORAGE_BYTES). It answers
-- only for the caller.
CREATE OR REPLACE FUNCTION public.storage_limit()
RETURNS BIGINT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN COALESCE(
      (SELECT p.is_pro FROM public.profiles p WHERE p.id = auth.uid()),
      false
    )
    THEN 524288000::BIGINT
    ELSE 104857600::BIGINT
  END;
$$;

REVOKE EXECUTE ON FUNCTION public.storage_limit() FROM PUBLIC, anon;
-- A function used in a policy runs as the person uploading: without this,
-- every upload would be refused.
GRANT  EXECUTE ON FUNCTION public.storage_limit() TO authenticated;

DROP POLICY IF EXISTS "Stay within the storage limit" ON storage.objects;
CREATE POLICY "Stay within the storage limit"
ON storage.objects
AS RESTRICTIVE
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id <> 'files'
  OR public.storage_used() < public.storage_limit()
);
