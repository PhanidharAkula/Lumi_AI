/**
 * What a conversation sends to the model with each question, and how a long
 * one is kept affordable. Pure functions, no I/O.
 *
 * Every question sends the whole conversation again. Three things follow:
 *
 * 1. A turn has to be sent the same way every time (same text, same images,
 *    same order), because the model only reads the earlier part cheaply, from
 *    its cache, when it matches byte for byte.
 * 2. Once one request passes COMPACT_AT tokens, the oldest turns are folded
 *    into running notes. The limit is about cost, not room: a conversation
 *    that has sat idle for a few minutes is read again at full price, and
 *    this is the most that read can be.
 * 3. The material those folded turns carried is not summarised. It is still
 *    sent word for word, so Lumi keeps answering from the student's own notes
 *    however long the conversation gets.
 *
 * The thread on screen is never touched by any of this.
 */
import {
  formatUserTurn,
  type ChatMessage,
  type ContentPart,
} from "@shared/services/aiService";
import { estimateTokens } from "@shared/lib/tokenEstimate";

/** One request may grow to this many tokens before the oldest turns fold. */
export const COMPACT_AT = 24_000;
/** Estimated tokens of the newest turns that always go word for word. */
export const KEEP_RECENT = 10_000;
/**
 * A fold has to remove at least this much of what was said. Folding rewrites
 * the start of the conversation, so the next question reads all of it at full
 * price instead of from the cache; doing that to save a few hundred tokens
 * would cost more than it saves.
 */
export const MIN_FOLD = 5_000;
/**
 * Estimated tokens of material from folded turns that are still sent whole.
 * One turn's class material is at most 19,000 (see data/budget.ts), so this
 * holds the latest turn's and some of what came before it.
 */
export const PINNED_MAX = 24_000;
/** A backstop for a conversation whose notes could not be written (offline,
 *  allowance used up): never send more of the past than this, in tokens. */
export const HISTORY_CEILING = 50_000;
/** Images from earlier turns are sent again only while they fit in one
 *  request (which the host caps at about 4.5 MB) beside this turn's own. */
export const IMAGE_ROOM = 3_400_000;
/** The most images one request may carry. The server refuses more (see
 *  MAX_CHAT_IMAGES in api/_jobs.ts), so earlier turns' images are only sent
 *  again while there is room for them beside this turn's own. */
export const IMAGE_COUNT = 24;
/** What one page image costs, for the ceiling above. */
const IMAGE_TOKENS = 1_500;

/** The part of a message on screen that matters here. */
export interface Turn {
  id: string;
  /** "user", "assistant" or "error". */
  type: string;
  content: string;
  /** The reply is still arriving. */
  isStreaming?: boolean;
  /** Class material attached to a student's turn, as text. */
  contextContent?: string;
  /** Documents uploaded with a student's turn. */
  files?: { name?: string; text?: string | null }[];
}

/** Estimated tokens a turn adds to a request: what was said, plus any
 *  material and uploaded text. An error is never sent, so it adds nothing. */
export function turnTokens(m: Turn): number {
  if (!m || typeof m.content !== "string" || m.type === "error") return 0;
  let tokens = estimateTokens(m.content);
  if (m.contextContent) tokens += estimateTokens(m.contextContent);
  for (const file of m.files ?? []) {
    if (file?.text) tokens += estimateTokens(file.text);
  }
  return tokens;
}

/**
 * The material attached in turns that are no longer sent in full. The newest
 * of it is always kept whole, since it is what the student is most likely
 * still asking about; older material is kept while it fits, and everything
 * goes back in the order it was attached. The same turns always give the
 * same text, so it stays in the cache.
 */
export function pinnedMaterial(folded: Turn[]): string {
  const blocks: string[] = [];
  let room = PINNED_MAX;
  for (let i = folded.length - 1; i >= 0; i--) {
    const m = folded[i]!;
    if (m.type !== "user") continue;
    const block = formatUserTurn("", m.contextContent, m.files);
    if (!block || blocks.includes(block)) continue;
    const size = estimateTokens(block);
    if (size > room && blocks.length > 0) continue;
    room -= size;
    blocks.unshift(block);
  }
  return blocks.join("\n\n");
}

/** The size of the next request when the server has not reported one yet (a
 *  conversation just reopened): the notes plus every turn still sent. */
export function estimatedPrompt(
  all: Turn[],
  folded: number,
  notes: string
): number {
  let tokens = estimateTokens(notes);
  for (let i = Math.max(0, folded); i < all.length; i++) {
    tokens += turnTokens(all[i]!);
  }
  return tokens;
}

