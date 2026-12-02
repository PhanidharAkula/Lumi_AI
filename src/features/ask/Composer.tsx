import {
  memo,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import {
  Lock,
  ArrowUp,
  Books,
  Brain,
  Globe,
  Paperclip,
  Plus,
  Stop,
} from "@phosphor-icons/react";
import type { UploadedFile } from "@shared/services/aiService";
import { resolveFileForAI } from "@shared/lib/fileExtract";
import { useAuth } from "@data/auth";
import { questionDraftKey } from "@data/kept";
import { ANY_FILE, MAX_UPLOAD_BYTES, overTheLimit } from "@data/plan";
import { IconButton } from "@ui/Button";
import { ComingSoon } from "@ui/ComingSoon";
import { Menu, MenuItem } from "@ui/Menu";
import { Spinner } from "@ui/Spinner";
import { toast } from "@ui/Toast";

export interface LocalUpload extends UploadedFile {
  file: File;
  size: number;
}

interface Props {
  onSendMessage: (message: string, files: LocalUpload[]) => void;
  loading?: boolean;
  onShowTagSelector?: () => void;
  onStopGeneration?: () => void;
  isGenerating?: boolean;
  onUploadFiles?: ((files: LocalUpload[]) => void) | null;
  /** Attached files are owned by the parent so removing one there really
   *  removes it from what gets sent. */
  uploadedFiles?: LocalUpload[];
  webSearchOn?: boolean;
  onToggleWebSearch?: () => void;
  /** Answer with the larger model: better on the hardest questions, slower,
   *  and about twenty times the allowance. Off unless the person asks. */
  carefulOn?: boolean;
  onToggleCareful?: () => void;
  placeholder?: string;
}

/** Where a question is written. Enter sends, Shift+Enter makes a new line. */
/** True where typing is done on a touch keyboard: the same devices that get
 *  the larger tap targets (`pointer-coarse:` in the styles). */
const returnStartsLine = () =>
  typeof window.matchMedia === "function" &&
  window.matchMedia("(pointer: coarse)").matches;

function Composer({
  onSendMessage,
  loading,
  onShowTagSelector,
  onStopGeneration,
  isGenerating = false,
  onUploadFiles = null,
  uploadedFiles = [],
  webSearchOn = false,
  onToggleWebSearch,
  carefulOn = false,
  onToggleCareful,
  placeholder = "Ask about anything you're studying",
}: Props) {
  const [message, setMessage] = useState("");
  const [reading, setReading] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Kept under the person's own id, and removed when they sign out (see
  // kept.ts): it is theirs, not the browser's.
  const { userId, isPro } = useAuth();
  const [soon, setSoon] = useState(false);
  // Switched on, then no longer open to this account: off again.
  useEffect(() => {
    if (!isPro && carefulOn) onToggleCareful?.();
  }, [isPro, carefulOn, onToggleCareful]);
  const DRAFT_KEY = questionDraftKey(userId);

  // A half-written question survives closing the tab.
  useEffect(() => {
    const saved = localStorage.getItem(DRAFT_KEY);
    if (saved) setMessage(saved);
    // Read once, when the box appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (message.trim()) localStorage.setItem(DRAFT_KEY, message);
    else localStorage.removeItem(DRAFT_KEY);
  }, [message, DRAFT_KEY]);

  // Grow with the text, up to the CSS max-height.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [message]);

  const canSend =
    (message.trim() !== "" || uploadedFiles.length > 0) && !loading;

  const submit = (e: FormEvent | KeyboardEvent) => {
    e.preventDefault();
    if (!canSend) return;
    onSendMessage(message, uploadedFiles);
    setMessage("");
    localStorage.removeItem(DRAFT_KEY);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    // With a real keyboard, Enter sends and Shift+Enter starts a new line. A
    // touch keyboard has no Shift+Enter, so there its return key starts the
    // new line, as it does in every messaging app, and the button sends.
    if (returnStartsLine()) return;
    submit(e);
  };

  const onFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (picked.length === 0 || !onUploadFiles) return;

    // The same limit as a file added to a class, said the same way.
    const tooBig = picked.find((f) => f.size > MAX_UPLOAD_BYTES);
    if (tooBig) {
      toast(overTheLimit(tooBig.name));
      return;
    }

    setReading(true);
    try {
      const ready: LocalUpload[] = [];
      for (const file of picked) {
        // The same reader the class files go through: text and/or page images.
        const resolved = await resolveFileForAI(file, file.name);
        const isImage =
          file.type.startsWith("image/") ||
          /\.(heic|heif|png|jpe?g|gif|webp|bmp|tiff?|avif)$/i.test(file.name);
        if (isImage && resolved.images[0]) {
          ready.push({
            file,
            name: file.name,
            size: file.size,
            type: resolved.images[0].type,
            base64: resolved.images[0].base64,
          });
        } else {
          ready.push({
            file,
            name: file.name,
            size: file.size,
            type: file.type,
            text: resolved.text || resolved.note || null,
            images: resolved.images,
          });
        }
      }
      onUploadFiles(ready);
    } finally {
      setReading(false);
    }
  };

  return (
    // Two rows: the text, then its buttons. On a screen with almost no height
    // (a phone on its side) they share one row, plus button first and send
    // last, so the conversation above keeps the room.
    //
    // The outline is for the text only. It used to be drawn for anything in
    // the box: pressing + lit the whole box up as if the text had been
    // chosen, and then opened its menu, which read as two things happening.
    <form
      onSubmit={submit}
      className="on-wash rounded-card bg-wash p-2 transition-shadow duration-100 has-[textarea:focus]:shadow-[inset_0_0_0_2px_var(--color-ink)] short:flex short:items-end short:gap-1"
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={onFiles}
      />
      <textarea
        ref={textareaRef}
        rows={1}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        aria-label="Your question"
        className="block max-h-44 min-h-11 w-full resize-none bg-transparent px-2.5 pb-1 pt-2 text-lead text-ink short:order-1 short:max-h-24 short:min-w-0 short:flex-1"
      />
      <div className="flex items-center gap-2 short:contents">
        <Menu
          side="top"
          align="start"
          className="w-80"
          trigger={(props) => (
            <IconButton
              label="Add material or change how Lumi answers"
              {...props}
            >
              {reading ? <Spinner size={18} /> : <Plus size={20} />}
            </IconButton>
          )}
        >
          <MenuItem
            icon={<Paperclip />}
            onSelect={() => fileInputRef.current?.click()}
            description={ANY_FILE}
          >
            Attach files
          </MenuItem>
          {onShowTagSelector && (
            <MenuItem icon={<Books />} onSelect={onShowTagSelector}>
              Use class material
            </MenuItem>
          )}
          {onToggleWebSearch && (
            <MenuItem
              icon={<Globe />}
              onSelect={onToggleWebSearch}
              trailing={webSearchOn ? "On" : "Off"}
              // In plain words. It used to count the cost in answers ("about
              // as much allowance as 60 answers"), which took a second
              // reading to make sense of.
              description="For anything recent. Uses more of this week's limit."
            >
              Search the web
            </MenuItem>
          )}
          {onToggleCareful && (
            <MenuItem
              icon={<Brain />}
              // Not open to everyone yet: shown with a lock, and pressing
              // it says what it does (see ComingSoon).
              onSelect={isPro ? onToggleCareful : () => setSoon(true)}
              trailing={
                isPro ? carefulOn ? "On" : "Off" : <Lock aria-label="Locked" />
              }
              description="For the hardest questions. Slower, and uses a lot more of this week's limit."
            >
              Take more care
            </MenuItem>
          )}
        </Menu>
        <ComingSoon
          open={soon}
          onClose={() => setSoon(false)}
          title="Take more care"
        >
          For the hardest questions. Lumi takes longer and works the answer
          through more carefully before it replies.
        </ComingSoon>

        {/* On a phone the word "on" is left off: a chip is only there while
            its switch is on, and both did not fit on one line. */}
        {webSearchOn && (
          <button
            type="button"
            onClick={onToggleWebSearch}
            className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control px-2 text-caption font-semibold text-ink transition-colors duration-100 hover:bg-rule active:bg-rule"
            aria-label="Web search is on. Turn it off"
          >
            <Globe size={16} />
            Web search
            <span className="max-sm:hidden"> on</span>
          </button>
        )}

        {carefulOn && (
          <button
            type="button"
            onClick={onToggleCareful}
            className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control px-2 text-caption font-semibold text-ink transition-colors duration-100 hover:bg-rule active:bg-rule"
            aria-label="Lumi is taking more care. Turn it off"
          >
            <Brain size={16} />
            More care
            <span className="max-sm:hidden"> on</span>
          </button>
        )}

        <div className="ml-auto short:order-2 short:ml-0">
          {isGenerating ? (
            <IconButton
              label="Stop the answer"
              tone="soft"
              onClick={onStopGeneration}
            >
              <Stop size={18} weight="fill" />
            </IconButton>
          ) : (
            <IconButton
              type="submit"
              label="Send"
              tone="ink"
              disabled={!canSend}
            >
              {loading ? (
                <Spinner size={18} />
              ) : (
                <ArrowUp size={20} weight="bold" />
              )}
            </IconButton>
          )}
        </div>
      </div>
    </form>
  );
}

// Memoized: the thread re-renders many times a second while an answer streams,
// and the parent passes stable handlers, so the composer can sit still.
export default memo(Composer);
