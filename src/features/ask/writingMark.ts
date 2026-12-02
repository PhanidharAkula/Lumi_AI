/**
 * The mark that shows where an answer is being written.
 *
 * While an answer is still arriving, this puts the mark at the end of its
 * last line: inside the last paragraph, list item, cell or code block, after
 * the last word.
 *
 * It used to be drawn after the whole answer, as a thing of its own. An
 * answer ends in a paragraph, and what comes after a paragraph starts a new
 * line, so the mark blinked on an empty line under the text it was meant to
 * be at the end of.
 *
 * A step in the Markdown pipeline (it works on the tree of elements that the
 * Markdown has become), so it is a plain function with no React in it.
 */

/** Elements the last line of an answer can be inside of. */
const HOLDS_LINES = new Set([
  "p",
  "ul",
  "ol",
  "li",
  "blockquote",
  "pre",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "table",
  "thead",
  "tbody",
  "tr",
  "td",
  "th",
  "div",
]);

/** How the mark is drawn: a thin upright bar the height of the text. */
export const CARET_CLASS =
  "ml-0.5 inline-block h-[1.1em] w-0.5 animate-caret bg-ink align-text-bottom";

interface Node {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
}

/** The element whose end is the end of the answer's last line. */
export function lastLine(tree: Node): Node {
  let node = tree;
  for (;;) {
    const children = node.children ?? [];
    let last = children.length - 1;
    // Blank text between blocks is not a line.
    while (
      last >= 0 &&
      children[last]!.type === "text" &&
      !(children[last]!.value ?? "").trim()
    ) {
      last -= 1;
    }
    const child = children[last];
    const inside =
      child?.type === "element" &&
      (HOLDS_LINES.has(child.tagName ?? "") ||
        // The code of a code block, but not a word of code in a sentence.
        (child.tagName === "code" && node.tagName === "pre"));
    if (!inside) return node;
    node = child!;
  }
}

export function rehypeCaret() {
  return (tree: Node) => {
    const line = lastLine(tree);
    (line.children ??= []).push({
      type: "element",
      tagName: "span",
      properties: { className: CARET_CLASS, ariaHidden: "true" },
      children: [],
    });
  };
}
