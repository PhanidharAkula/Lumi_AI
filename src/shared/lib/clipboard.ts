/**
 * Copying, where the browser allows it.
 *
 * The clipboard interface is only there on a secure page (https, or the
 * computer's own localhost). Opened by its network address on a phone, the
 * app had none, and Copy did nothing at all. Safari on a phone also refuses
 * a write that is not made in the press itself. So the old way is kept
 * beside it: the text in a hidden box, selected and copied, which every
 * browser still does inside a press.
 */

/** The old way: true when the browser says it copied. */
function copyBySelection(text: string): boolean {
  const box = document.createElement("textarea");
  box.value = text;
  box.setAttribute("readonly", "");
  // On screen (Safari will not copy what is not), but out of sight, and
  // large enough type that a phone does not zoom in to it.
  box.style.cssText =
    "position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;opacity:0;font-size:16px;";
  document.body.appendChild(box);
  const before = document.activeElement as HTMLElement | null;
  box.focus({ preventScroll: true });
  box.select();
  box.setSelectionRange(0, text.length);
  let done = false;
  try {
    done = document.execCommand("copy");
  } catch {
    done = false;
  }
  box.remove();
  before?.focus?.({ preventScroll: true });
  return done;
}

/**
 * Copy `plain`, and `html` beside it where the browser can take both (a
 * table then pastes as a table into Docs or Notion). Resolves when the text
 * is on the clipboard, rejects when it could not be put there.
 */
export function copyText(plain: string, html?: string): Promise<void> {
  const clipboard =
    typeof navigator !== "undefined" ? navigator.clipboard : undefined;
  // No clipboard interface (a page that is not secure): the old way, now,
  // while this is still the press.
  if (!clipboard) {
    return copyBySelection(plain)
      ? Promise.resolve()
      : Promise.reject(new Error("Could not copy"));
  }
  const rich =
    html && typeof ClipboardItem !== "undefined" && clipboard.write
      ? clipboard.write([
          new ClipboardItem({
            "text/html": new Blob([html], { type: "text/html" }),
            "text/plain": new Blob([plain], { type: "text/plain" }),
          }),
        ])
      : Promise.reject(new Error("plain only"));
  return rich
    .catch(() => clipboard.writeText(plain))
    .catch(() =>
      copyBySelection(plain)
        ? undefined
        : Promise.reject(new Error("Could not copy"))
    );
}
