/**
 * The line of links added to a searched answer that names no page.
 */
import { describe, expect, it } from "vitest";
import { sourceLine } from "../api/_sources";

const cite = (url: unknown, type = "web_search_result_location") => ({
  type,
  url,
  title: "A page",
});
const text = (words: string, ...citations: unknown[]) => ({
  type: "text",
  text: words,
  ...(citations.length ? { citations } : {}),
});

describe("the sources added to a searched answer", () => {
  it("links each cited page once, by its site, in the order cited", () => {
    const content = [
      text("The wage base is $184,500.", cite("https://www.ssa.gov/oact/cola")),
      text(
        " It was $176,100.",
        cite("https://www.ssa.gov/oact/cola"),
        cite("https://example.org/wage-base")
      ),
    ];
    expect(sourceLine(content, "The wage base is $184,500.")).toBe(
      "\n\n[ssa.gov](https://www.ssa.gov/oact/cola), [example.org](https://example.org/wage-base)"
    );
  });

  it("stops at three", () => {
    const content = [
      text(
        "Four pages agree.",
        cite("https://a.example/1"),
        cite("https://b.example/2"),
        cite("https://c.example/3"),
        cite("https://d.example/4")
      ),
    ];
    const line = sourceLine(content, "Four pages agree.");
    expect(line.match(/\]\(/g)).toHaveLength(3);
    expect(line).not.toMatch(/d\.example/);
  });

  it("adds nothing when the answer already has a link", () => {
    const content = [text("See the page.", cite("https://a.example/1"))];
    expect(sourceLine(content, "See https://a.example/1 for it.")).toBe("");
  });

  it("adds nothing when nothing was cited, or nothing was said", () => {
    expect(sourceLine([text("From memory.")], "From memory.")).toBe("");
    expect(sourceLine([text("x", cite("https://a.example/1"))], "  ")).toBe("");
    expect(sourceLine(undefined, "An answer.")).toBe("");
    expect(sourceLine("not blocks", "An answer.")).toBe("");
  });

  it("ignores anything that is not a page on the web", () => {
    const content = [
      text(
        "An answer.",
        cite("javascript:alert(1)"),
        cite("not an address"),
        cite(42),
        cite("https://a.example/notes", "char_location")
      ),
      { type: "server_tool_use", citations: [cite("https://b.example/")] },
    ];
    expect(sourceLine(content, "An answer.")).toBe("");
  });

  it("keeps a bracket in an address from ending the link early", () => {
    const content = [
      text(
        "An answer.",
        cite("https://en.wikipedia.org/wiki/Python_(language)")
      ),
    ];
    expect(sourceLine(content, "An answer.")).toBe(
      "\n\n[en.wikipedia.org](https://en.wikipedia.org/wiki/Python_%28language%29)"
    );
  });
});
