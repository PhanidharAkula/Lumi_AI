/**
 * Everything the screens read and write, as cached queries and mutations.
 *
 * Reads are shared across screens (one cache). Writes update the cache first
 * and roll back if the server says no, so the interface responds at once.
 */
import { useEffect, useMemo, useState } from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { readStoredSession, supabase } from "@shared/lib/supabaseClient";
import { useAuth } from "./auth";
import {
  buildCards,
  computeStreak,
  dayKey,
  summarize,
  summarizeByClass,
  type Scheduled,
  type StudyCard,
} from "./memory";
import {
  limitNow,
  MAX_UPLOAD_BYTES,
  noRoom,
  noRoomFor,
  overTheLimit,
  weighs,
} from "./plan";
import { settingsQuery } from "./settings";
import { readLocalStudyDays, useStudyLog } from "./studyLog";
import { forgetUpload, rememberUpload } from "./uploads";
import type {
  Card,
  ClassRow,
  DeckRow,
  FileRow,
  QuizData,
  QuizRow,
  QuizScore,
  SrsRow,
} from "./types";

export const keys = {
  classes: (uid: string | null) => ["classes", uid] as const,
  files: (uid: string | null) => ["files", uid] as const,
  decks: (uid: string | null) => ["decks", uid] as const,
  srs: (uid: string | null) => ["srs", uid] as const,
  quizzes: (uid: string | null) => ["quizzes", uid] as const,
  chatDays: (uid: string | null) => ["chat-days", uid] as const,
};

/** A clock that ticks once a minute and when the tab regains focus, so "due"
 *  and "fading" stay true while the app sits open. */
export function useNow(everyMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const id = window.setInterval(tick, everyMs);
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [everyMs]);
  return now;
}

/**
 * The database reports success for an update or delete that matched no rows
 * (the row is already gone, or an access rule hid it). An optimistic write
 * would then leave the screen showing a change that never happened. Writes
 * that should touch exactly one row ask for it back and fail if it isn't
 * there, so the usual rollback runs.
 */
function mustAffect(rows: unknown[] | null | undefined): void {
  if (!rows || rows.length === 0) throw new Error("No row was changed.");
}

/* ── Reads ───────────────────────────────────────────────────────────────── */

/* The three that every study screen is built from are described apart from
   the hooks that use them, so that they can also be asked for ahead of time
   (see `warmStudy`). */

const classesQuery = (userId: string | null) => ({
  queryKey: keys.classes(userId),
  enabled: !!userId,
  queryFn: async (): Promise<ClassRow[]> => {
    const { data, error } = await supabase
      .from("classes")
      .select("*")
      .eq("user_id", userId!)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as ClassRow[];
  },
});

const decksQuery = (userId: string | null) => ({
  queryKey: keys.decks(userId),
  enabled: !!userId,
  queryFn: async (): Promise<DeckRow[]> => {
    const { data, error } = await supabase
      .from("flashcard_history")
      .select(
        "id, class_id, user_id, cards, num_cards, card_style, source_files, created_at"
      )
      .eq("user_id", userId!)
      .order("created_at", { ascending: true });
    if (error) throw error;
    return (data ?? []) as unknown as DeckRow[];
  },
});

const srsQuery = (userId: string | null) => ({
  queryKey: keys.srs(userId),
  enabled: !!userId,
  queryFn: async (): Promise<SrsRow[]> => {
    const { data, error } = await supabase
      .from("flashcard_srs")
      .select(
        "deck_id, card_index, ease, interval_days, repetitions, due_at, last_reviewed_at"
      )
      .eq("user_id", userId!);
    if (error) throw error;
    return (data ?? []) as SrsRow[];
  },
});

/**
 * Start reading what the first screen is built from, before that screen is
 * there to ask. Signing in uses it: the classes, cards and schedule are on
 * their way while the last of the sign-in is still being settled, and Today
 * opens with them instead of with a spinner. Nothing is read twice: the
 * screen finds the answer, or the request still in flight, in the cache.
 */
export function warmStudy(client: QueryClient, userId: string): void {
  void client.prefetchQuery(classesQuery(userId));
  void client.prefetchQuery(decksQuery(userId));
  void client.prefetchQuery(srsQuery(userId));
}

export function useClasses() {
  const { userId } = useAuth();
  return useQuery(classesQuery(userId));
}

