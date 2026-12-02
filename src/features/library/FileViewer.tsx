import { useEffect, useState } from "react";
import { DownloadSimple, X } from "@phosphor-icons/react";
import { isTextLikeFile } from "@shared/lib/fileExtract";
import type { FileRow } from "@data/types";
import { Button, IconButton } from "@ui/Button";
import { Dialog } from "@ui/Dialog";
import { Spinner } from "@ui/Spinner";
import { fileSize, shortDate } from "@features/shared/format";
import { KEEP_BYTES, addressOf, bytesOf, forget } from "./fileSource";

type Kind = "image" | "pdf" | "text" | "other";

function kindOf(file: FileRow): Kind {
  const type = (file.type || "").toLowerCase();
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  if (type.startsWith("image/") || /^(png|jpe?g|gif|webp|avif|bmp)$/.test(ext))
    return "image";
  if (type.includes("pdf") || ext === "pdf") return "pdf";
  if (isTextLikeFile(file.name, type)) return "text";
  return "other";
}

type View =
  | { state: "loading" }
  | { state: "error" }
  | { state: "image"; url: string }
  /** `more`: pages are still being drawn after the ones shown. */
  | { state: "pages"; pages: string[]; more: boolean; truncated: boolean }
  | { state: "text"; text: string }
  | { state: "other" };

const MAX_TEXT = 500_000;
const MAX_PAGES = 30;
/** The widest a page is shown, in CSS pixels (the dialog's own width). */
const PAGE_WIDTH = 800;

/**
 * A stored file, opened over the class's page the way every dialog in the
 * app opens: a panel on a desktop, a sheet on a phone, closed by its button,
 * by Escape or by a press outside it. The list it was opened from stays
 * where it was underneath.
 *
 * Images show as they are, text shows as text, and PDFs are drawn page by
 * page (an embedded PDF frame is blocked or blank in several browsers, drawn
 * pages work everywhere). The pages appear as each is drawn: thirty pages
 * used to be thirty pages' wait before the first could be read.
 *
 * (It was once the whole window on a grey ground, which read as another
 * app, and for a while a page of its own.)
 */
