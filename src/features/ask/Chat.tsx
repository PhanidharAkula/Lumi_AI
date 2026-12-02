import { LumiStoppedNote } from "@features/shared/LumiStopped";
import { useState, useEffect, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowDown,
  ClockCounterClockwise,
  PencilSimple,
  Plus,
  Trash,
} from "@phosphor-icons/react";
import { currentUser, supabase } from "@shared/lib/supabaseClient";
import { getFilePublicUrl } from "@shared/utils/storageUtils";
import { resolveFileForAI, type AIImagePart } from "@shared/lib/fileExtract";
import { fitMaterials, fitUploads } from "@data/budget";
import { queryClient } from "@data/queryClient";
import {
  LIMIT_LIFTED,
  LIMIT_USED,
  said,
  startsAgain,
  usedUp,
} from "@shared/lib/budget";
import { useTokenBudget } from "@shared/lib/tokenBudget";
import {
  fetchStreamingResponse,
  generateConversationTitle,
  imageParts,
  summarizeConversation,
  type ContentPart,
} from "@shared/services/aiService";
import { isDemo } from "@data/demo/mode";
import { useAuth } from "@data/auth";
import { openChatKey } from "@data/kept";
import { demoQuestionsFor } from "@data/demo/chat";
import { Button, IconButton } from "@ui/Button";
import { ConfirmDialog, Dialog } from "@ui/Dialog";
import { PageSpinner } from "@ui/PageSpinner";
import { Spinner } from "@ui/Spinner";
import { toast } from "@ui/Toast";
import { spring } from "@ui/motion";
import { datesFor } from "@features/shared/format";
import {
  buildHistory,
  dialogue,
  estimatedPrompt,
  foldPoint,
  needsReading,
  picturesNote,
  restoreMaterial,
  storedFiles,
  taggedOf,
} from "./history";
import Message, { type CardsFromAnswer } from "./Message";
import { AnswerCardsDialog } from "./AnswerCardsDialog";
import Composer from "./Composer";
import { Sources } from "./Sources";
import SourcePicker from "./SourcePicker";

// A single chat message rendered in the conversation thread. Fields are
// loosely typed because messages come from several sources (local state,
// Supabase rows, stored metadata) that don't all share the same shape.
interface ChatMsg {
  type: string;
  content: string;
  id: string;
  isStreaming?: boolean;
  errorType?: string;
  files?: any[];
  contextFiles?: any[];
  selectedClasses?: any[];
  selectedFiles?: any[];
  contextContent?: string;
  /** What of its class material could not be read when it was sent: the
   *  files by name, or "all". Tried again, the turn reads them again. */
  unread?: string[] | "all";
  statusLabel?: string;
  /** The reply hit its length ceiling before it was finished. */
  cutOff?: boolean;
}

// One line of the "Past chats" list. It holds what the list shows and nothing
// else: the conversation's text is fetched when the chat is opened, so a long
// history doesn't come down in full every time the list refreshes.
interface ChatHistoryItem {
  id: any;
  class_id?: any;
  created_at?: any;
  updated_at?: any;
  session_id?: any;
  title?: string;
  classes?: { name?: string } | null;
  [key: string]: any;
}

// Stored per-message metadata persisted alongside a conversation row.
interface StoredMessageMeta {
  type: string;
  index: number;
  contextFiles?: any[];
  files?: any[];
}

// v2 persistence: a full, ordered snapshot of the thread stored in
// messages_metadata. Reloading from this is exact - it preserves message order,
// type (including error turns), and per-message context - instead of re-pairing
// two parallel question/answer columns by index, which silently desynced the
// whole thread whenever a turn had no clean answer (an error, or an
// aborted-before-any-token reply).
interface StoredMessageV2 {
  type: "user" | "assistant" | "error";
  content: string;
  contextFiles?: any[];
  files?: any[];
  // The resolved study-material text for a user turn. Persisting it (not just
  // the file ids) is what lets a reloaded conversation replay its materials to
  // the model on a follow-up - without it, continuing an old chat went blind.
  contextContent?: string;
  /** Material the turn was meant to carry and could not read (see ChatMsg). */
  unread?: string[] | "all";
  errorType?: string;
}
interface StoredMetaV2 {
  v: 2;
  messages: StoredMessageV2[];
  // Payload-only compaction (the full thread always stays visible): `summary` is
  // a running gist of the oldest `compactedCount` turns, and only `summary` + the
  // turns AFTER that boundary are sent to the model. Persisted so a reload keeps
  // the same boundary instead of resending everything. `compactedCount` is an
  // index into the `messages` array below (so it round-trips exactly).
  summary?: string;
  compactedCount?: number;
}

interface ChatProps {
  initialClassId?: string | null;
  allClasses?: any[];
  /** The classes and their files have both been read (they arrive apart). */
  materialKnown?: boolean;
  /** One of the two could not be read at all. */
  materialFailed?: boolean;
  /** Ask for both again. */
  onRetryMaterial?: () => void;
  conversationId?: string | null;
}

/** How long the chat that was open is kept in this browser to come back
 *  to. Every conversation is saved for good; this is only "where I was". */
const KEPT_FOR_MS = 24 * 60 * 60 * 1000;

// Cap the resolved study-material text persisted per turn in messages_metadata.
// Uncapped, a few large PDFs would bloat every conversation row (and the history
// query that reads them). ~120k chars covers roughly 30-40 pages per turn.
const MAX_PERSISTED_CONTEXT = 120000;

// Images sent with a turn, kept for as long as the tab is open so follow-up
// questions still carry them. They are not stored with the conversation: a
// reopened chat replays its text only.
const sentImages = new Map<string, ContentPart[]>();
const SENT_IMAGES_KEPT = 12;
function rememberImages(messageId: string, images: ContentPart[]): void {
  if (images.length === 0) return;
  sentImages.delete(messageId);
  sentImages.set(messageId, images);
  for (const oldest of sentImages.keys()) {
    if (sentImages.size <= SENT_IMAGES_KEPT) break;
    sentImages.delete(oldest);
  }
}

// Monotonic suffix so two message ids minted in the same millisecond (rapid
// retry, fast back-to-back errors) can't collide - a duplicate id would clash a
// React key and let id-based filters/maps mutate the wrong message.
let messageIdSeq = 0;
const nextMessageId = (prefix: string): string =>
  `${prefix}-${Date.now()}-${(messageIdSeq += 1)}`;

// Rotating labels for the thinking bubble so a wait never reads as frozen. The
// label rotates every ~1.4s through one phase while tagged files are being read,
// then the other while the model composes - until the first token lands. Phrases
// are picked at random (never the same one twice in a row) so the wait varies.
const READING_PHRASES = [
  "Reading through your materials",
  "Skimming the key pages",
  "Pulling out the important parts",
  "Connecting the details",
  "Scanning your notes",
  "Tracing the main ideas",
  "Gathering the relevant bits",
  "Cross-referencing your sources",
  "Combing through the pages",
  "Picking out what matters",
  "Following the thread",
  "Lining up the evidence",
];
const THINKING_PHRASES = [
  "Thinking",
  "Working through it",
  "Putting it together",
  "Organizing the answer",
  "Reasoning it out",
  "Mapping it out",
  "Drafting a response",
  "Structuring the explanation",
  "Weighing the details",
  "Joining the dots",
  "Composing the answer",
  "Shaping the response",
];

// A random phrase from `arr`, avoiding `exclude` so the label never repeats
// back-to-back.
const randomPhrase = (arr: string[], exclude?: string): string => {
  if (arr.length <= 1) return arr[0]!;
  let pick = arr[Math.floor(Math.random() * arr.length)]!;
  while (pick === exclude) pick = arr[Math.floor(Math.random() * arr.length)]!;
  return pick;
};

// Shown when a turn ends without an error and without an answer.
const NO_ANSWER = "Lumi didn't come back with an answer. Try asking again.";

/** The chosen files that could not be fetched or read, by name, or "all"
 *  when reading the material failed as a whole. */
type Unread = string[] | "all";

/** Said on screen when a question goes out without material it was meant to
 *  carry. */
const couldNotRead = (unread: Unread) =>
  unread === "all"
    ? "Couldn't read your material, so Lumi is answering without it."
    : unread.length === 1
      ? `Couldn't read ${unread[0]}, so Lumi is answering without it.`
      : `Couldn't read ${unread.length} of your files, so Lumi is answering without them.`;

/** A file as it goes out when its pictures are sent from what was kept. */
const withoutPictures = (file: any) => ({
  ...file,
  base64: undefined,
  images: undefined,
});

// Brand rule: Lumi never uses em dashes. The model still slips one in despite
// the prompt, so strip them from streamed + saved chat text. The dash char is
// built with String.fromCharCode so this file itself stays em-dash-free.
const EM_DASH = String.fromCharCode(8212);
const stripEmDash = (text: string): string =>
  typeof text === "string"
    ? text
        .split(" " + EM_DASH + " ")
        .join(", ")
        .split(EM_DASH)
        .join(", ")
    : text;
// Use an explicit turn separator that is very unlikely to appear in normal text
const TURN_SEP = "\n\n--LUMI_TURN--\n\n";

// Safely split stored conversation text into parts using the sentinel separator.
// If no sentinel is found, treat the entire text as a single part (no splitting).
const splitConversationParts = (text: string | null | undefined): string[] => {
  if (!text || typeof text !== "string") return [];
  const bySentinel = text.split(TURN_SEP).filter(Boolean);
  if (bySentinel.length > 1) return bySentinel;
  // Return the whole text as a single part if no separator found
  return [text];
};

// Build the persisted payload for a conversation from its live message list.
// Produces the v2 ordered snapshot (the source of truth on reload) plus the
// legacy question/answer columns, which are kept for the history-list preview,
// search, and pre-v2 fallback. The columns pair each user turn with the next
// answer/error so the two stay index-aligned even across errored or empty turns.
const buildConversationPayload = (
  messages: ChatMsg[],
  summary = "",
  compactedCount = 0
): { question: string; answer: string; messages_metadata: string } => {
  const ordered: StoredMessageV2[] = [];
  // The compaction boundary is an index into the LIVE thread, but `ordered` drops
  // transient bubbles - so re-derive the boundary as an index into `ordered` (how
  // many surviving rows fall before the live boundary) so it round-trips exactly.
  let compactedInOrdered = 0;
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i]!;
    if (!msg || typeof msg.content !== "string") continue;
    if (msg.type === "assistant" && msg.isStreaming) continue; // live bubble
    let pushed = false;
    if (msg.type === "user") {
      // A turn can be a photo or a document with no words. It is still a
      // turn: dropped here, its answer came back after a reload with no
      // question above it.
      if (
        !msg.content.trim() &&
        !msg.files?.length &&
        !msg.contextContent?.trim()
      )
        continue;
      ordered.push({
        type: "user",
        content: msg.content,
        contextFiles: msg.contextFiles || [],
        // Names and document text, never the image data (see storedFiles).
        files: storedFiles(msg.files),
        // Capped so a few large PDFs can't bloat the row; enough to replay the
        // turn's materials to the model after a reload.
        contextContent: (msg.contextContent || "").slice(
          0,
          MAX_PERSISTED_CONTEXT
        ),
        ...(msg.unread === "all" || msg.unread?.length
          ? { unread: msg.unread }
          : {}),
      });
      pushed = true;
    } else if (msg.type === "error") {
      ordered.push({
        type: "error",
        content: msg.content,
        errorType: msg.errorType || "general",
      });
      pushed = true;
    } else if (msg.content.trim()) {
      ordered.push({ type: "assistant", content: msg.content });
      pushed = true;
    }
    // else: an empty assistant bubble (aborted before any token) - drop it; the
    // question it followed simply restores with no answer.
    if (pushed && i < compactedCount) compactedInOrdered++;
  }

  const questionParts: string[] = [];
  const answerParts: string[] = [];
  let awaitingAnswer = false;
  for (const m of ordered) {
    if (m.type === "user") {
      if (awaitingAnswer) answerParts.push("");
      // A turn with no words is listed by what it attached, so the two
      // columns stay in step.
      questionParts.push(
        m.content.trim() ||
          (m.files ?? [])
            .map((file: { name?: string }) => file?.name)
            .filter(Boolean)
            .join(", ") ||
          "Attachment"
      );
      awaitingAnswer = true;
    } else {
      if (!awaitingAnswer) continue;
      answerParts.push(m.content.trim());
      awaitingAnswer = false;
    }
  }
  if (awaitingAnswer) answerParts.push("");

  const meta: StoredMetaV2 = { v: 2, messages: ordered };
  if (summary && summary.trim()) meta.summary = summary.trim();
  if (compactedInOrdered > 0) meta.compactedCount = compactedInOrdered;
  return {
    question: questionParts.join(TURN_SEP),
    answer: answerParts.join(TURN_SEP),
    messages_metadata: JSON.stringify(meta),
  };
};

// Read the persisted compaction summary off a conversation row (v2 meta only).
const summaryFromConv = (conv: any): string => {
  try {
    if (conv && conv.messages_metadata) {
      const meta = JSON.parse(conv.messages_metadata);
      if (meta && meta.v === 2 && typeof meta.summary === "string") {
        return meta.summary;
      }
    }
  } catch {
    /* ignore - no summary */
  }
  return "";
};

// Read the persisted compaction boundary (index into the row's stored messages).
const compactedCountFromConv = (conv: any): number => {
  try {
    if (conv && conv.messages_metadata) {
      const meta = JSON.parse(conv.messages_metadata);
      if (meta && meta.v === 2 && typeof meta.compactedCount === "number") {
        return meta.compactedCount;
      }
    }
  } catch {
    /* ignore - no boundary */
  }
  return 0;
};