/**
 * Where the folding boundary should be, given how many tokens the last
 * request sent. Everything before it is represented by the notes. Returns
 * `folded` unchanged when there is nothing worth doing: the boundary only
 * ever moves forward, the last two turns are always kept word for word, a
 * question is kept with its reply, and a fold has to remove at least
 * MIN_FOLD of what was said.
 */
export function foldPoint(all: Turn[], folded: number, sent: number): number {
  const from = Math.min(Math.max(0, folded), all.length);
  if (sent <= COMPACT_AT) return from;
  let kept = 0;
  let keepFrom = all.length;
  for (let i = all.length - 1; i >= 0; i--) {
    const tokens = turnTokens(all[i]!);
    if (kept + tokens > KEEP_RECENT) break;
    kept += tokens;
    keepFrom = i;
  }
  let to = Math.max(from, Math.min(keepFrom, all.length - 2));
  // A reply is never the first turn kept: the boundary steps back to the
  // question it answers. Left on the reply, the question went into the notes
  // and the reply went out with nothing in front of it, and a request cannot
  // begin with a reply, so it was dropped. Lumi lost its own latest long
  // answer at the moment a follow-up about it was most likely. (It was the
  // usual case, too: a question that carries class material is too large to
  // be among the newest turns, and its answer is not.)
  while (to > from && all[to]?.type === "assistant") to--;
  // Material is carried over whole, so only the words count as removed.
  let removed = 0;
  for (let i = from; i < to; i++) {
    const m = all[i]!;
    if (m.type !== "error") removed += estimateTokens(m.content);
  }
  return removed >= MIN_FOLD ? to : from;
}

/**
 * Which turns of a run were answered: for each one, true when it is a
 * student's turn that got a reply with words in it before the student's
 * next turn.
 *
 * A question that never reached Lumi (no connection), or whose reply was
 * stopped before a word of it, stays on screen with what went wrong under
 * it and a way to try it again. It is not part of the conversation Lumi is
 * sent, though. It used to be: after two questions that could not get
 * through, the next question went out with both in front of it, and the one
 * reply answered all three, the two old ones long after the person had
 * moved on.
 */
export function answeredTurns(turns: Turn[]): boolean[] {
  const answered = turns.map(() => false);
  let waiting = -1;
  turns.forEach((m, i) => {
    if (!m || typeof m.content !== "string") return;
    if (m.type === "user") waiting = i;
    else if (
      m.type === "assistant" &&
      !m.isStreaming &&
      m.content.trim() &&
      waiting !== -1
    ) {
      answered[waiting] = true;
      waiting = -1;
    }
  });
  return answered;
}

/**
 * What was said in the turns `from` up to `to` of a thread, for writing the
 * notes. Attached material is left out: it is kept whole (see
 * pinnedMaterial), and summarising it would cost more than it saves. A
 * question that got no answer is left out too, so the notes cannot bring it
 * back (see answeredTurns).
 *
 * Whether a question was answered is read from the whole thread, not from
 * the part being written up: its reply may be the first turn after `to`.
 */
export function dialogue(
  turns: Turn[],
  from = 0,
  to = turns.length
): ChatMessage[] {
  const said: ChatMessage[] = [];
  const answered = answeredTurns(turns);
  const end = Math.min(to, turns.length);
  for (let i = Math.max(0, from); i < end; i++) {
    const m = turns[i];
    if (!m || typeof m.content !== "string" || m.isStreaming) continue;
    const text = m.content.trim();
    if (!text) continue;
    if (m.type === "user") {
      if (answered[i]) said.push({ role: "user", content: text });
    } else if (m.type === "assistant")
      said.push({ role: "assistant", content: text });
  }
  return said;
}

const bytesOf = (parts: ContentPart[]) =>
  parts.reduce(
    (sum, part) => sum + (part.type === "image" ? part.dataUrl.length : 0),
    0
  );

const sizeOf = (entry: ChatMessage) =>
  typeof entry.content === "string"
    ? estimateTokens(entry.content)
    : entry.content.reduce(
        (sum, part) =>
          sum +
          (part.type === "text" ? estimateTokens(part.text) : IMAGE_TOKENS),
        0
      );