export function useFiles() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: keys.files(userId),
    enabled: !!userId,
    queryFn: async (): Promise<FileRow[]> => {
      const { data, error } = await supabase
        .from("files")
        .select("*")
        .eq("user_id", userId!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as FileRow[];
    },
  });
}

/**
 * What this person's files weigh together, out of what they may keep. Null
 * until the files have been read: "nothing used" is not something to say of
 * a list that has not arrived.
 */
export function useStorage(): { used: number; limit: number } | null {
  const files = useFiles();
  // The limit is the plan's, and the plan is learnt after the files: read
  // again when it is.
  const { isPro } = useAuth();
  const limit = useMemo(() => limitNow(), [isPro]); // eslint-disable-line react-hooks/exhaustive-deps
  return useMemo(
    () => (files.data ? { used: weighs(files.data), limit } : null),
    [files.data, limit]
  );
}

export function useDecks() {
  const { userId } = useAuth();
  return useQuery(decksQuery(userId));
}

export function useSrs() {
  const { userId } = useAuth();
  return useQuery(srsQuery(userId));
}

export function useQuizzes() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: keys.quizzes(userId),
    enabled: !!userId,
    queryFn: async (): Promise<QuizRow[]> => {
      const { data, error } = await supabase
        .from("quiz_history")
        .select(
          "id, class_id, user_id, quiz_data, user_answers, score, created_at"
        )
        .eq("user_id", userId!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as QuizRow[];
    },
  });
}

/** Days on which the person talked to Lumi (counts as studying). */
function useChatDays() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: keys.chatDays(userId),
    enabled: !!userId,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await supabase
        .from("conversations")
        .select("created_at, updated_at")
        .eq("user_id", userId!);
      if (error) throw error;
      const days = new Set<string>();
      for (const r of data ?? []) {
        if (r.created_at) days.add(dayKey(r.created_at));
        if (r.updated_at) days.add(dayKey(r.updated_at));
      }
      return [...days];
    },
  });
}

/** The settings an admin controls for everyone. Already in the cache by the
 *  time a screen asks (the app reads them as it opens), and remembered from
 *  the last visit before that. `data` is undefined only on a browser that
 *  has never read them, until the first answer arrives. */
export function useAppSettings() {
  const { userId, demo } = useAuth();
  return useQuery(settingsQuery(!demo && !!userId));
}

/** The admin's announcement, if there is one (see Admin, Controls). */
export function useAnnouncement(): { data: string } {
  return { data: useAppSettings().data?.announcement ?? "" };
}

/* ── The study view: cards, per-class memory, streak ─────────────────────── */

/** The query failed and there is no earlier copy of its data to show. */
const unread = (query: { isError: boolean; data: unknown }) =>
  query.isError && query.data === undefined;

export function useStudy() {
  const classes = useClasses();
  const decks = useDecks();
  const srs = useSrs();
  const now = useNow();

  const cards = useMemo(
    () => buildCards(decks.data ?? [], srs.data ?? [], now),
    [decks.data, srs.data, now]
  );
  const byClass = useMemo(() => summarizeByClass(cards), [cards]);
  const overall = useMemo(() => summarize(cards), [cards]);

  return {
    classes: classes.data ?? [],
    decks: decks.data ?? [],
    cards,
    byClass,
    overall,
    now,
    /** True until the first load of everything Today needs has finished. */
    loading: classes.isPending || decks.isPending || srs.isPending,
    /**
     * Some part of this could not be read at all: the classes, the cards or
     * their schedule. What is on hand is then not the whole picture, and a
     * screen must say so and offer to try again: drawn from the part that
     * did arrive, a class looked as if it had no cards and a review as if
     * nothing were due. (A refresh that fails while an earlier copy is on
     * hand is not this: the earlier copy is shown.)
     */
    error: unread(classes) || unread(decks) || unread(srs),
    refetch: () => {
      void classes.refetch();
      void decks.refetch();
      void srs.refetch();
    },
  };
}