export function FileViewer({
  file,
  onClose,
}: {
  /** The file to show, or null when none is open. */
  file: FileRow | null;
  onClose: () => void;
}) {
  const [view, setView] = useState<View>({ state: "loading" });
  // Counts the tries, so that "Try again" runs the read once more.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    const stop = new AbortController();
    // Pictures of pages held in memory, let go when the file is closed.
    const made: string[] = [];
    setView({ state: "loading" });
    (async () => {
      try {
        const kind = kindOf(file);
        // The code that draws PDFs is fetched while the file is, not after
        // it. It is loaded on demand so that it stays out of the app's own
        // bundle.
        const engine = kind === "pdf" ? import("@shared/lib/pdf") : null;
        engine?.catch(() => {});
        if (kind === "image") {
          if ((file.size ?? 0) <= KEEP_BYTES) {
            // From the bytes, like everything else: one trip, and the
            // picture is there again at once the next time it is opened.
            const src = URL.createObjectURL(
              new Blob([await bytesOf(file)], {
                type: file.type || "",
              })
            );
            made.push(src);
            if (cancelled) return;
            setView({ state: "image", url: src });
          } else {
            // A very large picture is left to the browser, which draws it
            // as it arrives.
            const address = await addressOf(file);
            if (cancelled) return;
            setView({ state: "image", url: address });
          }
        } else if (kind === "text") {
          const text = new TextDecoder().decode(await bytesOf(file));
          if (cancelled) return;
          setView({
            state: "text",
            text:
              text.length > MAX_TEXT
                ? text.slice(0, MAX_TEXT) + "\n\n[Preview cut short]"
                : text,
          });
        } else if (kind === "pdf") {
          const [bytes, { drawPdfPages }] = await Promise.all([
            bytesOf(file),
            engine!,
          ]);
          if (cancelled) return;
          let waiting = 0;
          const show = () => {
            waiting = 0;
            if (cancelled) return;
            setView({
              state: "pages",
              pages: [...made],
              more: true,
              truncated: false,
            });
          };
          const { pages, truncated } = await drawPdfPages(bytes, {
            maxPages: MAX_PAGES,
            // As sharp as the screen, and no sharper: beyond that every
            // pixel is time spent on nothing.
            width: PAGE_WIDTH * Math.min(2, window.devicePixelRatio || 1),
            signal: stop.signal,
            onPage: (src) => {
              made.push(src);
              if (cancelled) return;
              // The first page goes on screen at once. After it the pages
              // are put up a frame's worth at a time: drawing the list again
              // for every single page took a third as long again as drawing
              // the pages themselves.
              if (made.length === 1) show();
              else if (!waiting) waiting = requestAnimationFrame(show);
            },
          });
          if (cancelled) return;
          cancelAnimationFrame(waiting);
          if (pages === 0) throw new Error("no pages");
          setView({
            state: "pages",
            pages: [...made],
            more: false,
            truncated,
          });
        } else {
          setView({ state: "other" });
        }
      } catch {
        if (!cancelled) setView({ state: "error" });
      }
    })();
    return () => {
      cancelled = true;
      stop.abort();
      for (const src of made) URL.revokeObjectURL(src);
    };
  }, [file, attempt]);

  const download = async () => {
    if (!file) return;
    try {
      const blob = new Blob([await bytesOf(file)], {
        type: file.type || "application/octet-stream",
      });
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objectUrl;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objectUrl);
    } catch {
      // The file could not be read here: let the browser fetch it.
      try {
        window.open(await addressOf(file), "_blank", "noopener");
      } catch {
        /* no address either: the preview already says it cannot be opened */
      }
    }
  };

  return (
    <Dialog
      open={file !== null}
      onClose={onClose}
      title={file?.name ?? ""}
      description={
        file ? (
          <span className="tnum">
            {fileSize(file.size)}, added {shortDate(file.created_at)}
          </span>
        ) : undefined
      }
      width="xl"
      tall
      actions={
        <>
          <Button
            variant="soft"
            size="sm"
            icon={<DownloadSimple size={16} />}
            onClick={() => void download()}
            // The word gives way to the icon alone where there is no room.
            className="max-sm:w-8 max-sm:px-0 max-sm:pointer-coarse:w-10"
          >
            <span className="max-sm:sr-only">Download</span>
          </Button>
          <IconButton label="Close preview" size="sm" onClick={onClose}>
            <X size={18} />
          </IconButton>
        </>
      }
    >
      {view.state === "loading" && (
        <div className="flex min-h-72 animate-appear items-center justify-center text-pencil">
          <Spinner size={22} label="Opening file" />
        </div>
      )}
      {view.state === "error" && (
        <div className="py-8">
          <p className="text-lead text-ink">Couldn't open this file</p>
          <p className="mt-2 text-body text-pencil">
            Check your connection, then try again.
          </p>
          {/* It said "try again" and gave nothing to try with: the file
              had to be closed and opened once more. */}
          <div className="mt-5">
            <Button
              variant="soft"
              onClick={() => {
                // From the beginning: a new address, and the file again.
                if (file) forget(file.id);
                setAttempt((n) => n + 1);
              }}
            >
              Try again
            </Button>
          </div>
        </div>
      )}
      {view.state === "other" && (
        <div className="py-8">
          <p className="text-lead text-ink">No preview for this file type</p>
          <p className="mt-2 text-body text-pencil">
            Download it to open it on your device.
          </p>
        </div>
      )}
      {(view.state === "image" ||
        view.state === "pages" ||
        view.state === "text") && (
        // The desk the file lies on.
        <div className="on-wash rounded-card bg-wash p-2 sm:p-4">
          {view.state === "image" && (
            <img
              src={view.url}
              alt={file?.name ?? ""}
              // A picture that will not load says so, and can be tried
              // again, instead of standing there as a broken one.
              onError={() => {
                if (file) forget(file.id);
                setView({ state: "error" });
              }}
              className="mx-auto block h-auto max-w-full rounded-control bg-paper shadow-card"
            />
          )}
          {view.state === "pages" && (
            <div className="flex flex-col gap-2 sm:gap-4">
              {view.pages.map((src, i) => (
                <img
                  key={i}
                  src={src}
                  alt={`Page ${i + 1}`}
                  className="w-full rounded-control bg-paper shadow-card"
                />
              ))}
              {view.more && (
                <p
                  className="flex items-center justify-center gap-2 py-2 text-body text-pencil"
                  role="status"
                >
                  <Spinner size={16} />
                  More pages are on their way
                </p>
              )}
              {view.truncated && (
                <p className="py-2 text-center text-body text-pencil">
                  Showing the first {MAX_PAGES} pages. Download the file to see
                  the rest.
                </p>
              )}
            </div>
          )}
          {view.state === "text" && (
            <pre className="whitespace-pre-wrap break-words rounded-control bg-paper p-5 font-mono text-caption leading-6 text-ink shadow-card sm:p-8">
              {view.text}
            </pre>
          )}
        </div>
      )}
    </Dialog>
  );
}
