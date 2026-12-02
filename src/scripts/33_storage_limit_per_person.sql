-- 33_storage_limit_per_person.sql
--
-- Each person may keep 100 MB of files in all.
--
-- The app already holds people to this: it checks before it sends a file and
-- says how much room is left (src/data/plan.ts, uploadFile in
-- src/data/queries.ts). The database holds a looser rule, for an upload that
-- does not come through that check (the app that is live now, an older copy
-- of this one, a request made by hand): once someone keeps 100 MB or more,
-- no new file of theirs is let in. It cannot see how big the new file is, so
-- the file that takes someone over the limit is let in whole.
--
-- What it does not hold: someone who works by hand, with their own sign-in.
-- They can send files and never record them: what is counted is what has a
-- row in public.files, and a file with no row is not counted. Counting
-- everything a person owns in storage would hold that, but it would also
-- count a file left behind when its row could not be written, which they can
-- neither see nor delete, and would then be told they were full. They can
-- also write a larger file over one they keep, or ask for upload links while
-- under the limit and use them afterwards: in both, nothing weighs the file
-- when it arrives. Neither app does either of those.
--
-- How: the storage service asks the database's leave before it stores a
-- file, through the INSERT policies on storage.objects. One more policy is
-- added beside "Users upload into their own class folders" (29). It is
-- RESTRICTIVE, so both must agree: the file goes into one of the person's own
-- class folders AND what they already keep is under the limit.
--
-- What is counted: every file the person has a row for in public.files, at
-- the size the storage service itself recorded for it (and at the size
-- written in the row where that is missing), and never at less than nothing.
--
-- It is asked before the new file's size is known and before its row is
-- written, so someone under the limit can end up over it: by the file being
-- sent, and by any others on their way at the same moment (50 MB each at the
-- most, the storage service's own ceiling for a single file on the free
-- plan). The app that is live now does no check of its own, so there it is
-- one file: 99 MB kept and a 50 MB file make 149 MB, and the next is refused.
-- Two tabs that each read 60 MB kept and each send 30 MB both get in: this
-- rule does not stop that. One tab of the new app sends one file at a time
-- and checks each exactly, so there it is never over at all.
--
-- THIS ALSO APPLIES TO THE APP THAT IS LIVE NOW. Someone at the limit there
-- is told only that the upload failed, with no reason. Nothing anyone already
-- keeps is removed: someone over the limit keeps their files and cannot add
-- more until they are under it.
--
-- Before running it, two things to read (neither changes anything).
--
-- How many people are over 100 MB today:
--
--     SELECT count(*) AS people_over_the_limit
--     FROM (
--       SELECT user_id FROM public.files
--       GROUP BY user_id HAVING sum(size) > 104857600
--     ) over_it;
--
-- And that the role the SQL editor runs as can read both tables from inside
-- the function. All three should be true:
--
--     SELECT r.rolbypassrls,
--            has_table_privilege('postgres', 'storage.objects', 'SELECT'),
--            has_table_privilege('postgres', 'public.files', 'SELECT')
--     FROM pg_roles r WHERE r.rolname = 'postgres';
--
-- After running it, in the SQL editor:
--
--     SELECT public.storage_used();
--
-- answers 0 (nobody is signed in there). An error means the function cannot
-- read a table, and every upload would be refused: take the policy back, as
-- below, before anyone adds a file. Then add a file in the app to see that
-- uploads still work.
--
-- Additive and idempotent: one function and one policy, nothing that exists
-- is changed, and it is safe to run twice. To take it back:
--
--     DROP POLICY IF EXISTS "Stay within the storage limit" ON storage.objects;
--
-- Uploads are then exactly as they were. The function is left behind and
-- does no harm: it tells a signed-in person their own total and nothing
-- else. To remove it as well, after the policy (which depends on it):
--
--     DROP FUNCTION IF EXISTS public.storage_used();
--
-- Signed-in people must keep EXECUTE on the function for as long as the
-- policy stands. A function used in a policy runs as the person uploading,
-- and without it every upload would be refused.
--
-- Written against the scripts in this folder and NOT run anywhere: there is
-- no copy of the database to try it on.

-- What the signed-in person keeps, in bytes. It answers only for the caller.
CREATE OR REPLACE FUNCTION public.storage_used()
RETURNS BIGINT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    SUM(
      -- Never less than nothing: the row is the person's own to write, and
      -- one with a size of minus 100 MB would be room for a hundred more.
      GREATEST(
        COALESCE(
          -- The storage service's own figure, when it is a whole number.
          -- Anything else there is passed over: cast as it stood, it would
          -- raise, and stop every upload this person makes.
          CASE
            WHEN (o.metadata ->> 'size') ~ '^[0-9]{1,18}$'
            THEN (o.metadata ->> 'size')::BIGINT
          END,
          f.size::BIGINT,
          0
        ),
        0
      )
    ),
    0
  )::BIGINT
  FROM public.files f
  LEFT JOIN storage.objects o
    ON o.bucket_id = 'files'
   AND o.name = f.path
  WHERE f.user_id = auth.uid();
$$;

REVOKE EXECUTE ON FUNCTION public.storage_used() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.storage_used() TO authenticated;

-- 104857600 bytes is 100 MB: the figure in src/data/plan.ts. The two are
-- changed together (a test fails if they differ).
DROP POLICY IF EXISTS "Stay within the storage limit" ON storage.objects;
CREATE POLICY "Stay within the storage limit"
ON storage.objects
AS RESTRICTIVE
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id <> 'files'
  OR public.storage_used() < 104857600
);