/** Every day with study activity, and the streak those days make. */
export function useActivity() {
  const { userId } = useAuth();
  const srs = useSrs();
  const decks = useDecks();
  const quizzes = useQuizzes();
  const chatDays = useChatDays();
  const log = useStudyLog();
  // The days come from several places. If the tests or the chats could not
  // be read at all, the count is short by an unknown number of days, and a
  // screen should not state a streak from it: a run of twelve days made of
  // chats was drawn as "No streak yet" when that one read failed. (The
  // cards and their schedule failing is a failed screen already, see
  // useStudy; the study log is allowed to be missing.)
  const unsure = unread(quizzes) || unread(chatDays);

  return useMemo(() => {
    const days = new Set<string>();
    for (const r of srs.data ?? [])
      if (r.last_reviewed_at) days.add(dayKey(r.last_reviewed_at));
    for (const d of decks.data ?? [])
      if (d.created_at) days.add(dayKey(d.created_at));
    for (const q of quizzes.data ?? [])
      if (q.created_at) days.add(dayKey(q.created_at));
    for (const d of chatDays.data ?? []) days.add(d);
    for (const d of log.data ?? []) days.add(d);
    for (const d of readLocalStudyDays(userId)) days.add(d);
    return { days, streak: computeStreak(days), unsure };
  }, [
    srs.data,
    decks.data,
    quizzes.data,
    chatDays.data,
    log.data,
    userId,
    unsure,
  ]);
}

/* ── Classes ─────────────────────────────────────────────────────────────── */

export function useCreateClass() {
  const qc = useQueryClient();
  const { userId } = useAuth();
  return useMutation({
    mutationFn: async (input: {
      name: string;
      description?: string | null;
    }) => {
      const { data, error } = await supabase
        .from("classes")
        .insert({
          name: input.name.trim(),
          description: input.description?.trim() || null,
          user_id: userId!,
        })
        .select()
        .single();
      if (error) throw error;
      return data as ClassRow;
    },
    onSuccess: (row) => {
      qc.setQueryData<ClassRow[]>(keys.classes(userId), (prev = []) => [
        row,
        ...prev.filter((c) => c.id !== row.id),
      ]);
    },
  });
}

export function useRenameClass() {
  const qc = useQueryClient();
  const { userId } = useAuth();
  return useMutation({
    mutationFn: async (input: {
      id: string;
      name: string;
      description: string | null;
    }) => {
      const { data, error } = await supabase
        .from("classes")
        .update({ name: input.name, description: input.description })
        .eq("id", input.id)
        .select("id");
      if (error) throw error;
      mustAffect(data);
    },
    onMutate: async (input) => {
      await qc.cancelQueries({ queryKey: keys.classes(userId) });
      const previous = qc.getQueryData<ClassRow[]>(keys.classes(userId));
      qc.setQueryData<ClassRow[]>(keys.classes(userId), (prev = []) =>
        prev.map((c) =>
          c.id === input.id
            ? { ...c, name: input.name, description: input.description }
            : c
        )
      );
      return { previous };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.previous) qc.setQueryData(keys.classes(userId), ctx.previous);
      // Then ask the server what is true, in case the two disagree.
      void qc.invalidateQueries({ queryKey: keys.classes(userId) });
    },
  });
}

export function useDeleteClass() {
  const qc = useQueryClient();
  const { userId } = useAuth();
  return useMutation({
    mutationFn: async (classId: string) => {
      // Stored files first, then the rows that don't cascade, then the class.
      // Cards, tests and chats about the class cascade.
      const removeFiles = async () => {
        const { data: files, error: filesError } = await supabase
          .from("files")
          .select("id, path")
          .eq("class_id", classId);
        if (filesError) throw filesError;
        await removeStored((files ?? []).map((f) => f.path));
        if ((files ?? []).length) {
          const { error } = await supabase
            .from("files")
            .delete()
            .eq("class_id", classId);
          if (error) throw error;
        }
      };
      // The notes have nothing to do with the files, so they go at the same
      // time and not one request later.
      await Promise.all([
        removeFiles(),
        supabase.from("notes").delete().eq("class_id", classId),
      ]);
      const { data, error } = await supabase
        .from("classes")
        .delete()
        .eq("id", classId)
        .select("id");
      if (error) throw error;
      mustAffect(data);
    },
    onMutate: async (classId) => {
      await qc.cancelQueries({ queryKey: keys.classes(userId) });
      const previous = qc.getQueryData<ClassRow[]>(keys.classes(userId));
      qc.setQueryData<ClassRow[]>(keys.classes(userId), (prev = []) =>
        prev.filter((c) => c.id !== classId)
      );
      return { previous };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.previous) qc.setQueryData(keys.classes(userId), ctx.previous);
      // Then ask the server what is true, in case the two disagree.
      void qc.invalidateQueries({ queryKey: keys.classes(userId) });
    },
    onSettled: () => {
      for (const key of [keys.files, keys.decks, keys.srs, keys.quizzes])
        void qc.invalidateQueries({ queryKey: key(userId) });
    },
  });
}

