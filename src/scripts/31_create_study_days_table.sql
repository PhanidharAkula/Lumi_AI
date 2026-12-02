-- 31_create_study_days_table.sql
--
-- An append-only log of the days each person studied (one row per person per
-- day, with a running count of cards reviewed that day).
--
-- Why: flashcard_srs keeps only each card's LATEST review. When the same cards
-- are reviewed on consecutive days, the earlier day's trace is overwritten, so
-- a streak derived from those rows shrinks as people keep studying. This table
-- records the day itself, so streaks and the activity view stay correct.
--
-- Additive and idempotent: creates one new table, touches nothing that exists.
-- The app works before this is run (it keeps the log on the device) and starts
-- using the table automatically once it exists.

CREATE TABLE IF NOT EXISTS public.study_days (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  day DATE NOT NULL,
  reviews INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, day)
);

ALTER TABLE public.study_days ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own study days" ON public.study_days;
CREATE POLICY "Users manage own study days"
  ON public.study_days
  FOR ALL
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.study_days TO authenticated;