export interface HistoryInput {
  /** Every turn before the one being sent, oldest first. */
  prior: Turn[];
  /** How many of the oldest turns are folded into the notes. */
  folded: number;
  /** The running notes of the folded turns ("" when nothing is folded). */
  notes: string;
  /** The images a turn was sent with earlier in this visit, if any. They are
   *  not stored with the conversation, so a reopened chat has none. */
  imagesOf?: (turnId: string) => ContentPart[] | undefined;
  /** Bytes of images the turn being sent already carries. */
  imageBytes?: number;
  /** How many images the turn being sent already carries. */
  imageCount?: number;
}

export interface History {
  /** The earlier turns to send, oldest first. */
  history: ChatMessage[];
  /**
   * What stands in for the folded turns (their material, then the notes),
   * when no earlier student turn is being sent to carry it. The caller puts
   * it in front of the question. "" otherwise.
   */
  lead: string;
}

/* ── A turn that is tried again ──────────────────────────────────────────── */

/** How the material tells Lumi that a file's pages, or a photo, are attached
 *  as pictures. Written by `picturesNote` and looked for by `needsReading`. */
export const picturesNote = (count: number, name: string) =>
  `[${count} page image(s) from "${name}" are attached.]`;
const PICTURES_NOTED = /\[\d+ page image\(s\) from "/;

/** What a turn was sent with, as far as trying it again is concerned. */
export interface Carried {
  /** The class material it read, as text. */
  contextContent?: string;
  /** The files chosen for it, with their details. */
  contextFiles?: { id?: string; classId?: string }[];
  selectedFiles?: string[];
  selectedClasses?: string[];
  /** What of that material could not be read: the files by name, or "all". */
  unread?: string[] | "all";
}

/** The files and classes a turn was sent with, from what is kept of it. A
 *  turn read back from a saved chat has its files' details and no lists. */
export function taggedOf(msg: Carried): { classes: string[]; files: string[] } {
  const details = (msg.contextFiles ?? []).filter((file) => file && file.id);
  return {
    files: msg.selectedFiles?.length
      ? msg.selectedFiles
      : details.map((file) => file.id as string),
    classes: msg.selectedClasses?.length
      ? msg.selectedClasses
      : [
          ...new Set(
            details
              .map((file) => file.classId)
              .filter((id): id is string => !!id)
          ),
        ],
  };
}

/**
 * Whether a turn that is being tried again has to read its class material
 * again. Usually not: the text it read the first time is kept with it, and
 * sending the same text is cheaper and quicker. But not when the first read
 * came back short. A question asked while the connection was down fails
 * twice over, the files could not be fetched and Lumi could not be reached;
 * tried again once the connection was back, it used to go out with the
 * nothing it had read, and no word that anything was missing.
 *
 * `picturesHeld` says whether the pictures the turn went out with are still
 * at hand: they are held only while the tab is open, for the latest turns.
 */
export function needsReading(msg: Carried, picturesHeld: boolean): boolean {
  if (taggedOf(msg).files.length === 0) return false;
  // Some of it, or all of it, could not be read.
  if (msg.unread === "all" || (msg.unread?.length ?? 0) > 0) return true;
  // Files were chosen and nothing of them is kept.
  if (!msg.contextContent?.trim()) return true;
  // Its pages or photos went as pictures, and they are gone.
  return PICTURES_NOTED.test(msg.contextContent) && !picturesHeld;
}

/* ── What is kept of a turn when it is saved ─────────────────────────────── */

/** A file as it is kept with a saved turn. */
export interface StoredFile {
  name?: string;
  type?: string;
  size?: number;
  text?: string | null;
}

/**
 * What is kept of a turn's files when the turn is saved: enough to show
 * them and, with `withText`, to send a document's text again. Never the
 * image data. A photo is megabytes as text, and saved with the turn it was
 * written into the conversation's row again after every later message.
 */
export function storedFiles(files: unknown, withText = true): StoredFile[] {
  if (!Array.isArray(files)) return [];
  return files
    .filter((file) => file && typeof file === "object")
    .map((file: Record<string, unknown>) => ({
      ...(typeof file.name === "string" ? { name: file.name } : {}),
      ...(typeof file.type === "string" ? { type: file.type } : {}),
      ...(typeof file.size === "number" ? { size: file.size } : {}),
      ...(withText && typeof file.text === "string" ? { text: file.text } : {}),
    }));
}

/**
 * A thread restored from this browser's own quick copy, given back the
 * material its turns carried. The quick copy leaves the material out (it
 * would not fit), so on its own a follow-up question after a reload was sent
 * without the notes the conversation is about. The saved conversation has
 * them.
 *
 * Turns are matched in order, student's turn to student's turn, for as long
 * as they say the same thing. The copy in the browser can be a turn ahead of
 * what was saved; past the first difference nothing is guessed.
 */
export function restoreMaterial<T extends Turn>(
  local: T[],
  stored: Turn[]
): T[] {
  const saved = stored.filter((m) => m.type === "user");
  let next = 0;
  let matching = true;
  return local.map((m) => {
    if (m.type !== "user" || !matching) return m;
    const theirs = saved[next];
    if (!theirs || theirs.content.trim() !== m.content.trim()) {
      matching = false;
      return m;
    }
    next += 1;
    const files = (m.files ?? []).map((file, i) => {
      const text = theirs.files?.[i]?.text;
      return !file?.text && text ? { ...file, text } : file;
    });
    return {
      ...m,
      contextContent: m.contextContent || theirs.contextContent || "",
      ...(m.files ? { files } : {}),
    };
  });
}

/** The earlier turns of a conversation, as they are sent with a question. */
export function buildHistory({
  prior,
  folded,
  notes,
  imagesOf,
  imageBytes = 0,
  imageCount = 0,
}: HistoryInput): History {
  let from = Math.min(Math.max(0, folded), prior.length);
  // A boundary that stands on a reply (a conversation folded before
  // foldPoint kept a question with its reply) is read as standing on the
  // question, so the reply is not sent with nothing in front of it.
  while (from > 0 && prior[from]?.type === "assistant") from--;
  const sent = prior.slice(from);

  // Images are large, and a request takes only so many, so only as many are
  // sent again as fit, newest first.
  const images = new Map<string, ContentPart[]>();
  let room = IMAGE_ROOM - imageBytes;
  let slots = IMAGE_COUNT - imageCount;
  for (let i = sent.length - 1; i >= 0 && imagesOf; i--) {
    const m = sent[i]!;
    const parts = m.type === "user" ? imagesOf(m.id) : undefined;
    if (!parts?.length) continue;
    const size = bytesOf(parts);
    if (size > room || parts.length > slots) break;
    room -= size;
    slots -= parts.length;
    images.set(m.id, parts);
  }

  const turns: ChatMessage[] = [];
  const answered = answeredTurns(prior);
  sent.forEach((m, at) => {
    if (!m || typeof m.content !== "string") return;
    const i = from + at;
    if (m.type === "user") {
      // The same formatter the turn was first sent with, and the same images
      // in the same order, so the replay is byte-identical. (A turn that was
      // only an attachment has no words but still carries its documents.)
      //
      // A question that got no answer is not asked again here: its words
      // are left out. Everything it carried still goes, its class material
      // and whatever was uploaded with it. Both belong to that one message
      // (the composer lets go of them once a question is sent), so they are
      // nowhere else, and the next question may well be about them.
      const text = answered[i]
        ? formatUserTurn(m.content, m.contextContent, m.files)
        : formatUserTurn("", m.contextContent, m.files);
      const pictures = images.get(m.id) ?? [];
      if (pictures.length) {
        turns.push({
          role: "user",
          content: [
            ...(text ? [{ type: "text" as const, text }] : []),
            ...pictures,
          ],
        });
      } else if (text) {
        turns.push({ role: "user", content: text });
      }
    } else if (m.type === "assistant" && !m.isStreaming) {
      const text = m.content.trim();
      if (text) turns.push({ role: "assistant", content: text });
    }
  });

  const said = notes.trim();
  let lead = [
    pinnedMaterial(prior.slice(0, from)),
    said ? `<conversation_notes>\n${said}\n</conversation_notes>` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  // The backstop: walk newest first keeping what fits beside the lead. The
  // most recent turn is always kept.
  let history = turns;
  if (turns.length > 0) {
    let tokens = estimateTokens(lead);
    const fit: ChatMessage[] = [];
    for (let i = turns.length - 1; i >= 0; i--) {
      const size = sizeOf(turns[i]!);
      if (fit.length > 0 && tokens + size > HISTORY_CEILING) break;
      tokens += size;
      fit.unshift(turns[i]!);
    }
    history = fit;
  }

  // The lead goes in front of the earliest student turn still being sent.
  const first = history.find((m) => m.role === "user");
  if (lead && first) {
    if (typeof first.content === "string") {
      first.content = `${lead}\n\n${first.content}`;
    } else {
      const [head, ...rest] = first.content;
      first.content =
        head?.type === "text"
          ? [{ type: "text", text: `${lead}\n\n${head.text}` }, ...rest]
          : [{ type: "text", text: lead }, ...first.content];
    }
    lead = "";
  }
  return { history, lead };
}
