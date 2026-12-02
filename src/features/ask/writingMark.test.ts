import { describe, expect, it } from "vitest";
import { lastLine, rehypeCaret } from "./writingMark";

const el = (tagName: string, ...children: any[]) => ({
  type: "element",
  tagName,
  properties: {},
  children,
});
const text = (value: string) => ({ type: "text", value });
const root = (...children: any[]) => ({ type: "root", children });
const isMark = (node: any) =>
  node?.tagName === "span" && /animate-caret/.test(node.properties.className);

describe("where the writing mark goes", () => {
  it("is at the end of the last paragraph, not after it", () => {
    const last = el("p", text("The uneven trade is the point"));
    const tree = root(el("p", text("First.")), text("\n"), last, text("\n"));
    rehypeCaret()(tree);
    // Inside the paragraph, after its words: on the same line as them.
    expect(isMark(last.children.at(-1))).toBe(true);
    expect(last.children).toHaveLength(2);
    // And nothing was added after the paragraph, where it would start a
    // line of its own.
    expect(tree.children).toHaveLength(4);
    expect(tree.children.some(isMark)).toBe(false);
  });

  it("is at the end of the last item of a list, however deep", () => {
    const item = el("li", text("Two K+ bind on the outside"));
    const tree = root(
      el("p", text("Steps:")),
      el(
        "ol",
        el("li", text("One")),
        text("\n"),
        el("li", text("Two"), el("ul", item))
      )
    );
    expect(lastLine(tree)).toBe(item);
  });

  it("is inside the last cell of a table and the code of a code block", () => {
    const cell = el("td", text("2"));
    expect(
      lastLine(
        root(el("table", el("tbody", el("tr", el("td", text("1")), cell))))
      )
    ).toBe(cell);
    const code = el("code", text("const a = 1;"));
    expect(lastLine(root(el("pre", code)))).toBe(code);
  });

  it("stays outside a word of code, a bold word or a formula at the end of a line", () => {
    // Going inside would draw it in that word's style, or inside the
    // formula's own markup.
    for (const inline of ["code", "strong", "em", "a", "span"]) {
      const paragraph = el("p", text("It is "), el(inline, text("O(n log n)")));
      expect(lastLine(root(paragraph))).toBe(paragraph);
    }
  });

  it("stands alone when there is no line to end yet", () => {
    const empty = root();
    rehypeCaret()(empty);
    expect(empty.children).toHaveLength(1);
    expect(isMark(empty.children[0])).toBe(true);
    // After a rule or a picture, which hold no line.
    const tree = root(el("p", text("Before")), el("hr"));
    expect(lastLine(tree)).toBe(tree);
  });

  it("is hidden from screen readers", () => {
    const tree = root(el("p", text("Hello")));
    rehypeCaret()(tree);
    expect(
      (tree.children[0] as any).children.at(-1).properties.ariaHidden
    ).toBe("true");
  });
});