/* ── Files ───────────────────────────────────────────────────────────────── */

/**
 * Remove stored files, before their rows are deleted. The order matters: the
 * storage rule lets a person remove a file only while a row of theirs points
 * at it, so once the row is gone the file can never be removed from the app
 * and would sit in storage for good. A failed removal therefore stops the
 * delete (the rows are still there, so trying again works). A file that is
 * already gone is not an error.
 */
export async function removeStored(
  paths: (string | null | undefined)[]
): Promise<void> {
  const real = paths.filter((p): p is string => !!p);
  if (!real.length) return;
  const { error } = await supabase.storage.from("files").remove(real);
  if (error) throw error;
}

/**
 * The upload this tab is in the middle of, if any. One goes at a time: each
 * reads what the person keeps before it is let in, and that reading is only
 * right once the upload before it has its row. Two lots of files dropped a
 * moment apart each read 60 MB kept, each added 30, and 120 MB of 100 went
 * in. A second tab or another device is not held by this, and the database's
 * own rule (src/scripts/33_storage_limit_per_person.sql) does not hold it
 * either: it refuses a new file only once 100 MB is already kept. What stops
 * the file after that is the reading of what is kept, before each one.
 */
let sending: Promise<unknown> = Promise.resolve();

/**
 * An upload's turn came and the person who asked for it is no longer the
 * one signed in. Whoever was waiting for it stops without a word: there is
 * nobody to tell. Sent anyway, it went under whoever had signed in next,
 * was refused, and was reported to them by the first person's file names.
 */
export class NotTheirs extends Error {}

/** Is this person still the one signed in? From the session this browser
 *  holds, which asks nothing of the server: the SDK's own answer is "nobody"
 *  whenever a sign-in could not be renewed just now, and a person on a poor
 *  connection would have had their files stopped without a word. */
const stillTheirs = (userId: string) =>
  readStoredSession()?.user?.id === userId;

/** Upload one file into a class and record it. Throws with a readable
 *  message on failure. */
export function uploadFile(
  userId: string,
  classId: string,
  file: File
): Promise<FileRow> {
  // Turned away at once, without waiting its turn: nothing about what is
  // kept can change this answer.
  if (file.size > MAX_UPLOAD_BYTES) {
    return Promise.reject(new Error(overTheLimit(file.name)));
  }
  const sent = sending
    .then(() => {
      // It waited its turn, and the person can have signed out meanwhile.
      if (!stillTheirs(userId)) throw new NotTheirs();
      return send(userId, classId, file);
    })
    // Nor is the one that was going up when they left reported to whoever
    // is here now.
    .catch((err: unknown) => {
      throw stillTheirs(userId) ? err : new NotTheirs();
    });
  // One that fails does not hold up the next.
  sending = sent.catch(() => {});
  return sent;
}

async function send(
  userId: string,
  classId: string,
  file: File
): Promise<FileRow> {
  // Each person has so much room in all (see plan.ts). What they keep is
  // read now, not taken from what a screen last showed: another tab, or
  // their phone, may have added to it since. Checked before anything is
  // sent, so a file there is no room for costs nothing to be told about.
  // The largest first: the database hands back a thousand rows at most, and
  // with the heaviest thousand in hand what is left out cannot weigh much.
  const { data: kept, error: keptError } = await supabase
    .from("files")
    .select("size")
    .eq("user_id", userId)
    .order("size", { ascending: false });
  if (keptError) throw new Error(`Couldn't upload "${file.name}".`);
  const used = weighs(kept ?? []);
  if (noRoom(used, file.size)) throw new Error(noRoomFor(file.name, used));
  // Storage keys must be plain ASCII; the display name is stored as typed.
  const safe =
    file.name
      .replace(/[^a-zA-Z0-9._-]+/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_+|_+$/g, "") || "file";
  const path = `${classId}/${Date.now()}-${safe}`;

  const { error: uploadError } = await supabase.storage
    .from("files")
    .upload(path, file);
  if (uploadError) throw new Error(`Couldn't upload "${file.name}".`);

  const { data, error } = await supabase
    .from("files")
    .insert({
      name: file.name,
      size: file.size,
      type: file.type || "application/octet-stream",
      path,
      class_id: classId,
      user_id: userId,
    })
    .select()
    .single();
  if (error || !data) {
    // The row may have been written and only its answer lost (the
    // connection went, or the time ran out). Look before removing anything:
    // the stored file may only be removed by someone a row points at, so
    // removing it succeeded in exactly that case, and left a row with no
    // file behind it that could not be opened and still counted in full.
    const { data: written, error: unsure } = await supabase
      .from("files")
      .select()
      .eq("path", path)
      .maybeSingle();
    if (written) {
      rememberUpload(written.id, file);
      return written as FileRow;
    }
    // No row, for certain: the file has nothing pointing at it. Best
    // effort (the storage rule usually refuses this, which is why the row
    // is written straight after the upload). Not when the look itself got
    // no answer: then nothing is known, and nothing is removed.
    if (!unsure) await supabase.storage.from("files").remove([path]);
    throw new Error(`Couldn't save "${file.name}".`);
  }
  // Making cards from it next can read this copy instead of downloading it.
  rememberUpload(data.id, file);
  return data as FileRow;
}

