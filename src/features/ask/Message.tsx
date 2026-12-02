import React, { memo, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeHighlight from "rehype-highlight";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import {
  ArrowCounterClockwise,
  Check,
  Copy,
  File as FileIcon,
  Lock,
  SpeakerHigh,
  Sparkle,
  Stop,
} from "@phosphor-icons/react";
import type { UploadedFile } from "@shared/services/aiService";
import { hasCardMaterial } from "@data/cardPrompt";
import { Button } from "@ui/Button";
import { ComingSoon } from "@ui/ComingSoon";
import { Spinner } from "@ui/Spinner";
import { toast } from "@ui/Toast";
import { useAuth } from "@data/auth";
import { listenTo, stopListening, type Listening } from "./speech";
import { plural } from "@features/shared/format";
import {
  escapeCurrency,
  getPlainText,
  markdownToPlainText,
} from "./markdownText";
import { rehypeCaret } from "./writingMark";

interface ContextFile {
  name?: string;
  className?: string;
}

/** Cards that were made from an answer, and where they went. */
export interface CardsFromAnswer {
  classId: string;
  className: string;
  count: number;
}

interface Props {
  /** The message's id, handed back to `onMakeCards`. */
  id?: string;
  message?: string;
  type?: string;
  isStreaming?: boolean;
  files?: UploadedFile[];
  contextFiles?: ContextFile[];
  statusLabel?: string;
  isLast?: boolean;
  /** Try a failed turn again. Handed this message's id: the turn need not
   *  be the last one. */
  onRetry?: (id?: string) => void;
  /** False for a refusal that trying again cannot change: the day's limit
   *  is used up. A "Try again" under "it starts again at midnight" led
   *  nowhere. (True again once the limit has started again: see Chat.) */
  canRetry?: boolean;
  /** Another answer is on its way, so this one cannot be tried just now. */
  retryBusy?: boolean;
  /** Offer to turn this answer into cards. */
  onMakeCards?: (id: string) => void;
  /** Set once cards have been made from this answer. */
  cards?: CardsFromAnswer | null;
  /** The answer hit its length ceiling before it was finished. */
  cutOff?: boolean;
}

/*
 * Lumi's answers are set as reading text: the interface's typeface, a size
 * up. The Markdown is rendered at runtime, so the styles reach it through
 * descendant selectors. Code blocks are light (wash) with a restrained
 * two-color highlight: ink for structure, pencil for comments, and the
 * weight change doing most of the work.
 */
const PROSE = [
  "read relative min-w-0 max-w-full text-ink wrap-anywhere",
  "[&>*:first-child]:mt-0 [&>*:last-child]:mb-0",
  "[&_p]:my-4",
  "[&_h1]:mb-3 [&_h1]:mt-8 [&_h1]:font-sans [&_h1]:text-title [&_h1]:font-bold",
  "[&_h2]:mb-3 [&_h2]:mt-8 [&_h2]:font-sans [&_h2]:text-title [&_h2]:font-bold",
  "[&_h3]:mb-2 [&_h3]:mt-6 [&_h3]:font-sans [&_h3]:text-lead [&_h3]:font-bold",
  "[&_h4]:mb-2 [&_h4]:mt-6 [&_h4]:font-sans [&_h4]:text-lead [&_h4]:font-bold",
  "[&_h5]:mb-2 [&_h5]:mt-5 [&_h5]:font-sans [&_h5]:text-body [&_h5]:font-bold",
  "[&_h6]:mb-2 [&_h6]:mt-5 [&_h6]:font-sans [&_h6]:text-body [&_h6]:font-bold",
  "[&_ul]:my-4 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-4 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:my-1.5 [&_li>p]:my-1.5 [&_li::marker]:text-pencil",
  "[&_li.task-list-item]:-ml-6 [&_li.task-list-item]:flex [&_li.task-list-item]:list-none [&_li.task-list-item]:items-baseline [&_li.task-list-item]:gap-2 [&_.task-list-item_input]:accent-ink",
  "[&_strong]:font-semibold [&_a]:underline [&_a]:decoration-rule [&_a]:decoration-2 [&_a]:underline-offset-3 hover:[&_a]:decoration-ink",
  "[&_hr]:my-8 [&_hr]:border-0 [&_hr]:border-t [&_hr]:border-rule",
  // A quote bar, not a yellow panel: the highlighter is kept for one meaning
  // (what you remember), so a definition in an answer gets a pen line instead.
  "[&_blockquote]:my-5 [&_blockquote]:border-l-[3px] [&_blockquote]:border-ink [&_blockquote]:pl-5 [&_blockquote_p]:my-1",
  "[&_img]:h-auto [&_img]:max-w-full [&_img]:rounded-control",
  "[&_:not(pre)>code]:rounded-[4px] [&_:not(pre)>code]:bg-wash [&_:not(pre)>code]:px-1.5 [&_:not(pre)>code]:py-0.5 [&_:not(pre)>code]:font-mono [&_:not(pre)>code]:text-[0.84em]",
  "[&_pre]:my-5 [&_pre]:overflow-x-auto [&_pre]:rounded-control [&_pre]:bg-wash [&_pre]:p-4 [&_pre]:font-mono [&_pre]:text-caption [&_pre]:leading-6 [&_pre]:text-ink",
  "[&_table]:w-full [&_table]:border-collapse [&_table]:font-sans [&_table]:text-body",
  "[&_th]:border-b [&_th]:border-ink [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:font-semibold",
  "[&_td]:border-b [&_td]:border-rule [&_td]:px-3 [&_td]:py-2 [&_td]:align-top [&_tr:last-child_td]:border-b-0",
  "[&_.katex-display]:my-5 [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden [&_.katex-display]:py-1 [&_.katex]:text-[1.04em]",
  "[&_.hljs-comment]:text-pencil [&_.hljs-comment]:italic [&_.hljs-quote]:text-pencil [&_.hljs-keyword]:font-semibold [&_.hljs-selector-tag]:font-semibold [&_.hljs-built_in]:font-semibold [&_.hljs-title]:font-semibold [&_.hljs-section]:font-semibold [&_.hljs-string]:text-pencil [&_.hljs-regexp]:text-pencil [&_.hljs-meta]:text-pencil [&_.hljs-deletion]:text-red",
].join(" ");

/** One broken message (half-streamed markup, say) must never blank the whole
 *  conversation. Falls back to the raw text and recovers on the next frame. */
class MessageBoundary extends React.Component<
  { resetKey: unknown; fallback: React.ReactNode; children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidUpdate(prev: { resetKey: unknown }) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** Copy rich and plain together: a table pastes as a table into Docs or
 *  Notion, and as aligned text anywhere else. Rejects if nothing was copied. */
function copyToClipboard(plain: string, html?: string): Promise<void> {
  if (
    html &&
    typeof ClipboardItem !== "undefined" &&
    navigator.clipboard?.write
  ) {
    const item = new ClipboardItem({
      "text/html": new Blob([html], { type: "text/html" }),
      "text/plain": new Blob([plain], { type: "text/plain" }),
    });
    return navigator.clipboard
      .write([item])
      .catch(() => navigator.clipboard.writeText(plain));
  }
  if (navigator.clipboard?.writeText)
    return navigator.clipboard.writeText(plain);
  return Promise.reject(new Error("Clipboard unavailable"));
}

function CopyButton({
  getContent,
  label,
}: {
  getContent: () => { plain: string; html?: string };
  label: string;
}) {
  const [done, setDone] = useState(false);
  return (
    <Button
      variant="quiet"
      size="sm"
      aria-label={label}
      className="pointer-coarse:h-9 text-pencil"
      icon={done ? <Check size={16} weight="bold" /> : <Copy size={16} />}
      onClick={() => {
        const { plain, html } = getContent();
        copyToClipboard(plain, html)
          .then(() => {
            setDone(true);
            window.setTimeout(() => setDone(false), 1800);
          })
          .catch(() => {});
      }}
    >
      {done ? "Copied" : "Copy"}
    </Button>
  );
}

/**
 * Hear the answer. Open to some accounts and not yet to others: those see
 * it with a lock, and pressing it says what it does (see ComingSoon). One
 * answer is read at a time, and pressing again stops it.
 */
function ListenButton({ getText }: { getText: () => string }) {
  const { isPro, demo } = useAuth();
  const [state, setState] = useState<Listening>("idle");
  const [soon, setSoon] = useState(false);
  const mounted = useRef(true);
  const reading = useRef(false);
  reading.current = state !== "idle";
  useEffect(() => {
    // Set here as well as at the start: in development an effect is run,
    // undone and run again, and the button would otherwise count itself
    // gone from then on.
    mounted.current = true;
    return () => {
      mounted.current = false;
      // The answer has left the page (another chat, another screen): the
      // voice does not carry on without it.
      if (reading.current) stopListening();
    };
  }, []);
  if (demo) return null;
  if (!isPro) {
    return (
      <>
        <Button
          variant="quiet"
          size="sm"
          aria-label="Listen to the answer (locked)"
          className="pointer-coarse:h-9 text-pencil"
          icon={<Lock size={16} />}
          onClick={() => setSoon(true)}
        >
          Listen
        </Button>
        <ComingSoon open={soon} onClose={() => setSoon(false)} title="Listen">
          Hear an answer read aloud in a natural voice, while you look at your
          notes or rest your eyes.
        </ComingSoon>
      </>
    );
  }
  const busy = state !== "idle";
  return (
    <Button
      variant="quiet"
      size="sm"
      aria-label={busy ? "Stop reading the answer" : "Listen to the answer"}
      className="pointer-coarse:h-9 text-pencil"
      icon={
        state === "loading" ? (
          <Spinner size={16} />
        ) : busy ? (
          <Stop size={16} weight="fill" />
        ) : (
          <SpeakerHigh size={16} />
        )
      }
      onClick={() => {
        if (busy) return stopListening();
        listenTo(getText(), (next) => {
          if (mounted.current) setState(next);
        }).catch((err: Error) => toast(err.message));
      }}
    >
      {busy ? "Stop" : "Listen"}
    </Button>
  );
}

function CodeBlock({
  language,
  className,
  children,
  ...props
}: {
  language: string;
  className?: string;
  children: React.ReactNode;
}) {
  const code = getPlainText(children).replace(/\n$/, "");
  return (
    <div className="my-5 overflow-hidden rounded-control bg-wash [&_pre]:my-0!">
      <div className="flex h-10 items-center justify-between pl-4 pr-1 font-sans">
        <span className="text-caption text-pencil">{language}</span>
        <CopyButton label="Copy code" getContent={() => ({ plain: code })} />
      </div>
      <pre className={`${className ?? ""} pt-0!`}>
        <code className={className} {...props}>
          {children}
        </code>
      </pre>
    </div>
  );
}

/*
 * How the pieces of an answer are drawn. Defined once, here, and not inside
 * the component: these functions are what React takes each table, code block
 * and link to *be*, and new ones on every render meant every table and code
 * block was thrown away and built again on every render. While an answer was
 * being written that was about thirty times a second (a table was rebuilt 64
 * times in one answer), which lost a sideways scroll or a selection inside
 * it, and "Copied" on a code block, each time.
 */
const REMARK = [remarkGfm, remarkMath];
const REHYPE: React.ComponentProps<typeof ReactMarkdown>["rehypePlugins"] = [
  // A language tag arrives letter by letter while streaming; ignoreMissing
  // renders the block plain instead of throwing.
  [rehypeHighlight, { ignoreMissing: true }],
  rehypeKatex,
];
const REHYPE_WRITING: React.ComponentProps<
  typeof ReactMarkdown
>["rehypePlugins"] = [...(REHYPE ?? []), rehypeCaret];

const MARKDOWN = {
  pre({ node: _node, children, ...props }: any) {
    const child = Array.isArray(children) ? children[0] : children;
    const cls = child?.props?.className || "";
    // A block with a language is drawn by `code` below.
    if (typeof cls === "string" && /language-/.test(cls)) {
      return <>{children}</>;
    }
    return <pre {...props}>{children}</pre>;
  },
  table({ node: _node, children, ...props }: any) {
    return (
      <div className="my-5 overflow-x-auto">
        <table {...props}>{children}</table>
      </div>
    );
  },
  code({ inline, node: _node, className, children, ...props }: any) {
    const match = /language-(\w+)/.exec(className || "");
    if (!inline && match) {
      return (
        <CodeBlock language={match[1]!} className={className} {...props}>
          {children}
        </CodeBlock>
      );
    }
    return (
      <code className={className} {...props}>
        {children}
      </code>
    );
  },
  a({ node: _node, href, children, ...props }: any) {
    const external = typeof href === "string" && /^(https?:)?\/\//.test(href);
    return (
      <a
        {...props}
        href={href}
        {...(external ? { target: "_blank", rel: "noreferrer noopener" } : {})}
      >
        {children}
      </a>
    );
  },
};

function Message({
  id,
  message,
  type,
  isStreaming = false,
  files = [],
  contextFiles = [],
  statusLabel,
  isLast = false,
  onRetry,
  canRetry = true,
  retryBusy = false,
  onMakeCards,
  cards = null,
  cutOff = false,
}: Props) {
  const proseRef = useRef<HTMLDivElement>(null);
  const cardsRef = useRef<HTMLSpanElement>(null);
  const hadCards = useRef(!!cards);

  // When cards have just been made, the button that opened the dialog is
  // replaced by a line saying so. The dialog then has nothing to give focus
  // back to, and it would drop to the top of the page; the link to review the
  // new cards takes it instead.
  useEffect(() => {
    if (cards && !hadCards.current) {
      cardsRef.current?.querySelector("a")?.focus({ preventScroll: true });
    }
    hadCards.current = !!cards;
  }, [cards]);

  if (type === "error") {
    return (
      <div className="my-4 flex flex-col items-start gap-2" role="alert">
        <p className="text-body text-red">{message}</p>
        {/* Under every question that failed, not only the last. The line
            above says "try again", and once another question had been asked
            there was nothing left to try it with. */}
        {onRetry && canRetry && (
          <Button
            variant="soft"
            size="sm"
            icon={<ArrowCounterClockwise size={16} />}
            onClick={() => onRetry(id)}
            disabled={retryBusy}
          >
            Try again
          </Button>
        )}
      </div>
    );
  }

  if (type === "user") {
    const attached = [
      ...contextFiles.map((f) => ({
        name: f.name ?? "File",
        from: f.className,
      })),
      ...files
        .filter((f) => !(f.base64 && f.type?.startsWith("image/")))
        .map((f) => ({ name: f.name ?? "File", from: undefined })),
    ];
    const images = files.filter(
      (f) => f.base64 && f.type?.startsWith("image/")
    );
    return (
      <div className="group/user my-6 flex flex-col items-end">
        {images.length > 0 && (
          <div className="mb-2 flex flex-wrap justify-end gap-2">
            {images.map((f, i) => (
              <img
                key={i}
                src={f.base64}
                alt={f.name ?? "Attached image"}
                className="max-h-48 max-w-60 rounded-control object-contain"
              />
            ))}
          </div>
        )}
        {attached.length > 0 && (
          <ul className="mb-2 flex max-w-full flex-col items-end gap-1">
            {attached.map((f, i) => (
              <li
                key={i}
                className="flex max-w-full items-center gap-1.5 text-caption text-pencil"
              >
                <FileIcon size={14} className="shrink-0" />
                <span className="truncate">{f.name}</span>
                {f.from && <span className="shrink-0">in {f.from}</span>}
              </li>
            ))}
          </ul>
        )}
        {message && (
          <div className="max-w-[85%] whitespace-pre-wrap wrap-anywhere rounded-card bg-wash px-4 py-2.5 text-lead text-ink sm:max-w-[75%]">
            {message}
          </div>
        )}
        {message && (
          <div className="mt-1 opacity-0 transition-opacity duration-100 focus-within:opacity-100 group-hover/user:opacity-100 pointer-coarse:opacity-100">
            <CopyButton
              label="Copy your message"
              getContent={() => ({ plain: message })}
            />
          </div>
        )}
      </div>
    );
  }

  // Lumi. Written straight onto the page: no bubble, no avatar.
  const waiting = isStreaming && (!message || message.trim() === "");
  return (
    <div className="group/lumi my-6">
      {waiting ? (
        <p
          className="flex items-center gap-2 text-body text-pencil"
          aria-live="polite"
        >
          <span className="flex gap-1" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="size-1.5 animate-pulse-dot rounded-full bg-pencil"
                style={{ animationDelay: `${i * 0.18}s` }}
              />
            ))}
          </span>
          {statusLabel || "Thinking"}
        </p>
      ) : (
        <div className={PROSE} ref={proseRef}>
          <MessageBoundary
            resetKey={message}
            fallback={
              <div className="whitespace-pre-wrap wrap-anywhere">{message}</div>
            }
          >
            <ReactMarkdown
              remarkPlugins={REMARK}
              rehypePlugins={isStreaming ? REHYPE_WRITING : REHYPE}
              components={MARKDOWN}
            >
              {escapeCurrency(message as string)}
            </ReactMarkdown>
          </MessageBoundary>
        </div>
      )}

      {cutOff && !isStreaming && (
        <p role="status" className="mt-3 text-caption text-pencil">
          Lumi ran out of room before finishing. Ask it to continue.
        </p>
      )}

      {message && !isStreaming && (
        // Under the latest answer these are always in view: it is the one a
        // person is most likely to keep. Under earlier answers they wait for
        // the pointer, so a long thread stays a page of text.
        <div
          className={`-ml-3 mt-2 flex flex-wrap items-center gap-x-1 ${
            isLast || cards
              ? ""
              : "opacity-0 transition-opacity duration-100 focus-within:opacity-100 group-hover/lumi:opacity-100 pointer-coarse:opacity-100"
          }`}
        >
          <CopyButton
            label="Copy the answer"
            getContent={() => {
              // The rendered HTML too, minus buttons and KaTeX's visual layer
              // (its MathML stays), so the paste is clean.
              let html: string | undefined;
              if (proseRef.current) {
                const clone = proseRef.current.cloneNode(true) as HTMLElement;
                clone
                  .querySelectorAll("button, .katex-html")
                  .forEach((el) => el.remove());
                html = clone.innerHTML;
              }
              return { plain: markdownToPlainText(message), html };
            }}
          />
          <ListenButton getText={() => message as string} />
          {cards ? (
            <span ref={cardsRef} className="contents">
              <span
                role="status"
                className="tnum inline-flex h-8 items-center gap-2 px-3 text-caption font-semibold text-pencil pointer-coarse:h-9"
              >
                <Check size={16} weight="bold" />
                {cards.count} {plural(cards.count, "card", "cards")} added to{" "}
                {cards.className}
              </span>
              <Button
                variant="quiet"
                size="sm"
                className="pointer-coarse:h-9"
                to={`/review?class=${cards.classId}`}
              >
                Review them
              </Button>
            </span>
          ) : (
            id &&
            onMakeCards &&
            hasCardMaterial(message) && (
              <Button
                variant="quiet"
                size="sm"
                className="pointer-coarse:h-9 text-pencil"
                icon={<Sparkle size={16} weight="fill" />}
                onClick={() => onMakeCards(id)}
              >
                Make cards
              </Button>
            )
          )}
        </div>
      )}
    </div>
  );
}

// Memoized: while an answer streams the thread re-renders many times a second,
// and without this every earlier message would re-run Markdown, math and
// highlighting on each frame.
export default memo(Message);