// Reconstruct a conversation's messages for display. Prefers the v2 ordered
// snapshot (exact); falls back to the legacy two-column interleave for old rows.
const messagesFromConv = (conv: any): ChatMsg[] => {
  let parsedMeta: any = null;
  try {
    if (conv && conv.messages_metadata) {
      parsedMeta = JSON.parse(conv.messages_metadata);
    }
  } catch (e) {
    console.warn("Could not parse messages_metadata:", e);
  }

  if (parsedMeta && parsedMeta.v === 2 && Array.isArray(parsedMeta.messages)) {
    return (parsedMeta.messages as StoredMessageV2[]).map((m, i) => {
      if (m.type === "error") {
        return {
          type: "error",
          content: m.content,
          id: `m-${conv.id}-${i}`,
          errorType: m.errorType || "general",
        } as ChatMsg;
      }
      if (m.type === "assistant") {
        return {
          type: "assistant",
          content: m.content,
          id: `m-${conv.id}-${i}`,
        } as ChatMsg;
      }
      return {
        type: "user",
        content: m.content,
        id: `m-${conv.id}-${i}`,
        contextFiles: m.contextFiles || [],
        files: m.files || [],
        // Restored so a follow-up turn re-sends this turn's materials (the
        // history builder reads m.contextContent).
        contextContent: m.contextContent || "",
        ...(m.unread ? { unread: m.unread } : {}),
      } as ChatMsg;
    });
  }

  // Legacy fallback: interleave the question/answer columns by index.
  const legacyMeta: StoredMessageMeta[] = Array.isArray(parsedMeta)
    ? parsedMeta
    : [];
  const qParts = splitConversationParts(conv?.question);
  const aParts = splitConversationParts(conv?.answer);
  const out: ChatMsg[] = [];
  const maxParts = Math.max(qParts.length, aParts.length);
  for (let i = 0; i < maxParts; i++) {
    if (i < qParts.length) {
      const storedUserMsg = legacyMeta.find(
        (m) => m.type === "user" && m.index === i
      );
      out.push({
        type: "user",
        content: qParts[i]!,
        id: `q-${conv.id}-${i}`,
        contextFiles: storedUserMsg?.contextFiles || [],
        files: storedUserMsg?.files || [],
      });
    }
    if (i < aParts.length) {
      out.push({
        type: "assistant",
        content: aParts[i]!,
        id: `a-${conv.id}-${i}`,
      });
    }
  }
  return out;
};