export function useAddFileToCache() {
  const qc = useQueryClient();
  const { userId } = useAuth();
  return (row: FileRow) =>
    qc.setQueryData<FileRow[]>(keys.files(userId), (prev = []) => [
      row,
      ...prev.filter((f) => f.id !== row.id),
    ]);
}

export function useDeleteFile() {
  const qc = useQueryClient();
  const { userId } = useAuth();
  return useMutation({
    mutationFn: async (file: FileRow) => {
      forgetUpload(file.id);
      await removeStored([file.path]);
      const { data, error } = await supabase
        .from("files")
        .delete()
        .eq("id", file.id)
        .select("id");
      if (error) throw error;
      mustAffect(data);
    },
    onMutate: async (file) => {
      await qc.cancelQueries({ queryKey: keys.files(userId) });
      const previous = qc.getQueryData<FileRow[]>(keys.files(userId));
      qc.setQueryData<FileRow[]>(keys.files(userId), (prev = []) =>
        prev.filter((f) => f.id !== file.id)
      );
      return { previous };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.previous) qc.setQueryData(keys.files(userId), ctx.previous);
      // Then ask the server what is true, in case the two disagree.
      void qc.invalidateQueries({ queryKey: keys.files(userId) });
    },
  });
}

/* ── Cards ───────────────────────────────────────────────────────────────── */

export function useCreateDeck() {
  const qc = useQueryClient();
  const { userId } = useAuth();
  return useMutation({
    mutationFn: async (input: {
      classId: string;
      cards: Card[];
      sources: string[];
      style?: string;
    }) => {
      const { data, error } = await supabase
        .from("flashcard_history")
        .insert({
          user_id: userId!,
          class_id: input.classId,
          cards: input.cards as never,
          num_cards: input.cards.length,
          card_style: input.style ?? "qa",
          source_files: input.sources,
        })
        .select(
          "id, class_id, user_id, cards, num_cards, card_style, source_files, created_at"
        )
        .single();
      if (error) throw error;
      return data as unknown as DeckRow;
    },
    onSuccess: (row) => {
      qc.setQueryData<DeckRow[]>(keys.decks(userId), (prev = []) => [
        ...prev.filter((d) => d.id !== row.id),
        row,
      ]);
    },
  });
}

/** Replace a set's cards (editing one, or soft-deleting one). */
export function useSaveDeckCards() {
  const qc = useQueryClient();
  const { userId } = useAuth();
  return useMutation({
    mutationFn: async (input: { deckId: string; cards: Card[] }) => {
      const { data, error } = await supabase
        .from("flashcard_history")
        .update({ cards: input.cards as never, num_cards: input.cards.length })
        .eq("id", input.deckId)
        .select("id");
      if (error) throw error;
      mustAffect(data);
    },
    onMutate: async (input) => {
      await qc.cancelQueries({ queryKey: keys.decks(userId) });
      const previous = qc.getQueryData<DeckRow[]>(keys.decks(userId));
      qc.setQueryData<DeckRow[]>(keys.decks(userId), (prev = []) =>
        prev.map((d) =>
          d.id === input.deckId ? { ...d, cards: input.cards } : d
        )
      );
      return { previous };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.previous) qc.setQueryData(keys.decks(userId), ctx.previous);
      // Then ask the server what is true, in case the two disagree.
      void qc.invalidateQueries({ queryKey: keys.decks(userId) });
    },
  });
}

export function useDeleteDeck() {
  const qc = useQueryClient();
  const { userId } = useAuth();
  return useMutation({
    mutationFn: async (deckId: string) => {
      const { data, error } = await supabase
        .from("flashcard_history")
        .delete()
        .eq("id", deckId)
        .select("id");
      if (error) throw error;
      mustAffect(data);
    },
    onMutate: async (deckId) => {
      await qc.cancelQueries({ queryKey: keys.decks(userId) });
      const previous = qc.getQueryData<DeckRow[]>(keys.decks(userId));
      qc.setQueryData<DeckRow[]>(keys.decks(userId), (prev = []) =>
        prev.filter((d) => d.id !== deckId)
      );
      return { previous };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.previous) qc.setQueryData(keys.decks(userId), ctx.previous);
      // Then ask the server what is true, in case the two disagree.
      void qc.invalidateQueries({ queryKey: keys.decks(userId) });
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: keys.srs(userId) }),
  });
}

/* ── Reviews ─────────────────────────────────────────────────────────────── */

/**
 * Save one review. The new schedule is computed by the caller and written to
 * the cache before the request goes out, so the next card is never held up by
 * the network. A failed save puts the old schedule back and rejects.
 */
export function useRecordReview() {
  const qc = useQueryClient();
  const { userId } = useAuth();
  return useMutation({
    mutationFn: async ({
      card,
      next,
    }: {
      card: StudyCard;
      next: Scheduled;
    }) => {
      const { error } = await supabase.from("flashcard_srs").upsert(
        {
          user_id: userId!,
          deck_id: card.deckId,
          card_index: card.index,
          ...next,
        },
        { onConflict: "deck_id,card_index" }
      );
      if (error) throw error;
    },
    onMutate: async ({ card, next }) => {
      await qc.cancelQueries({ queryKey: keys.srs(userId) });
      const previous = qc.getQueryData<SrsRow[]>(keys.srs(userId));
      qc.setQueryData<SrsRow[]>(keys.srs(userId), (prev = []) => [
        ...prev.filter(
          (r) => !(r.deck_id === card.deckId && r.card_index === card.index)
        ),
        { deck_id: card.deckId, card_index: card.index, ...next },
      ]);
      return { previous };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.previous) qc.setQueryData(keys.srs(userId), ctx.previous);
      // Then ask the server what is true, in case the two disagree.
      void qc.invalidateQueries({ queryKey: keys.srs(userId) });
    },
  });
}

/* ── Tests ───────────────────────────────────────────────────────────────── */

export function useSaveQuiz() {
  const qc = useQueryClient();
  const { userId } = useAuth();
  return useMutation({
    mutationFn: async (input: {
      classId: string;
      quiz: QuizData;
      answers: Record<string, unknown>;
      score: QuizScore;
    }) => {
      const { data, error } = await supabase
        .from("quiz_history")
        .insert({
          user_id: userId!,
          class_id: input.classId,
          quiz_data: input.quiz as never,
          user_answers: input.answers as never,
          score: input.score as never,
        })
        .select(
          "id, class_id, user_id, quiz_data, user_answers, score, created_at"
        )
        .single();
      if (error) throw error;
      return data as unknown as QuizRow;
    },
    onSuccess: (row) => {
      qc.setQueryData<QuizRow[]>(keys.quizzes(userId), (prev = []) => [
        row,
        ...prev.filter((q) => q.id !== row.id),
      ]);
    },
  });
}

export function useDeleteQuiz() {
  const qc = useQueryClient();
  const { userId } = useAuth();
  return useMutation({
    mutationFn: async (quizId: string) => {
      const { data, error } = await supabase
        .from("quiz_history")
        .delete()
        .eq("id", quizId)
        .select("id");
      if (error) throw error;
      mustAffect(data);
    },
    onMutate: async (quizId) => {
      await qc.cancelQueries({ queryKey: keys.quizzes(userId) });
      const previous = qc.getQueryData<QuizRow[]>(keys.quizzes(userId));
      qc.setQueryData<QuizRow[]>(keys.quizzes(userId), (prev = []) =>
        prev.filter((q) => q.id !== quizId)
      );
      return { previous };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.previous) qc.setQueryData(keys.quizzes(userId), ctx.previous);
      // Then ask the server what is true, in case the two disagree.
      void qc.invalidateQueries({ queryKey: keys.quizzes(userId) });
    },
  });
}