const Chat = ({
  initialClassId = null,
  allClasses: allClassesProp = [],
  materialKnown = true,
  materialFailed = false,
  onRetryMaterial,
  conversationId = null,
}: ChatProps) => {
  const demo = isDemo();
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const messagesRef = useRef<ChatMsg[]>(messages);
  // Payload-only compaction: the full thread always stays on screen. `contextSummary`
  // is a running gist of the oldest `compactedCount` turns; only that summary plus
  // the turns AFTER the boundary are sent to the model, so cost stays bounded while
  // the user keeps their whole conversation. The gauge reflects this sent payload.
  const [contextSummary, setContextSummary] = useState("");
  const contextSummaryRef = useRef("");
  const [compactedCount, setCompactedCount] = useState(0);
  const compactedCountRef = useRef(0);
  // Guards the async summarize pass so it can't run twice at once.
  const compactingRef = useRef(false);
  // The conversation whose older turns the model declined to fold into
  // notes, if it has (see maybeCompact).
  const declinedFoldRef = useRef<{ conv: string | null } | null>(null);
  const { budget } = useTokenBudget();
  // How many tokens the last request sent, as the server counted them. It
  // decides when the conversation is due for folding (see maybeCompact).
  const lastPromptRef = useRef(0);
  // The read that gives a thread restored from this browser's quick copy its
  // material back (see hydrate). A question sent before it lands waits for it.
  const hydratingRef = useRef<Promise<void> | null>(null);
  // How many times turns have been taken out from further up the thread (a
  // failed question asked again: see handleRetry). Everything else only adds
  // to the end, and the folding boundary counts on that.
  const movedRef = useRef(0);
  // "Take more care": answer with the larger model. Off for every new visit,
  // since it uses the day's allowance about twenty times faster. The ref
  // mirrors state so the long-lived send closure always reads the live value.
  const [carefulOn, setCarefulOn] = useState(false);
  const carefulRef = useRef(false);
  const toggleCareful = useCallback(() => {
    setCarefulOn((on) => {
      carefulRef.current = !on;
      return !on;
    });
  }, []);
  const [loading, setLoading] = useState(false);
  const [abortController, setAbortController] =
    useState<AbortController | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  // Opening a saved conversation loads in two steps (the list, then the
  // conversation itself), and initialLoading toggles between them. There the
  // hide is debounced: one spinner held across the gap instead of flickering
  // off and back on. Opening the chat any other way has one step, so it
  // shows as soon as that is done. (The wait used to apply to every opening,
  // which made this the slowest screen in the app to appear: about 140 ms
  // against 20 for the others.)
  const [chatLoading, setChatLoading] = useState(true);
  useEffect(() => {
    if (initialLoading) {
      setChatLoading(true);
      return;
    }
    if (!conversationId) {
      setChatLoading(false);
      return;
    }
    const id = setTimeout(() => setChatLoading(false), 120);
    return () => clearTimeout(id);
  }, [initialLoading, conversationId]);
  const [showHistory, setShowHistory] = useState(false);
  const [chatHistory, setChatHistory] = useState<ChatHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  // The list of past chats could not be read. Not the same as there being
  // none: the panel used to say "No past chats" for both.
  const [historyFailed, setHistoryFailed] = useState(false);
  // Opening a past chat fetches it first. The row shows it is on its way, and
  // the list stays up with a line of explanation if it doesn't arrive.
  const [openingId, setOpeningId] = useState<any>(null);
  const [openFailed, setOpenFailed] = useState(false);
  const openingRef = useRef(false);
  // The chat named in the address could not be opened: it could not be read,
  // or it is not there any more. See `unpoint`.
  const [openProblem, setOpenProblem] = useState<{
    id: string;
    kind: "unread" | "gone";
  } | null>(null);
  // The answer on screen has not been saved (the save failed). It is said
  // under the chat, and `again` is that save a second time. It used to be
  // written to the console and nowhere else: a chat that looked saved was
  // not in Past chats, and not on any other device.
  const [unsaved, setUnsaved] = useState<{
    again: () => Promise<boolean>;
  } | null>(null);
  const [savingNow, setSavingNow] = useState(false);
  const [showTagSelector, setShowTagSelector] = useState(false);
  // Web search (the globe key in the input row): opt-in per chat, default off -
  // attaching the server-side search tool costs ~4.4k prompt tokens per request
  // (see aiService), so it ships only when the student turns it on. The ref
  // mirrors state so the long-lived send closure always reads the live value.
  const [webSearchOn, setWebSearchOn] = useState(false);
  const webSearchOnRef = useRef(false);
  const toggleWebSearch = useCallback(() => {
    setWebSearchOn((v) => {
      webSearchOnRef.current = !v;
      return !v;
    });
  }, []);
  const [selectedClasses, setSelectedClasses] = useState<any[]>(
    initialClassId ? [initialClassId] : []
  );
  const [selectedFiles, setSelectedFiles] = useState<any[]>([]);
  const [uploadedLocalFiles, setUploadedLocalFiles] = useState<any[]>([]);

  // Classes with their readable files come from the shared cache (see Ask),
  // which is updated the moment a file is added anywhere in the app, so the
  // picker and the send-time context builder always see current files.
  const allClasses = allClassesProp;
  const allClassesRef = useRef(allClasses);
  allClassesRef.current = allClasses;
  const materialKnownRef = useRef(materialKnown);
  materialKnownRef.current = materialKnown;

  // "Ask about this class" means its material. The class's files may still be
  // loading when the chat opens, so they are attached as soon as they are
  // known: once, and only for a fresh chat (a restored one keeps its own).
  const [attachClassFiles, setAttachClassFiles] = useState(false);
  // The class this chat belongs to: the one it was started from ("Ask about
  // this class"), or the one a saved chat was saved under. It travels with
  // the chat and not with the address, because the Ask tab comes back to
  // this same chat at an address that names no class. A new chat stays in
  // it, and a conversation is saved under it.
  const [scopeClassId, setScopeClassId] = useState<string | null>(
    initialClassId
  );
  const scopeClassRef = useRef(scopeClassId);
  scopeClassRef.current = scopeClassId;
  useEffect(() => {
    // Not until the files are known as well as the classes. The two arrive
    // separately, and acting on the class alone attached nothing at all
    // whenever the class came first (a cold open of "Ask about this class").
    if (!attachClassFiles || !scopeClassId || !materialKnown) return;
    const cls = allClasses.find((c: any) => c.id === scopeClassId);
    if (!cls) return; // classes not loaded yet
    setAttachClassFiles(false);
    setSelectedClasses([scopeClassId]);
    setSelectedFiles((cls.files ?? []).map((f: any) => f.id));
  }, [attachClassFiles, scopeClassId, allClasses, materialKnown]);

  // One chat is open at a time, and it is kept here, in this browser, under
  // the person's own id: the Ask tab, a refresh and the next visit within a
  // day all come back to it. (The demo's ends with its tab, like the rest of
  // the demo.)
  //
  // There used to be one of these for each class and one for "no class".
  // "Ask about this class" then opened a chat that the Ask tab knew nothing
  // of: press the tab and the chat from before was back, and the one just
  // started was nowhere to be seen.
  const { userId } = useAuth();
  const keptKey = openChatKey(userId);
  const keptStore = () => (demo ? sessionStorage : localStorage);
  const writeKept = (kept: Record<string, unknown>) => {
    try {
      keptStore().setItem(keptKey, JSON.stringify(kept));
    } catch (e) {
      console.warn("Could not keep the open chat in this browser:", e);
    }
  };
  const forgetKeptChat = () => {
    try {
      keptStore().removeItem(keptKey);
    } catch {
      /* storage blocked: nothing was kept */
    }
  };
  const readKept = (): Record<string, any> | null => {
    try {
      const kept = JSON.parse(keptStore().getItem(keptKey) || "null");
      return kept &&
        Array.isArray(kept.messages) &&
        typeof kept.timestamp === "number" &&
        Date.now() - kept.timestamp < KEPT_FOR_MS
        ? kept
        : null;
    } catch {
      return null;
    }
  };
  // True once the chat to open has been decided and is on screen. Until then
  // an empty screen is only "not restored yet", and must not be taken for an
  // emptied chat. (State and not a ref, so that it turns true in the same
  // render as the restored chat arrives, never before it: with a ref, an
  // effect run a second time saw "decided" beside the still-empty screen,
  // and threw the kept chat away.)
  const [decided, setDecided] = useState(false);
  const [currentConversationId, setCurrentConversationId] = useState<
    string | null
  >(conversationId);
  const [currentSessionId, setCurrentSessionId] = useState(
    `session-${Date.now()}`
  );
  const [editingTitle, setEditingTitle] = useState<any>(null);
  const [titleInput, setTitleInput] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState<ChatHistoryItem | null>(
    null
  );
  // Drives the floating "jump to latest" button (mirror of !pinnedToBottom,
  // surfaced as state so AnimatePresence can fade it in/out).
  const [showJumpButton, setShowJumpButton] = useState(false);

  // Mirror of the abort controller so the unmount cleanup can reach the live
  // stream without it being a render dependency.
  const abortControllerRef = useRef<AbortController | null>(null);
  // Synchronous mirror of currentConversationId: a rapid follow-up save runs
  // before setCurrentConversationId commits, so reading this ref keeps a
  // stop-then-send from inserting a second row for the same session.
  const currentConvIdRef = useRef<string | null>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);
  // Pinned-to-bottom model: while the view is glued to the bottom we follow
  // new tokens instantly; the moment the user scrolls up we let go and stop
  // following, so in-flight auto-scroll never fights them. Default true so the
  // first message and conversation loads start glued to the latest turn.
  const pinnedToBottom = useRef(true);

  // The conversations whose first save (the one that creates the row) is
  // under way, by session, so a second save for the same conversation stands
  // aside instead of inserting a second row. Kept per session because a chat
  // that was left while its answer was being written saves on its own (see
  // leaveThread), and must not hold up the first save of the chat after it.
  const creatingConvRef = useRef(new Set<string>());
  // The send that owns the thread on screen while its answer is on the way.
  // One at a time: a second question waits for the first answer.
  const activeSendRef = useRef<symbol | null>(null);
  // Threads that were left while their answer was still being written, by
  // the send that was writing it: what was on screen at that moment, and the
  // conversation it belonged to. That send saves this and touches nothing
  // else.
  const leftRef = useRef(
    new Map<symbol, { thread: ChatMsg[]; convId: string | null }>()
  );
  // Goes up each time the thread on screen is replaced by another.
  const threadGenRef = useRef(0);

  // Debounce handle for the localStorage write.
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // How close to the bottom (px) counts as "at the bottom" for RE-PINNING when
  // the user scrolls back down. Kept small: unpinning is driven by scroll-up
  // INTENT (below), not by distance, so this only governs snapping follow back
  // on - it never re-pins mid-scroll, which is what caused the scroll fight.
  const PIN_AT_BOTTOM = 24;

  // Instantly jump to the bottom. Instant (not smooth) is deliberate: a
  // programmatic smooth animation is exactly what fought the user before.
  const scrollToBottomInstant = () => {
    const container = chatContainerRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  };

  // Auto-follow during streaming: while pinned, snap to the bottom each frame.
  // Letting go is NOT decided here - it's driven by scroll-up intent (the wheel
  // / touchmove listeners). Reading scrollTop to detect a scroll-up is unreliable
  // because a streaming reflow (markdown / KaTeX re-rendering each frame), a
  // shrinking bubble, or a collapsing context block all jitter scrollTop, and any
  // of those would falsely read as the user scrolling up and stop following.
  const followToBottom = () => {
    if (!pinnedToBottom.current) return;
    const container = chatContainerRef.current;
    if (!container) return;
    container.scrollTop = container.scrollHeight;
  };

  // Re-pin and snap to the latest turn (used on send/submit and the jump btn).
  const pinAndScrollToBottom = () => {
    pinnedToBottom.current = true;
    setShowJumpButton(false);
    requestAnimationFrame(scrollToBottomInstant);
  };

  // Track whether the scroll container is pinned to the bottom. A single
  // `scroll` listener computes the distance from the bottom on every scroll
  // (programmatic OR user) and updates the pin + the jump-button visibility.
  //
  // Deps include `initialLoading` on purpose: the scroll container lives ONLY
  // in the loaded tree - the `initialLoading` early-return renders a spinner
  // with no ref. With [] this effect would run once on that first (loading)
  // render, find a null ref, bail, and never re-run, leaving the jump button
  // permanently dead. Re-running when loading flips false binds the listener to
  // the real container. The one `handleScroll()` call on attach syncs the
  // initial button state to wherever the view actually starts.
  useEffect(() => {
    const container = chatContainerRef.current;
    if (!container) return;

    // Let go of auto-follow the moment the user takes manual control, so the
    // streaming auto-scroll (which now re-pins every animation frame) can never
    // yank them back.
    const unpinFollow = () => {
      // Don't unpin (or show the jump button) when there's nothing to scroll -
      // on a short conversation a swipe / overscroll bounce would otherwise flip
      // the button on with no scroll event to ever turn it back off.
      const scrollable =
        container.scrollHeight - container.clientHeight > PIN_AT_BOTTOM;
      if (scrollable && pinnedToBottom.current) {
        pinnedToBottom.current = false;
        setShowJumpButton(true);
      }
    };

    // Re-pin once the user is genuinely back at the bottom, and keep the jump
    // button in sync. Unpinning is NOT done here: scroll events fire for
    // programmatic scrolls, reflows, and clamps too, so inferring a scroll-up
    // from scroll position is unreliable - it's driven by the wheel / touchmove
    // intent listeners instead.
    const handleScroll = () => {
      const distanceFromBottom =
        container.scrollHeight - container.scrollTop - container.clientHeight;
      if (distanceFromBottom < PIN_AT_BOTTOM) {
        pinnedToBottom.current = true;
      }
      const pinned = pinnedToBottom.current;
      // Only flip state when it actually changes (avoids per-frame re-renders
      // during a streaming-driven scroll storm).
      setShowJumpButton((prev) => (prev === !pinned ? prev : !pinned));
    };

    // Intent listeners fire on real user input ONLY (never on programmatic
    // scrolls) and before the resulting scroll event, so they unpin with no race
    // against the per-frame auto-scroll.
    const handleWheel = (e: WheelEvent) => {
      if (e.deltaY < 0) unpinFollow();
    };
    const handleTouchMove = () => unpinFollow();

    handleScroll();
    container.addEventListener("scroll", handleScroll, { passive: true });
    container.addEventListener("wheel", handleWheel, { passive: true });
    container.addEventListener("touchmove", handleTouchMove, { passive: true });
    // When the container itself resizes - the context-tags block opening or
    // collapsing on send, the textarea growing, a window resize - the bottom
    // moves under us. Keep the latest turn in view while we're still following.
    const resizeObserver = new ResizeObserver(() => {
      if (pinnedToBottom.current) {
        container.scrollTop = container.scrollHeight;
      }
    });
    resizeObserver.observe(container);
    // The same when what is inside it grows without a new message: the text
    // reflowing once its font arrives, a picture or a formula finishing its
    // layout. Otherwise a chat that opened at the bottom ends up a line or
    // two short of it, with the last answer's actions cut off.
    if (container.firstElementChild) {
      resizeObserver.observe(container.firstElementChild);
    }
    // The container exists only once the chat has loaded; on that first attach
    // (a fresh open or a page refresh) land at the bottom - the latest turn -
    // instead of the top. rAF waits for layout so scrollHeight is final.
    pinnedToBottom.current = true;
    setShowJumpButton(false);
    requestAnimationFrame(() => {
      container.scrollTop = container.scrollHeight;
    });
    return () => {
      container.removeEventListener("scroll", handleScroll);
      container.removeEventListener("wheel", handleWheel);
      container.removeEventListener("touchmove", handleTouchMove);
      resizeObserver.disconnect();
    };
    // Key off chatLoading, NOT initialLoading: the chat renders `null` until
    // chatLoading flips false (~120ms after initialLoading), so the scroll
    // container only mounts then. Re-running on initialLoading fired while the
    // component was still null - the effect bailed (no container), never
    // attaching the scroll/wheel/touch listeners or scrolling to the bottom.
  }, [chatLoading]);

  // Keep the ref in sync synchronously so async handlers read the latest thread.
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // Mirror the compaction state so the async send/compact paths read it fresh.
  useEffect(() => {
    contextSummaryRef.current = contextSummary;
  }, [contextSummary]);
  useEffect(() => {
    compactedCountRef.current = compactedCount;
  }, [compactedCount]);

  // Mirror the abort controller so the unmount cleanup can reach it.
  useEffect(() => {
    abortControllerRef.current = abortController;
  }, [abortController]);

  // Mirror the conversation id synchronously for the save path.
  useEffect(() => {
    currentConvIdRef.current = currentConversationId;
  }, [currentConversationId]);

  // On unmount (chat closed by ANY path, not just the close button) stop
  // everything in flight - abort the stream and cancel the pending persist
  // write - so nothing sets state after unmount or leaks a request/timer.
  useEffect(
    () => () => {
      abortControllerRef.current?.abort();
      if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
    },
    []
  );

  // Keep a light copy of the open chat for "where I was" - DEBOUNCED so the
  // ~33fps streaming setMessages can't thrash storage, and with the heavy
  // per-turn contextContent stripped (the DB v2 snapshot is the source of truth
  // for materials; keeping full PDF text here janked the main thread and risked
  // a QuotaExceededError mid-render). The conversation id goes with it so a
  // reopen targets the existing row instead of forking a duplicate.
  useEffect(() => {
    // Before anything else: an emptied thread (a new chat) must also call
    // off a write that was waiting, or the chat that was just left is put
    // back half a second later and returns on the next refresh.
    if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
    // Not before the chat to open has been decided: the screen starts empty,
    // and that is not yet a chat to keep or one to forget.
    if (!decided) return;
    // Nothing said and nothing attached: there is no chat to come back to.
    // (A new chat about a class is kept, empty as it is. It is the chat that
    // is open, and the Ask tab has to find it.)
    if (messages.length === 0 && selectedClasses.length === 0) {
      forgetKeptChat();
      return;
    }
    const writing = messages.some((m) => m.isStreaming);
    persistTimerRef.current = setTimeout(
      () => {
        const persistable = messages
          .filter(
            (m) => !(m.type === "assistant" && m.isStreaming && !m.content)
          )
          .map((m) => {
            const clean = m.isStreaming ? { ...m, isStreaming: false } : m;
            // Without the material or the files' contents: a photo alone can
            // be larger than everything this store may hold. The saved
            // conversation has them (see hydrate).
            return clean.contextContent || clean.files?.length
              ? {
                  ...clean,
                  contextContent: "",
                  files: storedFiles(clean.files, false),
                }
              : clean;
          });
        writeKept({
          messages: persistable,
          selectedClasses,
          selectedFiles,
          sessionId: currentSessionId,
          conversationId: currentConversationId,
          contextSummary,
          compactedCount,
          scopeClassId,
          // The class's files had not been read yet when this was written.
          attachPending: attachClassFiles,
          timestamp: Date.now(),
        });
        // Half a second's wait only while an answer is being written, to keep
        // a write off every word. Otherwise at once: a refresh in the half
        // second after a question failed opened an empty chat, and the
        // question, with its Try again, was only in Past chats.
      },
      writing ? 500 : 0
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    messages,
    selectedClasses,
    selectedFiles,
    currentSessionId,
    currentConversationId,
    contextSummary,
    compactedCount,
    scopeClassId,
    attachClassFiles,
    decided,
  ]);

  useEffect(() => {
    // Follow new/updated messages, but only while pinned - followToBottom
    // no-ops when the user has scrolled up, so they're never dragged back.
    followToBottom();
  }, [messages]);

  useEffect(() => {
    setDecided(true);
    if (conversationId) {
      loadSpecificConversation(conversationId);
      // The header takes the conversation's title from the list.
      fetchChatHistory();
      return;
    }

    // The chat that was open, if it is still fresh. The Ask tab, a refresh
    // and the next visit come back to it. So does "Ask about this class"
    // when that chat is already this class's. From anywhere else, "Ask about
    // this class" starts a new chat with the class attached, and that one
    // becomes the open chat: the one it replaces is in Past chats, where
    // every chat is.
    const kept = readKept();
    const keptScope: string | null = kept?.scopeClassId ?? null;
    if (kept && (!initialClassId || keptScope === initialClassId)) {
      setMessages(kept.messages);
      setSelectedClasses(
        Array.isArray(kept.selectedClasses) ? kept.selectedClasses : []
      );
      setSelectedFiles(
        Array.isArray(kept.selectedFiles) ? kept.selectedFiles : []
      );
      setContextSummary(kept.contextSummary || "");
      setCompactedCount(Number(kept.compactedCount) || 0);
      setScopeClassId(keptScope);
      if (kept.attachPending && keptScope) setAttachClassFiles(true);
      // Restore the session + conversation so a continued turn updates the
      // existing row instead of inserting a duplicate.
      if (kept.sessionId) setCurrentSessionId(kept.sessionId);
      if (kept.conversationId) {
        setCurrentConversationId(kept.conversationId);
        hydrate(kept.conversationId);
      }
      lastPromptRef.current = 0;
      setInitialLoading(false);
      // The header takes the conversation's title from the list.
      fetchChatHistory();
      return;
    }

    setInitialLoading(false);
    setMessages([]);
    setSelectedFiles([]);
    if (initialClassId) {
      setSelectedClasses([initialClassId]);
      setScopeClassId(initialClassId);
      setAttachClassFiles(true);
      // Kept at once, not after the usual half second: pressing the Ask tab
      // straight away has to find this chat and not the one before it.
      writeKept({
        messages: [],
        selectedClasses: [initialClassId],
        selectedFiles: [],
        sessionId: currentSessionId,
        conversationId: null,
        contextSummary: "",
        compactedCount: 0,
        scopeClassId: initialClassId,
        attachPending: true,
        timestamp: Date.now(),
      });
    } else {
      setSelectedClasses([]);
      setScopeClassId(null);
    }

    fetchChatHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialClassId, conversationId]);

  const fetchChatHistory = async () => {
    setHistoryLoading(true);
    try {
      const user = await currentUser();
      // Nobody to ask as: the session could not be renewed just now.
      if (!user) throw new Error("no session");

      // Titles and dates only. This runs after every message, and the text of
      // every past conversation is far more than a list of titles needs.
      const query = supabase
        .from("conversations")
        .select(
          "id, class_id, created_at, updated_at, title, session_id, classes(name)"
        )
        .eq("user_id", user.id)
        .order("updated_at", { ascending: false });

      // Every chat, wherever this one was started. Opened from a class, the
      // list used to hold that class's chats only: someone with a long
      // history pressed "Ask about this class" and found Past chats empty.
      // (Each row says which class it is about.)
      const { data, error } = await query;

      if (error) throw error;

      setChatHistory(
        (data as any[]).map((conv) => ({
          ...conv,
          title: conv.title || "Conversation",
        }))
      );
      setHistoryFailed(false);
    } catch (error) {
      console.error("Error fetching chat history:", error);
      // What is already listed stays. A refresh that failed used to empty
      // the list, and the panel then said there had never been any chats.
      setHistoryFailed(true);
    } finally {
      setHistoryLoading(false);
    }
  };

  // The quick copy kept in this browser paints a thread at once, but it has
  // no room for the material each turn carried. The saved conversation does.
  // Read it and give the turns their material back, so that a follow-up
  // question is still sent with the notes the conversation is about. The
  // thread on screen is not replaced: it may be a turn ahead of what was
  // saved.
  const hydrate = (id: string) => {
    const work = (async () => {
      try {
        const { data, error } = await supabase
          .from("conversations")
          .select("id, messages_metadata")
          .eq("id", id)
          .maybeSingle();
        if (error || !data) return;
        const stored = messagesFromConv(data);
        if ((currentConvIdRef.current ?? id) !== id) return;
        const merged = restoreMaterial(messagesRef.current ?? [], stored);
        messagesRef.current = merged;
        setMessages(merged);
      } catch (e) {
        console.warn("Could not restore the conversation's material:", e);
      }
    })();
    hydratingRef.current = work;
    void work.finally(() => {
      if (hydratingRef.current === work) hydratingRef.current = null;
    });
  };

  /**
   * The chat named in the address could not be read, or is not there. The
   * screen is then an empty chat, and it must not stay pointed at that
   * conversation. Left pointed at it, the next question was saved over
   * everything stored in it: a conversation of twenty-four messages became
   * the one question and its answer (reproduced). And when the conversation
   * was gone, every answer after that was "saved" into a row that did not
   * exist, which the database reports as a success.
   */
  const unpoint = (id: string, kind: "unread" | "gone") => {
    currentConvIdRef.current = null;
    setCurrentConversationId(null);
    setOpenProblem({ id, kind });
  };

  const loadSpecificConversation = async (id: string) => {
    try {
      setInitialLoading(true);

      const { data, error } = await supabase
        .from("conversations")
        .select("*")
        .eq("id", id)
        .maybeSingle();

      if (error) throw error;

      if (data) {
        // If this conversation has a session_id, fetch all conversations in the same session
        // and combine their turns so the full session history is loaded (enables continuation)
        let sessionConversations = [data];
        if (data.session_id) {
          try {
            const { data: sessionRows, error: sessionError } = await supabase
              .from("conversations")
              .select("*")
              .eq("session_id", data.session_id)
              .eq("user_id", data.user_id)
              .order("created_at", { ascending: true });

            if (!sessionError && sessionRows && sessionRows.length) {
              sessionConversations = sessionRows;
            }
          } catch (e) {
            console.warn("Error fetching session conversations:", e);
          }
        }

        // Combine all rows into a single ordered messages array
        const messageArray: ChatMsg[] = [];
        for (const conv of sessionConversations as any[]) {
          messageArray.push(...messagesFromConv(conv));
        }

        // Re-pin before committing so the [messages] effect snaps to the latest
        // turn immediately (no flash if the user had scrolled up earlier).
        pinnedToBottom.current = true;
        setMessages(messageArray);
        // The size of the last request belonged to whatever was open before.
        lastPromptRef.current = 0;
        if (sessionConversations.length === 1) {
          setContextSummary(summaryFromConv(sessionConversations[0]));
          setCompactedCount(compactedCountFromConv(sessionConversations[0]));
        } else {
          setContextSummary("");
          setCompactedCount(0);
        }
        setCurrentConversationId(id);
        setOpenProblem(null);
        setCurrentSessionId(data.session_id || `session-${Date.now()}`);
        setScopeClassId(data.class_id ?? null);
        setAttachClassFiles(false);

        if (data.context_classes) {
          setSelectedClasses(data.context_classes);
        }
        if (data.context_files) {
          setSelectedFiles(data.context_files);
        }

        // Scroll to bottom after loading conversation
        setTimeout(pinAndScrollToBottom, 100);
      } else {
        setMessages([]);
        unpoint(id, "gone");
      }
    } catch (error) {
      console.error("Error fetching conversation:", error);
      setMessages([]);
      unpoint(id, "unread");
    } finally {
      setInitialLoading(false);
    }
  };

  // Tag selection is handled by `handleTagSelection` defined below (keeps modal control with TagSelector)

  const buildAIContext = async (
    // What to read: what is chosen in the message box, or the classes and
    // files of a turn that is being tried again.
    classIds: string[] = selectedClasses,
    fileIds: string[] = selectedFiles,
    // The names those files had, for the ones that are gone by now.
    named: { id: string; name?: string }[] = []
  ) => {
    // Build a clear, delimited context block. This returns a short string
    // describing which classes and files are active. If nothing is selected,
    // return an empty string so the assistant behaves as a general chat model.
    try {
      if (!classIds.length && !fileIds.length)
        return { text: "", images: [] as any[], unread: [] as Unread };
      // As they stand now, not as they stood when this send began: a turn
      // tried again may have waited for them (see handleSendMessage).
      const allClasses = allClassesRef.current;

      const parts: string[] = [];
      // Tagged images (resolved to base64) are returned separately and sent as
      // vision inputs, since they have no text to put in the context string.
      const images: any[] = [];
      // Files that were chosen and could not be fetched or read. Lumi is told
      // in the request; the person is told on screen (see `couldNotRead`).
      const unread: string[] = [];
      // Name the classes in play, so a class with nothing readable in it still
      // tells Lumi what the student is studying.
      const classNames = classIds
        .map((classId) => allClasses.find((c) => c.id === classId)?.name)
        .filter(Boolean);
      if (classNames.length) {
        parts.push(
          `${classNames.length === 1 ? "Class" : "Classes"}: ${classNames.join(", ")}`
        );
      }

      // Read every selected file, then fit them together to one request's
      // budget (see budget.ts): a class with several long PDFs must not
      // cost a day's allowance or outgrow the upload limit in one question.
      if (fileIds.length) {
        const read: {
          key: string;
          label: string;
          name: string;
          text: string;
          images: AIImagePart[];
          note: string;
        }[] = [];
        // Use for..of so we can await inside the loop when fetching content
        for (const fileId of fileIds) {
          let found = false;
          for (const cls of allClasses) {
            const fileObj = cls.files?.find((f: any) => f.id === fileId);
            if (!fileObj) continue;
            found = true;
            const entry = {
              key: String(fileObj.id),
              label: `=== ${fileObj.name} (${cls.name}) ===`,
              name: fileObj.name as string,
              text: "",
              images: [] as AIImagePart[],
              note: "",
            };
            // Resolve the file into text and/or vision images via the shared
            // resolver (text/code, PDF text + figures, scanned PDFs, docx,
            // pptx, web images, HEIC, and a text sniff for unknown types).
            try {
              const { url, error } = await getFilePublicUrl(
                "files",
                fileObj.path
              );
              if (url && !error) {
                const resp = await fetch(url);
                if (resp.ok) {
                  const blob = await resp.blob();
                  const resolved = await resolveFileForAI(
                    blob,
                    fileObj.name || "file"
                  );
                  entry.text = resolved.text;
                  entry.images = resolved.images;
                  if (!resolved.text.trim() && !resolved.images.length) {
                    entry.note =
                      resolved.note ||
                      `[${fileObj.type || "file"} - no readable content]`;
                  }
                } else {
                  entry.note = `[Could not fetch file: HTTP ${resp.status}]`;
                  unread.push(entry.name);
                }
              } else {
                entry.note = "[Could not generate URL for file]";
                unread.push(entry.name);
              }
            } catch {
              entry.note = "[Error reading file]";
              unread.push(entry.name);
            }
            read.push(entry);
            break;
          }
          if (!found) {
            // Deleted since the turn was first sent. It is said, like any
            // other file that could not be read.
            const gone = named.find((file) => file.id === fileId);
            if (gone?.name) unread.push(gone.name);
          }
        }

        const fitted = fitMaterials(read);
        for (const file of read) {
          parts.push(file.label);
          const text = fitted.texts.get(file.key) ?? "";
          if (text.trim()) parts.push(text);
          const pictures = fitted.images.get(file.key) ?? [];
          if (pictures.length) {
            parts.push(picturesNote(pictures.length, file.name));
            for (const img of pictures) {
              images.push({
                name: file.name,
                type: img.type,
                base64: img.base64,
              });
            }
          }
          if (file.note) parts.push(file.note);
        }
        if (fitted.sampled) {
          parts.push(
            '[This material is long, so only excerpts from across it are included; "[...]" marks where text was left out. If the answer may sit in a part that was left out, say so.]'
          );
        }
      }

      return { text: parts.join("\n\n"), images, unread: unread as Unread };
    } catch (err) {
      console.error("Error building AI context:", err);
      return { text: "", images: [] as any[], unread: "all" as Unread };
    }
  };

  // Folding a long conversation. When one request has grown past COMPACT_AT
  // tokens, the oldest turns are replaced, in what is SENT, by running notes
  // of what was said, and the boundary moves forward. The visible thread is
  // never touched: the student keeps their whole conversation. The material
  // those turns carried is not summarised; it is still sent word for word
  // (see pinnedMaterial). Runs after a turn is saved; on any failure nothing
  // changes and the full conversation keeps being sent.
  const maybeCompact = useCallback(async () => {
    if (compactingRef.current) return;
    const all = Array.isArray(messagesRef.current) ? messagesRef.current : [];
    // The conversation being folded; if it changes while the notes are being
    // written (another chat opened, a new one started) the result is dropped.
    const startConvId = currentConvIdRef.current ?? currentConversationId;
    // The model would not write notes for this conversation. It is not asked
    // again: the same turns would be sent after every question from here
    // on, declined each time, and paid for each time, with nothing shown.
    // The conversation is sent whole instead, as when folding fails.
    if (declinedFoldRef.current?.conv === startConvId) return;
    const prevCompacted = Math.min(
      Math.max(0, compactedCountRef.current),
      all.length
    );

    // What the last request really sent, as the server counted it. Before a
    // reopened chat's first reply there is no count yet, so estimate.
    const sent =
      lastPromptRef.current ||
      estimatedPrompt(all, prevCompacted, contextSummaryRef.current);
    // The newest turns stay word for word; everything older is folded.
    const newCompacted = foldPoint(all, prevCompacted, sent);
    const toCompact = all.slice(prevCompacted, newCompacted);
    if (toCompact.length < 1) return; // nothing new to fold

    compactingRef.current = true;
    const arranged = movedRef.current;
    try {
      // Only what was said goes into the notes; attached material is kept
      // whole (see history.ts).
      const turns = dialogue(all, prevCompacted, newCompacted);
      if (!turns.length) return;

      const newSummary = await summarizeConversation(
        turns,
        contextSummaryRef.current,
        () => {
          declinedFoldRef.current = { conv: startConvId };
        }
      );
      if (!newSummary) return; // fail open: keep sending the full thread

      // Bail if the user switched/reset conversations while we summarized.
      const convId = currentConvIdRef.current ?? currentConversationId;
      if (convId !== startConvId) return;
      // The boundary sits in the stable prefix (turns only append), so it's still
      // valid against the live thread. Bail if the thread somehow shrank past it.
      // The one thing that takes turns out from further up is a failed
      // question being asked again (see handleRetry). The boundary worked
      // out above is then a count of a thread that no longer stands, so
      // these notes are dropped and the next turn tries again.
      if (movedRef.current !== arranged) return;
      const live = Array.isArray(messagesRef.current)
        ? messagesRef.current
        : all;
      if (live.length < newCompacted) return;

      const cleanSummary = stripEmDash(newSummary);
      contextSummaryRef.current = cleanSummary;
      setContextSummary(cleanSummary);
      compactedCountRef.current = newCompacted;
      setCompactedCount(newCompacted);
      // The next request is smaller; its own count will replace this one.
      lastPromptRef.current = 0;
      // The thread is intentionally NOT modified - it stays fully visible.
      if (convId) {
        const payload = buildConversationPayload(
          live,
          cleanSummary,
          newCompacted
        );
        const { error: compactErr } = await supabase
          .from("conversations")
          .update({
            question: payload.question,
            answer: payload.answer,
            messages_metadata: payload.messages_metadata,
            updated_at: new Date().toISOString(),
          })
          .eq("id", convId);
        if (compactErr)
          console.warn("Error persisting compaction:", compactErr);
      }
    } catch (e) {
      console.warn("Compaction failed (keeping full payload):", e);
    } finally {
      compactingRef.current = false;
    }
  }, [currentConversationId]);

  const handleSendMessage = async (
    message: string,
    files: any[] = [],
    retryMsg: ChatMsg | null = null
  ) => {
    if (!retryMsg && !message.trim() && files.length === 0) return;
    // One answer at a time. The composer already holds a second question
    // back while the first is answered; this is for anything that reaches
    // here another way.
    if (activeSendRef.current) return;
    const me = Symbol("send");
    activeSendRef.current = me;
    const gen = threadGenRef.current;
    setLoading(true);
    // A question asked where a chat could not be opened starts a new chat,
    // at an address that no longer names the old one.
    if (openProblem) {
      setOpenProblem(null);
      if (window.history?.replaceState) {
        const url = new URL(window.location.href);
        url.searchParams.delete("c");
        window.history.replaceState({}, "", url.toString());
      }
    }
    // A thread just restored from the browser's quick copy is still getting
    // its material back (see hydrate). That takes a moment; without it this
    // question would go out with none of the notes the earlier turns
    // carried. It never holds a question up for long.
    if (hydratingRef.current) {
      await Promise.race([
        hydratingRef.current,
        new Promise((resolve) => setTimeout(resolve, 4000)),
      ]);
      // The chat was changed for another during the wait: the question
      // belonged to the one that was left.
      if (gen !== threadGenRef.current) {
        leftRef.current.delete(me);
        return;
      }
    }
    // Holds the rotating-status interval so it can be cleared on first token,
    // completion, error, or abort (declared out here so `finally` can reach it).
    let statusTimer: ReturnType<typeof setInterval> | null = null;
    // Handle for the smooth-streaming animation frame (same reason: `finally`
    // must be able to cancel it on any exit path so it can't leak a render loop).
    let smoothRaf: number | null = null;
    try {
      // Prior turns (for the history payload), the user-message id, and whether
      // any class/files are tagged - set up one way for a fresh send, another
      // for a retry of an existing message.
      let priorMessages: ChatMsg[];
      let hasTaggedContext: boolean;
      let userMessageId: string;

      if (retryMsg) {
        // Retry: the caller already removed the error message. Reuse the
        // existing user message (don't add a new one) and re-run its turn from
        // its stored content/files/context, so the conversation just continues.
        message = retryMsg.content;
        files = retryMsg.files || [];
        userMessageId = retryMsg.id;
        const all = Array.isArray(messagesRef.current)
          ? messagesRef.current
          : messages;
        const idx = all.findIndex((m) => m.id === retryMsg.id);
        priorMessages = idx >= 0 ? all.slice(0, idx) : [...all];
        hasTaggedContext = !!(
          (retryMsg.contextContent && retryMsg.contextContent.trim()) ||
          (retryMsg.contextFiles && retryMsg.contextFiles.length)
        );
      } else {
        // Snapshot prior turns BEFORE adding this one, so the history payload
        // (built after the async context read below) doesn't double-count this
        // message - which is also sent separately via the `message` argument.
        priorMessages = Array.isArray(messagesRef.current)
          ? [...messagesRef.current]
          : [...messages];

        // What was attached to this message goes through the same ceiling as
        // class material, so a few long documents can't make one question
        // cost a day's allowance. What is kept here is what is sent, now and
        // when the turn is replayed.
        const attached = fitUploads(files);
        files = attached.uploads;
        if (attached.sampled) {
          toast(
            "That was more than Lumi can read in one message, so it is working from part of it."
          );
        }

        // Build context files metadata for display (fast - just names/ids)
        const contextFiles: any[] = [];

        // Add tagged files from selected context
        selectedFiles.forEach((fileId) => {
          for (const cls of allClasses) {
            const fileObj = cls.files?.find((f: any) => f.id === fileId);
            if (fileObj) {
              contextFiles.push({
                id: fileObj.id,
                name: fileObj.name,
                type: fileObj.type,
                source: "context", // tagged via context selector
                className: cls.name,
                classId: cls.id,
              });
              break;
            }
          }
        });

        hasTaggedContext =
          selectedFiles.length > 0 || selectedClasses.length > 0;

        userMessageId = nextMessageId("user");
        const userMessage = {
          type: "user",
          content: message,
          files: files, // Locally uploaded files
          contextFiles: contextFiles, // Tagged files from context selector
          selectedClasses: [...selectedClasses], // Store which classes were selected
          selectedFiles: [...selectedFiles], // Store which files were selected
          contextContent: "", // resolved after the async context read below
          id: userMessageId,
        };

        // Render the user's message + loading state IMMEDIATELY - before the
        // possibly slow file fetch + PDF extraction - so sending feels instant
        // instead of frozen for a couple of seconds.
        setMessages((prev) => [...prev, userMessage]);

        // Clear all context immediately after sending (hide active context area)
        setUploadedLocalFiles([]);
        setSelectedClasses([]);
        setSelectedFiles([]);
      }

      setLoading(true);

      // Sending a new message always re-pins and snaps to the bottom.
      pinAndScrollToBottom();

      // Create a new AbortController for this request
      const controller = new AbortController();
      // In the ref at once as well: leaving the chat stops this answer
      // through it, and must not have to wait for the next render.
      abortControllerRef.current = controller;
      setAbortController(controller);

      const aiMessageId = nextMessageId("ai");
      // Rotate the thinking-bubble label through a few natural phrases so the
      // wait feels alive in every phase - reading tagged files first (if any),
      // then the model composing - until the first token streams in.
      let statusPhase: "reading" | "thinking" = hasTaggedContext
        ? "reading"
        : "thinking";
      const firstLabel = randomPhrase(
        statusPhase === "reading" ? READING_PHRASES : THINKING_PHRASES
      );
      setMessages((prev) => [
        ...prev,
        {
          type: "assistant",
          content: "",
          id: aiMessageId,
          isStreaming: true,
          statusLabel: firstLabel,
        },
      ]);

      statusTimer = setInterval(() => {
        const arr =
          statusPhase === "reading" ? READING_PHRASES : THINKING_PHRASES;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === aiMessageId
              ? { ...m, statusLabel: randomPhrase(arr, m.statusLabel) }
              : m
          )
        );
      }, 1400);

      // Resolve the context: a retry reuses what the original message already
      // resolved; a fresh send does the (possibly slow) file fetch + PDF
      // extraction now, with the message + rotating indicator already on screen.
      //
      // Except where that first read came back short (see needsReading):
      // then the turn's own files are read again now.
      const reread =
        !!retryMsg &&
        needsReading(retryMsg, !!sentImages.get(retryMsg.id)?.length);
      if (reread && !materialKnownRef.current) {
        // Straight after a refresh the classes and their files may still be
        // on their way. Read before they are known, every file would count
        // as gone.
        for (let waited = 0; waited < 4000; waited += 100) {
          if (materialKnownRef.current) break;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
      }
      const turn = retryMsg && reread ? taggedOf(retryMsg) : null;
      const ctx = turn
        ? await buildAIContext(
            turn.classes,
            turn.files,
            retryMsg?.contextFiles ?? []
          )
        : retryMsg
          ? {
              text: retryMsg.contextContent || "",
              images: [] as any[],
              unread: [] as Unread,
            }
          : await buildAIContext();
      const messageContext = ctx.text;
      const missed = ctx.unread === "all" || ctx.unread.length > 0;
      // Material that could not be read is said to the person, not only to
      // Lumi. Otherwise the answer comes from general knowledge and reads as
      // if it came from their notes.
      if (missed) toast(couldNotRead(ctx.unread));

      // Reading done: persist the resolved context onto the user message and
      // move the rotating label into its "thinking" phase for the rest of the wait.
      statusPhase = "thinking";
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id === userMessageId)
            return {
              ...m,
              contextContent: messageContext,
              // Kept with the turn, so that trying it again reads these
              // again and does not go out without them a second time.
              unread: missed ? ctx.unread : undefined,
            };
          if (m.id === aiMessageId)
            return {
              ...m,
              statusLabel: randomPhrase(THINKING_PHRASES, m.statusLabel),
            };
          return m;
        })
      );

      const context = messageContext;
      // Tagged images were resolved to base64 in buildAIContext; send them as
      // vision inputs alongside any uploaded files so the model can see them.
      const apiFiles = ctx.images.length ? [...files, ...ctx.images] : files;
      // Keep this turn's images at hand: follow-up questions carry them again
      // (see the history below), and a retry of this turn sends them again.
      //
      // A turn tried again sends the pictures it first went out with, all of
      // them: what was kept for it. What its files still hold may be only a
      // part (an uploaded photo, and not the pages of the class material
      // that went with it), and sending that part used to replace what was
      // kept, so the rest was gone from every later question as well.
      const own = imageParts(apiFiles);
      const kept =
        retryMsg && !reread ? (sentImages.get(userMessageId) ?? []) : [];
      const fromKept = kept.length > own.length;
      const turnImages = fromKept ? kept : own;
      if (turnImages.length) rememberImages(userMessageId, turnImages);

      let fullResponse = "";

      // Smooth streaming. The model's text arrives in variable-size network bursts,
      // which paint as blocky jumps. Decouple arrival from display: tokens land
      // in `streamTarget`, and an animation-frame loop releases characters toward
      // it at a steady, self-balancing rate - it absorbs bursts and settles to
      // the model's own pace, so the text flows instead of snapping in blocks.
      let streamTarget = "";
      let streamShown = 0;
      let lastFrameTs = 0;
      const FRAME_MIN_MS = 28; // cap the re-render / markdown reparse to ~33fps
      const renderSmooth = (ts: number) => {
        smoothRaf = null;
        // Stopped, or the chat was left: nothing more is drawn.
        if (controller.signal.aborted) return;
        if (
          ts - lastFrameTs >= FRAME_MIN_MS &&
          streamShown < streamTarget.length
        ) {
          lastFrameTs = ts;
          const remaining = streamTarget.length - streamShown;
          // Release a fraction of the backlog (min a few chars, capped) so it
          // catches up after a burst without dumping a whole block in one frame.
          const step = Math.min(80, Math.max(2, Math.ceil(remaining / 5)));
          streamShown = Math.min(streamTarget.length, streamShown + step);
          // The first painted character is the cue to stop the rotating label.
          if (statusTimer) {
            clearInterval(statusTimer);
            statusTimer = null;
          }
          const display = streamTarget.slice(0, streamShown);
          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === aiMessageId ? { ...msg, content: display } : msg
            )
          );
        }
        // Follow every frame (cheap, separate from the throttled reparse) so the
        // view stays glued to the bottom even between the ~33fps repaints.
        followToBottom();
        if (streamShown < streamTarget.length) {
          smoothRaf = requestAnimationFrame(renderSmooth);
        }
      };
      const ensureSmooth = () => {
        if (smoothRaf == null && streamShown < streamTarget.length) {
          smoothRaf = requestAnimationFrame(renderSmooth);
        }
      };

      // The earlier turns, as they are sent: everything after the folding
      // boundary word for word (with the images those turns carried, while
      // they fit), and the notes and material that stand in for the rest.
      // See history.ts.
      const { history: trimmedHistory, lead } = buildHistory({
        prior: priorMessages,
        folded: compactedCountRef.current,
        notes: contextSummaryRef.current,
        imagesOf: (id) => sentImages.get(id),
        imageBytes: turnImages.reduce(
          (sum, part) =>
            sum + (part.type === "image" ? part.dataUrl.length : 0),
          0
        ),
        imageCount: turnImages.length,
      });
      // With no earlier turn left to carry them, they go in front of this one.
      if (lead) message = `${lead}\n\n${message}`;

      const response = await fetchStreamingResponse(
        message,
        context,
        (token, opts) => {
          if (opts?.reset) {
            // The server flagged a web search: whatever streamed so far was a
            // preamble, not the answer. Drop it (text + buffer) and fall back to
            // the thinking indicator until the real answer streams. (With
            // adaptive thinking on, the search decision is hidden, so it's rare.)
            fullResponse = "";
            streamTarget = "";
            streamShown = 0;
            lastFrameTs = 0;
            if (smoothRaf != null) {
              cancelAnimationFrame(smoothRaf);
              smoothRaf = null;
            }
            // Show a fresh "thinking" label again (the rotation timer was
            // cleared when the preamble's first char painted, so reset the
            // label rather than leave it frozen on a stale value).
            setMessages((prev) =>
              prev.map((msg) =>
                msg.id === aiMessageId
                  ? {
                      ...msg,
                      content: "",
                      statusLabel: randomPhrase(THINKING_PHRASES),
                    }
                  : msg
              )
            );
            return;
          }
          // Feed the buffer; the animation-frame loop paints it smoothly and
          // stops the rotating label as it lands the first character.
          fullResponse += token;
          streamTarget = stripEmDash(fullResponse);
          ensureSmooth();
        },
        controller.signal,
        trimmedHistory,
        // Uploaded files and any tagged images, as vision inputs. A retry
        // sends the pictures kept for the turn, in place of its files' own.
        fromKept
          ? [
              ...apiFiles.map(withoutPictures),
              {
                images: kept.map((part) =>
                  part.type === "image" ? { base64: part.dataUrl } : {}
                ),
              },
            ]
          : apiFiles,
        // Web search only when it is switched on: each search costs money.
        {
          mode: carefulRef.current ? "careful" : "quick",
          webSearch: webSearchOnRef.current,
        }
      );
      // The chat may have been left for another while this answer was on
      // its way (see leaveThread). Then nothing on screen is this send's to
      // touch: it finishes by saving the thread it was handed.
      const left = leftRef.current.get(me) ?? null;
      leftRef.current.delete(me);
      const stopped = controller.signal.aborted;
      if (!left && typeof response.prompt === "number" && response.prompt > 0) {
        lastPromptRef.current = response.prompt;
      }
      // Out of room, or paused by the server part-way through its searches.
      const cutOff =
        response.stop === "max_tokens" ||
        response.stop === "pause_turn" ||
        response.stop === "model_context_window_exceeded";

      // Final clean: strip any em dashes the model slipped in. Nothing is
      // cut from the answer by its wording. (A line that opened "Sure, ..."
      // used to be dropped here; in 654 answers on the evals the new
      // instructions never produced one, while a real first line such as
      // "Oklahoma City." or "AI stands for..." matched the pattern and would
      // have been deleted.)
      //
      // Stopped part-way, the answer is what was on screen at that moment.
      // (The rest of what had arrived used to land in one piece just after
      // Stop was pressed, so the answer went on growing.)
      fullResponse = stopped
        ? streamTarget.slice(0, streamShown).trim()
        : stripEmDash(fullResponse).trim();

      // Stop the smooth-streaming loop and snap to the final, sanitized text
      // (any small remaining buffer lands at once now that the reply is done).
      if (smoothRaf != null) {
        cancelAnimationFrame(smoothRaf);
        smoothRaf = null;
      }

      if (!left) {
        // Update the streaming message in state to the sanitized content
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === aiMessageId ? { ...msg, content: fullResponse } : msg
          )
        );

        // Clear the controller after the response is complete (unless a
        // later question has put its own there since Stop was pressed).
        setAbortController((current) =>
          current === controller ? null : current
        );
      }

      const baseArr = left
        ? left.thread
        : Array.isArray(messagesRef.current)
          ? messagesRef.current
          : messages;

      // A turn can end without an error and without a word (all of its room
      // went on working the problem out, say). Saved as it is, that is an
      // empty bubble with no way to ask again, so it is treated as a failure.
      const failure =
        response.error && response.error !== "aborted"
          ? {
              error: response.error as string,
              errorType: response.errorType || "general",
            }
          : !response.error && !fullResponse
            ? { error: NO_ANSWER, errorType: "api" }
            : null;

      let finalThread: ChatMsg[];
      if (failure) {
        // A truncated reply ("cut off") still streamed real text the user
        // watched appear. Keep that partial bubble (as an abort does) and add
        // the error beneath it for the retry affordance, rather than deleting
        // the answer wholesale. A hard error with no partial drops the empty
        // bubble.
        const hasPartial = !!fullResponse.trim();
        const errorMsg: ChatMsg = {
          type: "error",
          content: failure.error,
          id: nextMessageId("error"),
          errorType: failure.errorType,
        };
        const cleaned = hasPartial
          ? baseArr.map((msg) =>
              msg.id === aiMessageId
                ? { ...msg, isStreaming: false, content: fullResponse }
                : msg
            )
          : baseArr.filter((msg) => msg.id !== aiMessageId);
        finalThread = cleaned.concat(errorMsg);
      } else {
        // Success or aborted: clear the streaming flag and keep any partial
        // text.
        finalThread = baseArr.map((msg) =>
          msg.id === aiMessageId
            ? { ...msg, isStreaming: false, content: fullResponse, cutOff }
            : msg
        );
      }
      if (!left) {
        // Sync the ref synchronously, so anything that reads the thread next
        // sees the finished turn regardless of when React commits it.
        messagesRef.current = finalThread;
        setMessages(finalThread);
        // The answer is on the page, so the next question can be written and
        // sent while this one is being saved. Saving a new chat includes
        // asking for its title, and Send used to spin for that second or two.
        if (activeSendRef.current === me) {
          activeSendRef.current = null;
          setLoading(false);
        }
      }
      // Which conversation this turn belongs to is settled here, before
      // anything is waited for. Read later, it could be the chat that was
      // opened in the meantime, and this turn would be saved over it.
      const convId = left
        ? left.convId
        : (currentConvIdRef.current ?? currentConversationId);
      // Still the thread on screen? Not if the chat was left while the
      // answer was being written, or since, while this was being saved.
      const bound = () => !left && threadGenRef.current === gen;

      // Always save conversation, even if aborted
      const user = await currentUser();

      // The row this turn is written to. It is let go of if the row turns
      // out not to be there (see below).
      let rowId = convId;
      // Saving is a function so that it can be run a second time: a save
      // that fails is said under the chat, and "Save now" is this again,
      // with the thread as it stands by then.
      const save = async (
        thread: ChatMsg[] = finalThread
      ): Promise<boolean> => {
        if (!user) return false;
        let saved = true;
        try {
          // The thread as this turn left it (the turn just sent, plus any
          // error message). buildConversationPayload produces the v2 ordered
          // metadata (source of truth on reload) and the index-aligned
          // question/answer columns.
          const currentMessages = thread;

          const payload = buildConversationPayload(
            currentMessages,
            contextSummaryRef.current,
            compactedCountRef.current
          );
          const allUserMessages = payload.question;
          const allAiResponses = payload.answer;
          const messagesMetadataJson = payload.messages_metadata;

          // Derive the turn's tags from the LAST user message (it captured them
          // at send time), NOT live state - live state is cleared on send, so a
          // retried turn would otherwise persist []. Only write the keys when
          // non-empty, so a follow-up turn doesn't clobber the saved tags.
          const lastUserMsg: any = [...currentMessages]
            .reverse()
            .find((m) => m.type === "user");
          const saveClasses: any[] = lastUserMsg?.selectedClasses || [];
          const saveFiles: any[] = lastUserMsg?.selectedFiles || [];
          const contextUpdate: {
            context_classes?: any[];
            context_files?: any[];
          } = {};
          if (saveClasses.length > 0)
            contextUpdate.context_classes = saveClasses;
          if (saveFiles.length > 0) contextUpdate.context_files = saveFiles;

          if (rowId) {
            // Update an explicitly-selected conversation

            const updatedConversation = {
              question: allUserMessages,
              answer: allAiResponses,
              updated_at: new Date().toISOString(),
              ...contextUpdate,
              messages_metadata: messagesMetadataJson,
            };

            // The row is asked for back, because the database calls an
            // update that matched no row a success.
            const { data: written, error: updateError } = await supabase
              .from("conversations")
              .update(updatedConversation)
              .eq("id", rowId)
              .select("id");

            if (updateError) {
              console.error("Error updating conversation:", updateError);
              saved = false;
            } else if (!written || written.length === 0) {
              // The conversation is not there to be written to (deleted on
              // another device, say). The thread is saved as a new one,
              // below. It used to be saved nowhere, with nothing to say so.
              rowId = null;
              if (bound()) {
                currentConvIdRef.current = null;
                setCurrentConversationId(null);
              }
            }
          }
          if (!rowId && saved) {
            // No explicit id: try to find an existing conversation for this session
            let existingConvId = null;
            try {
              const { data: found, error: foundErr } = await supabase
                .from("conversations")
                .select("id")
                .eq("session_id", currentSessionId)
                .eq("user_id", user.id)
                .limit(1)
                .maybeSingle();

              if (!foundErr && found && found.id) existingConvId = found.id;
            } catch (e) {
              console.warn(
                "Error looking up existing conversation by session:",
                e
              );
            }

            if (existingConvId) {
              const updatedConversation = {
                question: allUserMessages,
                answer: allAiResponses,
                updated_at: new Date().toISOString(),
                ...contextUpdate,
                messages_metadata: messagesMetadataJson,
              };

              const { error: updateErr } = await supabase
                .from("conversations")
                .update(updatedConversation)
                .eq("id", existingConvId);

              if (updateErr) {
                console.error(
                  "Error updating existing conversation:",
                  updateErr
                );
                saved = false;
              } else if (bound()) {
                currentConvIdRef.current = existingConvId;
                setCurrentConversationId(existingConvId);
              }
            } else if (!creatingConvRef.current.has(currentSessionId)) {
              // Set synchronously so a racing save sees it and skips, rather than
              // inserting a second brand-new conversation row.
              creatingConvRef.current.add(currentSessionId);
              try {
                const firstUser = currentMessages.find(
                  (m) => m.type === "user" && m.content && m.content.trim()
                );
                const firstAnswer = currentMessages.find(
                  (m) =>
                    m.type === "assistant" &&
                    !m.isStreaming &&
                    m.content &&
                    m.content.trim()
                );
                const title = await generateConversationTitle(
                  firstUser?.content || message,
                  firstAnswer?.content || fullResponse
                );

                const newConversation = {
                  class_id: scopeClassRef.current || null,
                  user_id: user.id,
                  question: allUserMessages,
                  answer: allAiResponses,
                  document_ids: [],
                  created_at: new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                  context_classes: saveClasses,
                  context_files: saveFiles,
                  session_id: currentSessionId,
                  title: title || "New conversation",
                  messages_metadata: messagesMetadataJson,
                };

                const { data, error } = await supabase
                  .from("conversations")
                  .insert(newConversation)
                  .select();
                if (error) {
                  console.error("Error saving conversation:", error);
                  saved = false;
                } else if (data && data[0] && bound()) {
                  currentConvIdRef.current = data[0].id;
                  setCurrentConversationId(data[0].id);
                  // A follow-up may have been asked and answered while the
                  // title was on its way. Its own save stood aside for this
                  // one (see creatingConvRef), so the row is brought up to
                  // date here.
                  //
                  // Not only a longer thread counts as changed. A first
                  // question that failed may have been tried again and
                  // answered in that time, which leaves as many turns as
                  // before: the saved chat then kept the failure, with the
                  // answer only on screen.
                  const latest = messagesRef.current ?? [];
                  const changed =
                    latest.length !== currentMessages.length ||
                    latest.some((m, i) => m.id !== currentMessages[i]?.id);
                  if (
                    changed &&
                    latest.length > 0 &&
                    !latest.some((m) => m.isStreaming)
                  ) {
                    const later = buildConversationPayload(
                      latest,
                      contextSummaryRef.current,
                      compactedCountRef.current
                    );
                    const { error: laterError } = await supabase
                      .from("conversations")
                      .update({
                        question: later.question,
                        answer: later.answer,
                        updated_at: new Date().toISOString(),
                        messages_metadata: later.messages_metadata,
                      })
                      .eq("id", data[0].id);
                    if (laterError) {
                      console.error("Error updating conversation:", laterError);
                      saved = false;
                    }
                  }
                }
              } finally {
                creatingConvRef.current.delete(currentSessionId);
              }
            }
          }

          // Refresh chat history to show updated conversation
          fetchChatHistory();
          // Talking to Lumi counts as studying today. Today and Progress read
          // that from the conversations, so their copy is now out of date.
          void queryClient.invalidateQueries({ queryKey: ["chat-days"] });

          // If this turn pushed the chat over the context limit, fold the
          // oldest turns into the summary (async, fail-open - never blocks).
          if (bound()) void maybeCompact();
        } catch (error) {
          console.error("Error handling conversation:", error);
          saved = false;
        }
        return saved;
      };
      const saved = await save();
      // A turn that failed already says so, in the thread, with a way to try
      // it again. This is for an answer that arrived and could not be kept.
      if (bound()) {
        setUnsaved(
          saved || failure
            ? null
            : { again: () => save(messagesRef.current ?? finalThread) }
        );
      } else if (!saved && !failure) {
        toast("Couldn't save the chat you just left.");
      }
    } catch (error) {
      console.error("Error sending message:", error);
      // If the chat has been left for another, the mistake has no thread of
      // its own left to be shown in.
      const gone = leftRef.current.has(me) || threadGenRef.current !== gen;
      // Don't show an error message if the request was aborted
      if (!gone && (error as { name?: string })?.name !== "AbortError") {
        // Keep a partial answer the user already watched stream in (freeze it);
        // drop only an empty in-flight bubble. Sync the ref so the persist
        // snapshot (and any later save/retry) matches what's on screen.
        const base = Array.isArray(messagesRef.current)
          ? messagesRef.current
          : messages;
        const errorMsg: ChatMsg = {
          type: "error",
          content: "Something went wrong before Lumi could answer. Try again.",
          id: nextMessageId("error"),
        };
        const next = base
          .filter(
            (m) => !(m.type === "assistant" && m.isStreaming && !m.content)
          )
          .map((m) =>
            m.type === "assistant" && m.isStreaming
              ? { ...m, isStreaming: false }
              : m
          )
          .concat(errorMsg);
        messagesRef.current = next;
        setMessages(next);
      }
    } finally {
      if (statusTimer) clearInterval(statusTimer);
      if (smoothRaf != null) cancelAnimationFrame(smoothRaf);
      leftRef.current.delete(me);
      // Only while this send still holds the composer. By now the answer is
      // usually long finished and a later question may be on its way: its
      // Stop button and its lock are not this one's to clear.
      if (activeSendRef.current === me) {
        activeSendRef.current = null;
        setLoading(false);
        setAbortController(null);
      }
    }
  };

  // "Save now", under a chat whose save failed.
  const saveNow = async () => {
    if (!unsaved || savingNow) return;
    setSavingNow(true);
    const saved = await unsaved.again();
    setSavingNow(false);
    if (saved) {
      setUnsaved(null);
      toast("Chat saved");
    } else {
      toast("Still couldn't save it. Check your connection, then try again.");
    }
  };

  // Try a failed turn again: the one whose error is `errorId`, or the last.
  //
  // The last turn is run again where it stands: its error is dropped and the
  // assistant re-run for the question before it, reusing its stored
  // content, files and material, so the flow simply continues.
  //
  // An earlier one (questions were asked after it) is asked again now. The
  // question moves to the end of the conversation, where its answer will
  // be, with everything it carried; its old error goes. It used to stay
  // where it failed with "try again" under it and nothing to try with, and
  // it was sent along with every later question (see answeredTurns in
  // history.ts), so its answer turned up under something else.
  const handleRetry = async (errorId?: string) => {
    if (loading || activeSendRef.current) return;
    // A thread just restored from this browser's copy is still getting its
    // material back, matched turn to turn in order (see hydrate). Nothing is
    // moved, or read, before that is done: the question would be asked again
    // without what it carried, and the turns after it would never get theirs.
    if (hydratingRef.current) {
      const gen = threadGenRef.current;
      await Promise.race([
        hydratingRef.current,
        new Promise((resolve) => setTimeout(resolve, 4000)),
      ]);
      if (gen !== threadGenRef.current || activeSendRef.current) return;
    }
    const all = Array.isArray(messagesRef.current)
      ? messagesRef.current
      : messages;
    const at = errorId
      ? all.findIndex((m) => m.id === errorId)
      : all.length - 1;
    const failed = all[at];
    if (!failed || failed.type !== "error") return;
    // The question it belongs to: the nearest student's turn above it, with
    // at most a reply that was cut off in between.
    let asked = -1;
    for (let i = at - 1; i >= 0; i--) {
      if (all[i]!.type === "user") {
        asked = i;
        break;
      }
      if (all[i]!.type !== "assistant") break;
    }
    const userMsg = asked === -1 ? null : all[asked]!;
    if (!userMsg) return;
    // Drop the error. If the failed turn left a partial assistant bubble (a
    // cut-off reply we kept on screen), drop that too so the re-run starts
    // clean from the question instead of stacking a second answer below it.
    const before = all.slice(0, asked);
    const after = all.slice(at + 1);
    const next = [...before, ...after, userMsg];
    if (after.length > 0) {
      // Turns are leaving from further up. The folding boundary is a count
      // of turns from the top (everything before it is in the notes), so it
      // moves back by as many of these as stood before it. Left alone, the
      // turns just past it would count as folded with nothing in the notes
      // about them. Notes being written at this moment are for the thread
      // as it was (see maybeCompact).
      movedRef.current += 1;
      const folded = compactedCountRef.current;
      const below = Math.min(folded, at + 1) - Math.min(folded, asked);
      if (below > 0) {
        compactedCountRef.current = folded - below;
        setCompactedCount(folded - below);
      }
    }
    messagesRef.current = next;
    setMessages(next);
    void handleSendMessage(userMsg.content, userMsg.files || [], userMsg);
  };

  // Function to stop the AI response generation
  const handleStopGeneration = () => {
    if (abortController) {
      abortController.abort();
      // The composer is free again from here. The send that was stopped
      // still finishes (it freezes the answer and saves it), but it no
      // longer holds anything.
      activeSendRef.current = null;
      setAbortController(null);
      setLoading(false);
      // Stop streaming. Drop an assistant bubble that never received any text
      // (an immediate stop) so it doesn't linger as an empty "Lumi"; keep and
      // freeze any partial response. Sync messagesRef synchronously so the
      // in-flight handler's abort finalize + save read THIS cleaned thread, not
      // a stale copy (which could re-add the empty bubble we just dropped).
      const base = Array.isArray(messagesRef.current)
        ? messagesRef.current
        : messages;
      const next = base
        .filter(
          (msg) =>
            !(msg.type === "assistant" && msg.isStreaming && !msg.content)
        )
        .map((msg) => (msg.isStreaming ? { ...msg, isStreaming: false } : msg));
      messagesRef.current = next;
      setMessages(next);
    }
  };

  // Stable callback identities (latest-ref pattern) so memo(ChatInput) can skip
  // the ~33fps re-renders during streaming - those were re-rendering the framer
  // Stop button every frame and stuttering its hover. The refs always hold the
  // latest handler, so no stale closures.
  const sendRef = useRef(handleSendMessage);
  sendRef.current = handleSendMessage;
  const stopRef = useRef(handleStopGeneration);
  stopRef.current = handleStopGeneration;
  const onSendStable = useCallback(
    (m: string, f: any[]) => sendRef.current(m, f),
    []
  );
  const onStopStable = useCallback(() => stopRef.current(), []);
  const onShowTagStable = useCallback(() => setShowTagSelector(true), []);
  const onUploadStable = useCallback(
    (files: any[]) => setUploadedLocalFiles((prev) => [...prev, ...files]),
    []
  );
  const retryRef = useRef(handleRetry);
  retryRef.current = handleRetry;
  const onRetryStable = useCallback(
    (id?: string) => void retryRef.current(id),
    []
  );

  // Cards from an answer. `cardsFor` is the exchange the dialog is working on
  // (kept after it closes, so the dialog doesn't empty while it animates out);
  // `cardsMade` remembers which answers already became cards in this visit.
  const [cardsFor, setCardsFor] = useState<{
    id: string;
    question: string;
    answer: string;
    classId: string | null;
  } | null>(null);
  const [cardsOpen, setCardsOpen] = useState(false);
  const [cardsMade, setCardsMade] = useState<Record<string, CardsFromAnswer>>(
    {}
  );
  const onMakeCardsStable = useCallback(
    (id: string) => {
      const thread = messagesRef.current;
      const at = thread.findIndex((m) => m.id === id);
      if (at === -1) return;
      // The question is the nearest message of the student's above the answer.
      let asked: ChatMsg | undefined;
      for (let i = at - 1; i >= 0 && !asked; i--) {
        if (thread[i]!.type === "user") asked = thread[i];
      }
      // The class to offer first: the one this question drew on, else the
      // one the chat was opened from or saved under.
      const classId: string | null =
        asked?.contextFiles?.find((f: any) => f?.classId)?.classId ??
        asked?.selectedClasses?.[0] ??
        scopeClassId ??
        chatHistory.find((c) => c.id === currentConversationId)?.class_id ??
        null;
      setCardsFor({
        id,
        question: asked?.content ?? "",
        answer: thread[at]!.content,
        classId,
      });
      setCardsOpen(true);
    },
    [scopeClassId, chatHistory, currentConversationId]
  );

  const handleTagSelection = ({
    selectedClasses: newClasses,
    selectedFiles: newFiles,
  }: {
    selectedClasses: any[];
    selectedFiles: any[];
  }) => {
    setSelectedClasses(newClasses);
    setSelectedFiles(newFiles);
  };

  const handleRemoveTag = (type: string, id: any) => {
    if (type === "class") {
      setSelectedClasses((prev) => prev.filter((classId) => classId !== id));
      const classFiles =
        allClasses
          .find((c: any) => c.id === id)
          ?.files?.map((f: any) => f.id) || [];
      setSelectedFiles((prev) =>
        prev.filter((fileId) => !classFiles.includes(fileId))
      );
    } else {
      setSelectedFiles((prev) => prev.filter((fileId) => fileId !== id));
    }
  };

  const handleClearAll = () => {
    setSelectedClasses([]);
    setSelectedFiles([]);
    setUploadedLocalFiles([]);
  };

  /**
   * Called before the thread on screen is replaced by another (a new chat, a
   * past chat opened, the open chat deleted). If an answer is being written
   * it is stopped where it stands, and the send that was writing it is
   * handed the thread as it was, with the conversation it belonged to. That
   * send saves exactly that and touches nothing else.
   *
   * Without this the old answer went on in the background, and when it ended
   * it saved whatever was on screen by then under the conversation it had
   * started in: a saved chat could be wiped, or replaced by the next one.
   */
  const leaveThread = () => {
    threadGenRef.current += 1;
    if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
    const sending = activeSendRef.current;
    if (!sending) return;
    const thread = (messagesRef.current ?? [])
      .filter((m) => !(m.type === "assistant" && m.isStreaming && !m.content))
      .map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m));
    leftRef.current.set(sending, {
      thread,
      convId: currentConvIdRef.current ?? currentConversationId,
    });
    activeSendRef.current = null;
    abortControllerRef.current?.abort();
    setAbortController(null);
    setLoading(false);
  };

  const toggleHistory = () => {
    if (!showHistory) {
      setOpenFailed(false);
      fetchChatHistory();
    }
    setShowHistory(!showHistory);
  };

  const loadConversation = async (conversationPair: ChatHistoryItem) => {
    // One at a time: a second click while the first is still on its way
    // would race it for the thread.
    if (openingRef.current) return;
    openingRef.current = true;
    setOpeningId(conversationPair.id);
    setOpenFailed(false);

    // The list holds titles only, so the conversation itself is fetched here:
    // every row of its session when it has one, so the whole thread loads and
    // can be continued, or the one row when it predates sessions.
    let sessionConversations: any[] = [];
    try {
      const user = await currentUser();
      const rows = supabase.from("conversations").select("*");
      const { data, error } = conversationPair.session_id
        ? await rows
            .eq("session_id", conversationPair.session_id)
            .eq("user_id", user?.id as string)
            .order("created_at", { ascending: true })
        : await rows.eq("id", conversationPair.id);
      if (error) throw error;
      sessionConversations = data ?? [];
    } catch (e) {
      console.warn("Error loading conversation:", e);
    }
    openingRef.current = false;
    setOpeningId(null);

    // Nothing came back. The thread on screen stays exactly as it was: pointing
    // the chat at this conversation with an empty thread would let the next
    // message save over everything stored in it.
    if (!sessionConversations.length) {
      setOpenFailed(true);
      return;
    }

    // An answer still being written in the chat that is being left stops
    // here, and is saved with that chat.
    leaveThread();
    setShowHistory(false);
    setOpenProblem(null);
    setUnsaved(null);
    if (window.history?.replaceState) {
      // The address no longer names the chat on screen: not the saved one it
      // was opened by, and not the class a new chat was started from. Left
      // in, a refresh would go back to that instead of staying here.
      const url = new URL(window.location.href);
      url.searchParams.delete("c");
      url.searchParams.delete("class");
      window.history.replaceState({}, "", url.toString());
    }
    setCurrentConversationId(conversationPair.id);
    setCurrentSessionId(conversationPair.session_id || `session-${Date.now()}`);
    // It comes with its own class and its own material, as it does when it
    // is opened by its address: what the chat before it had attached was
    // for that chat.
    const last = sessionConversations[sessionConversations.length - 1];
    setScopeClassId(conversationPair.class_id ?? last?.class_id ?? null);
    setAttachClassFiles(false);
    setSelectedClasses(
      Array.isArray(last?.context_classes) ? last.context_classes : []
    );
    setSelectedFiles(
      Array.isArray(last?.context_files) ? last.context_files : []
    );

    const messageArray: ChatMsg[] = [];
    for (const conv of sessionConversations) {
      messageArray.push(...messagesFromConv(conv));
    }

    pinnedToBottom.current = true;
    setMessages(messageArray);
    lastPromptRef.current = 0;
    if (sessionConversations.length === 1) {
      setContextSummary(summaryFromConv(sessionConversations[0]));
      setCompactedCount(compactedCountFromConv(sessionConversations[0]));
    } else {
      setContextSummary("");
      setCompactedCount(0);
    }

    // Scroll to bottom after loading conversation
    setTimeout(pinAndScrollToBottom, 100);
  };

  /** Empty the screen for a new conversation. `refresh` reads the list of
   *  past chats again, which is skipped when the caller has just changed
   *  that list itself. */
  const startFresh = (refresh: boolean) => {
    // An answer still being written stops here, and is saved with the chat
    // it belongs to.
    leaveThread();
    // The chat being left is no longer the one to come back to.
    forgetKeptChat();

    // Reset the chat state
    setMessages([]);
    setContextSummary("");
    contextSummaryRef.current = "";
    setCompactedCount(0);
    compactedCountRef.current = 0;
    lastPromptRef.current = 0;
    setCurrentConversationId(null);
    setCurrentSessionId(`session-${Date.now()}`);
    setOpenProblem(null);
    setUnsaved(null);

    // A new chat in a class stays in that class, with its material attached
    // again. Anywhere else it starts with nothing attached.
    if (!scopeClassId) {
      setSelectedClasses([]);
      setSelectedFiles([]);
    } else {
      setSelectedClasses([scopeClassId]);
      setSelectedFiles([]);
      setAttachClassFiles(true);
    }

    // Update URL if needed
    if (window.history && window.history.replaceState) {
      const url = new URL(window.location.href);
      url.searchParams.delete("c");
      window.history.replaceState({}, "", url.toString());
    }

    // Close the history panel if it's open
    if (showHistory) {
      setShowHistory(false);
    }

    // Refresh the chat history
    if (refresh) fetchChatHistory();

    // Empty thread: re-pin so the next message starts glued to the bottom.
    pinAndScrollToBottom();
  };
  const handleNewConversation = () => startFresh(true);

  // The rename that has been dealt with. Enter saves and takes the field
  // away, and a field taken away while it has the keyboard also reports
  // losing it: without this the same name would be saved twice.
  const titleDoneRef = useRef<string | null>(null);

  const handleTitleEdit = (conv: ChatHistoryItem) => {
    titleDoneRef.current = null;
    setEditingTitle(conv.id);
    setTitleInput(conv.title || "");
  };

  /** Leave the field without saving what is in it. */
  const handleTitleCancel = () => {
    titleDoneRef.current = editingTitle;
    setEditingTitle(null);
  };

  const handleTitleSave = async () => {
    const id = editingTitle;
    if (!id || titleDoneRef.current === id) return;
    titleDoneRef.current = id;
    setEditingTitle(null);
    const title = titleInput.trim();
    const was = chatHistory.find((conv) => conv.id === id)?.title ?? "";
    if (!title || title === was) return;
    const rename = (to: string) =>
      setChatHistory((list) =>
        list.map((conv) => (conv.id === id ? { ...conv, title: to } : conv))
      );
    // On screen at once, and put back if the database says no.
    rename(title);
    try {
      const { error } = await supabase
        .from("conversations")
        .update({ title })
        .eq("id", id);
      if (error) throw error;
    } catch (error) {
      console.error("Error updating conversation title:", error);
      rename(was);
      toast("Couldn't rename that chat. Try again.");
    }
  };

  const handleDeleteConfirm = (conv: ChatHistoryItem) => {
    setDeleteConfirm(conv);
  };

  const deleteConversation = async () => {
    const doomed = deleteConfirm;
    if (!doomed) return;
    // Gone from the list at once, and put back if the database says no.
    setDeleteConfirm(null);
    const before = chatHistory;
    setChatHistory((list) => list.filter((conv) => conv.id !== doomed.id));
    // The list has just been changed here, so it is not read again: read
    // before the delete has landed, it would bring the chat back.
    if (currentConversationId === doomed.id) startFresh(false);
    try {
      const { error } = await supabase
        .from("conversations")
        .delete()
        .eq("id", doomed.id);
      if (error) throw error;
    } catch (error) {
      console.error("Error deleting conversation:", error);
      setChatHistory(before);
      toast("Couldn't delete that chat. Try again.");
    }
  };

  // The header shows the open conversation's title once it has one.
  const currentTitle =
    chatHistory.find((c) => c.id === currentConversationId)?.title || null;
  const attachedClass =
    allClasses.find((c: any) => selectedClasses.includes(c.id)) || null;
  // A class with nothing Lumi can read has no material to answer from. The
  // screen says so, and offers none of the questions below: "the most
  // important ideas in" a class that holds nothing could only be answered
  // by guessing what its name stands for.
  const classIsEmpty = !!attachedClass && !attachedClass.files?.length;
  // The chat was opened from a class, and that class's material could not be
  // read, so none of it is attached. Said on the opening screen: a question
  // asked then went out without the notes and came back sounding as if it
  // had read them.
  const materialMissing = !!scopeClassId && attachClassFiles && materialFailed;
  const starters: string[] = demo
    ? demoQuestionsFor(attachedClass?.name)
    : attachedClass && !classIsEmpty
      ? [
          `What are the most important ideas in ${attachedClass.name}?`,
          `Quiz me on ${attachedClass.name}, one question at a time`,
          `Explain the hardest topic in ${attachedClass.name} simply`,
        ]
      : [];
  const usedShare = budget && budget.limit > 0 ? budget.used / budget.limit : 0;
  // A question refused because the day's limit was used is kept with the
  // chat, and outlives the day. While the limit is still used up it reads as
  // it was written, with nothing to press. Once the limit has started again
  // it says so, and can be tried again.
  const limitLifted = budget !== null && !usedUp(budget);
  const lastMessage = messages[messages.length - 1];
  const refusedLast =
    lastMessage?.type === "error" &&
    lastMessage.errorType === "quota" &&
    !limitLifted;

  if (chatLoading) return <PageSpinner label="Opening the chat" />;

  return (
    <div className="flex h-full flex-col">
      <header className="page-column flex h-14 shrink-0 items-center gap-1 px-5 lg:px-0">
        {/* A chat is named for it after its first answer, and the name can
            be changed here as well as in Past chats: a pencil beside it,
            and the name becomes a field. Enter or leaving the field keeps
            it, Escape gives it up. */}
        {currentTitle &&
        currentConversationId &&
        editingTitle === currentConversationId &&
        !showHistory ? (
          <input
            type="text"
            value={titleInput}
            onChange={(e) => setTitleInput(e.target.value)}
            autoFocus
            onBlur={handleTitleSave}
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleTitleSave();
              if (e.key === "Escape") handleTitleCancel();
            }}
            maxLength={120}
            aria-label="Chat title"
            className="h-10 min-w-0 flex-1 rounded-control bg-paper px-2.5 text-title font-bold text-ink shadow-[inset_0_0_0_2px_var(--color-ink)]"
          />
        ) : (
          <div className="mr-3 flex min-w-0 flex-1 items-center gap-1 sm:mr-5">
            <h1 className="min-w-0 truncate text-title font-bold">
              {currentTitle ?? "Ask Lumi"}
            </h1>
            {currentTitle && currentConversationId && (
              <IconButton
                label="Rename this chat"
                size="sm"
                onClick={() => {
                  titleDoneRef.current = null;
                  setTitleInput(currentTitle);
                  setEditingTitle(currentConversationId);
                }}
              >
                <PencilSimple size={16} />
              </IconButton>
            )}
          </div>
        )}
        {/* On a phone these three show their icon only. The words stay for
            screen readers: hidden outright, the buttons would have no name. */}
        <Button
          variant="quiet"
          size="sm"
          icon={<ClockCounterClockwise size={18} />}
          onClick={toggleHistory}
        >
          <span className="max-sm:sr-only">Past chats</span>
        </Button>
        {messages.length > 0 && (
          <Button
            variant="quiet"
            size="sm"
            icon={<Plus size={18} />}
            onClick={handleNewConversation}
          >
            <span className="max-sm:sr-only">New chat</span>
          </Button>
        )}
      </header>

      {/* The whole width scrolls, so the wheel works wherever the pointer is;
          the messages sit in a readable column inside it. */}
      <div
        ref={chatContainerRef}
        // On a wide screen it reaches 12px further left than the text, and
        // pads that back: the buttons under an answer start that far left
        // (so their words line up with the answer's), and a box that scrolls
        // cuts off whatever is drawn past its edge. "Copy" lost the left
        // side of its background.
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain lg:-ml-3 lg:pl-3"
      >
        <div className="page-column flex min-h-full flex-col px-5 lg:px-0">
          {messages.length === 0 && openProblem ? (
            // Not the usual opening lines: those said "What are you stuck
            // on?" where a saved chat had been asked for, as if it had
            // never held anything.
            <div className="my-auto py-8" role="alert">
              <h2 className="text-heading font-bold">
                {openProblem.kind === "gone"
                  ? "That chat isn't here"
                  : "Couldn't open that chat"}
              </h2>
              <p className="mt-2 max-w-xl text-lead text-pencil">
                {openProblem.kind === "gone"
                  ? "It may have been deleted. Your other chats are under Past chats, and a question asked here starts a new one."
                  : "Check your connection, then try again. The chat is still saved. A question asked here starts a new one."}
              </p>
              {openProblem.kind === "unread" && (
                <div className="mt-6">
                  <Button
                    variant="soft"
                    onClick={() => loadSpecificConversation(openProblem.id)}
                  >
                    Try again
                  </Button>
                </div>
              )}
            </div>
          ) : messages.length === 0 && materialMissing ? (
            <div className="my-auto py-8" role="alert">
              <h2 className="text-heading font-bold">
                Couldn't load this class's material
              </h2>
              <p className="mt-2 max-w-xl text-lead text-pencil">
                Check your connection, then try again. A question asked now is
                answered from general knowledge, not from your notes.
              </p>
              <div className="mt-6">
                <Button variant="soft" onClick={onRetryMaterial}>
                  Try again
                </Button>
              </div>
            </div>
          ) : messages.length === 0 ? (
            <div className="my-auto py-8">
              <h2 className="text-heading font-bold">
                {attachedClass
                  ? `Ask about ${attachedClass.name}`
                  : "What are you stuck on?"}
              </h2>
              <p className="mt-2 max-w-xl text-lead text-pencil">
                {classIsEmpty
                  ? "This class has no material Lumi can read, so answers come from general knowledge. Add your notes and Lumi answers from them."
                  : attachedClass
                    ? "Lumi reads this class's material before answering, and tells you when the material doesn't cover the question."
                    : "Lumi explains ideas, works through problems with you, and answers from your own material when you attach a class."}
              </p>
              {classIsEmpty ? (
                <div className="mt-6">
                  <Button
                    variant="soft"
                    to={`/library/${attachedClass.id}?tab=materials`}
                  >
                    Add material
                  </Button>
                </div>
              ) : starters.length > 0 ? (
                <div className="mt-6 flex flex-col items-start gap-1.5">
                  {starters.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => onSendStable(s, [])}
                      className="rounded-control bg-wash px-3.5 py-2.5 text-left text-body text-ink transition-colors duration-100 hover:bg-rule active:bg-rule"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              ) : (
                allClasses.some((c: any) => c.files?.length) && (
                  <div className="mt-6">
                    <p className="text-body text-pencil">Start from a class</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {allClasses
                        .filter((c: any) => c.files?.length)
                        .slice(0, 6)
                        .map((c: any) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() =>
                              handleTagSelection({
                                selectedClasses: [c.id],
                                selectedFiles: c.files.map((f: any) => f.id),
                              })
                            }
                            className="h-10 rounded-control bg-wash px-3.5 text-body font-semibold text-ink transition-colors duration-100 hover:bg-rule active:bg-rule"
                          >
                            {c.name}
                          </button>
                        ))}
                    </div>
                  </div>
                )
              )}
            </div>
          ) : (
            <div className="pb-4">
              {messages.map((msg, i) => (
                <Message
                  key={msg.id}
                  id={msg.id}
                  message={
                    msg.type === "error" &&
                    msg.errorType === "quota" &&
                    limitLifted
                      ? LIMIT_LIFTED
                      : msg.content
                  }
                  type={msg.type}
                  isStreaming={!!msg.isStreaming}
                  files={msg.files}
                  contextFiles={msg.contextFiles}
                  statusLabel={msg.statusLabel}
                  isLast={i === messages.length - 1}
                  onRetry={onRetryStable}
                  canRetry={msg.errorType !== "quota" || limitLifted}
                  retryBusy={msg.type === "error" ? loading : undefined}
                  onMakeCards={onMakeCardsStable}
                  cards={cardsMade[msg.id]}
                  cutOff={msg.cutOff}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="page-column relative shrink-0 px-5 pb-3 pt-2 lg:px-0 lg:pb-8">
        <AnimatePresence>
          {showJumpButton && (
            <motion.div
              className="absolute -top-12 left-1/2 -translate-x-1/2"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6, transition: { duration: 0.1 } }}
              transition={spring.snap}
            >
              <IconButton
                label="Jump to the latest message"
                tone="soft"
                className="on-wash shadow-pop"
                onClick={pinAndScrollToBottom}
              >
                <ArrowDown size={18} />
              </IconButton>
            </motion.div>
          )}
        </AnimatePresence>

        <Sources
          selectedClasses={selectedClasses}
          selectedFiles={selectedFiles}
          allClasses={allClasses}
          onRemove={handleRemoveTag}
          uploads={uploadedLocalFiles}
          onRemoveUpload={(index) =>
            setUploadedLocalFiles((prev) => prev.filter((_, i) => i !== index))
          }
          onEdit={() => setShowTagSelector(true)}
          onClear={handleClearAll}
        />
        <LumiStoppedNote className="page-column mb-3" />
        <Composer
          onSendMessage={onSendStable}
          loading={loading}
          onShowTagSelector={onShowTagStable}
          onStopGeneration={onStopStable}
          isGenerating={!!abortController}
          uploadedFiles={uploadedLocalFiles}
          onUploadFiles={onUploadStable}
          webSearchOn={webSearchOn}
          onToggleWebSearch={demo ? undefined : toggleWebSearch}
          carefulOn={carefulOn}
          onToggleCareful={demo ? undefined : toggleCareful}
        />
        {/* Not while the refusal above already says it: the same thing
            twice on one screen, a few lines apart. And rounded down, so
            "100%" is never said of a day that still has an answer in it. */}
        {usedShare >= 0.8 && !refusedLast && (
          <p className="tnum mt-2 text-caption text-pencil">
            {said(
              usedShare >= 1
                ? LIMIT_USED
                : `You've used ${Math.floor(usedShare * 100)}% of this week's limit for Lumi.`,
              startsAgain(budget?.resetsAt)
            )}
          </p>
        )}
        {unsaved && (
          <p
            className="mt-2 flex flex-wrap items-center gap-x-2 text-caption text-pencil"
            role="status"
          >
            This chat wasn't saved. Lumi will try again with your next message.
            <Button
              variant="quiet"
              size="sm"
              loading={savingNow}
              disabled={loading}
              onClick={saveNow}
            >
              Save now
            </Button>
          </p>
        )}
      </div>

      <SourcePicker
        isOpen={showTagSelector}
        onClose={() => setShowTagSelector(false)}
        classes={allClasses}
        onSelectTags={handleTagSelection}
        initialSelectedClasses={selectedClasses}
        initialSelectedFiles={selectedFiles}
        material={
          materialKnown ? "known" : materialFailed ? "failed" : "loading"
        }
        onRetry={onRetryMaterial}
      />

      <Dialog
        open={showHistory}
        onClose={() => setShowHistory(false)}
        title="Past chats"
        width="md"
      >
        {historyLoading && chatHistory.length === 0 ? (
          // Faded in after a moment, like every wait: the list is
          // usually back before that, and a spinner there for a tenth of a
          // second reads as a glitch.
          <div className="flex animate-appear justify-center py-6 text-pencil">
            <Spinner label="Loading past chats" />
          </div>
        ) : chatHistory.length === 0 && historyFailed ? (
          <div>
            <p role="alert" className="text-body text-ink">
              Couldn't load your past chats. Check your connection, then try
              again.
            </p>
            <div className="mt-4">
              <Button
                variant="soft"
                loading={historyLoading}
                onClick={() => void fetchChatHistory()}
              >
                Try again
              </Button>
            </div>
          </div>
        ) : chatHistory.length === 0 ? (
          <p className="text-body text-pencil">
            No past chats. Your conversations are saved as you go.
          </p>
        ) : (
          <>
            {openFailed && (
              <p role="alert" className="mb-3 text-body text-red">
                Couldn't open that chat. Check your connection and try again.
              </p>
            )}
            <ul className="-mx-2 flex max-h-[56dvh] flex-col overflow-y-auto overscroll-contain">
              {chatHistory.map((conv) => (
                <li
                  key={conv.id}
                  className={`relative flex items-center gap-0.5 rounded-control pr-1 transition-colors duration-100 hover:bg-wash active:bg-wash ${
                    conv.id === currentConversationId || conv.id === openingId
                      ? "bg-wash"
                      : ""
                  }`}
                >
                  {editingTitle === conv.id ? (
                    <input
                      type="text"
                      value={titleInput}
                      onChange={(e) => setTitleInput(e.target.value)}
                      autoFocus
                      onBlur={handleTitleSave}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void handleTitleSave();
                        // Escape gives up the rename, and only that: left to
                        // travel on it would close the whole list as well.
                        if (e.key === "Escape") {
                          e.stopPropagation();
                          handleTitleCancel();
                        }
                      }}
                      aria-label="Chat title"
                      className="m-1 h-10 min-w-0 flex-1 rounded-control bg-paper px-2.5 text-lead font-semibold text-ink shadow-[inset_0_0_0_2px_var(--color-ink)]"
                    />
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => loadConversation(conv)}
                        aria-busy={conv.id === openingId || undefined}
                        className="min-w-0 flex-1 rounded-control px-2 py-2.5 text-left"
                      >
                        <span className="block truncate text-lead font-semibold text-ink">
                          {conv.title || "Untitled chat"}
                        </span>
                        <span className="block truncate text-caption text-pencil">
                          {conv.classes?.name ? `${conv.classes.name}, ` : ""}
                          {datesFor(
                            chatHistory.map((c) => c.updated_at || c.created_at)
                          )(conv.updated_at || conv.created_at)}
                        </span>
                      </button>
                      {/* While a chat is on its way its two buttons step aside
                          for a spinner, which only shows if the wait is long
                          enough to notice. Nothing in the row moves. */}
                      <span
                        className={`flex items-center gap-0.5 ${
                          conv.id === openingId ? "invisible" : ""
                        }`}
                      >
                        <IconButton
                          label="Rename this chat"
                          size="sm"
                          onClick={() => handleTitleEdit(conv)}
                        >
                          <PencilSimple size={16} />
                        </IconButton>
                        <IconButton
                          label="Delete this chat"
                          size="sm"
                          tone="danger"
                          onClick={() => handleDeleteConfirm(conv)}
                        >
                          <Trash size={16} />
                        </IconButton>
                      </span>
                      {conv.id === openingId && (
                        <span className="pointer-events-none absolute inset-y-0 right-3 flex animate-appear items-center text-pencil">
                          <Spinner size={16} label="Opening this chat" />
                        </span>
                      )}
                    </>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </Dialog>

      <AnswerCardsDialog
        open={cardsOpen}
        onClose={() => setCardsOpen(false)}
        question={cardsFor?.question ?? ""}
        answer={cardsFor?.answer ?? ""}
        classes={allClasses}
        suggestedClassId={cardsFor?.classId}
        onAdded={(added) => {
          const id = cardsFor?.id;
          if (id) setCardsMade((made) => ({ ...made, [id]: added }));
        }}
      />

      <ConfirmDialog
        open={deleteConfirm !== null}
        onClose={() => setDeleteConfirm(null)}
        onConfirm={deleteConversation}
        title="Delete this chat?"
        message="The whole conversation will be removed. This can't be undone."
        confirmLabel="Delete chat"
        danger
      />
    </div>
  );
};

export default Chat;
