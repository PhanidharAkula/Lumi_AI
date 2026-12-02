import { describe, expect, it, vi } from "vitest";

vi.mock("@shared/lib/supabaseClient", () => ({ supabase: {} }));

import { speakable } from "./speech";

describe("an answer as it is read aloud", () => {
  it("is plain sentences, without the marks that format it", () => {
    expect(
      speakable(
        "## Osmosis\n\n**Water** moves toward *more* solute.\n\n- one\n- two"
      )
    ).toBe("Osmosis. Water moves toward more solute. one. two.");
  });

  it("names a block of code and does not read it out", () => {
    const text = speakable(
      "Use a loop:\n\n```python\nfor i in range(3):\n    print(i)\n```\n\nThat prints three numbers."
    );
    expect(text).toContain("There is a code example here.");
    expect(text).not.toContain("range");
    expect(text).toContain("That prints three numbers.");
  });

  it("reads a formula without its delimiters and markup", () => {
    const text = speakable(
      "The energy is $$E = mc^2$$ and \\(v = \\frac{d}{t}\\)."
    );
    expect(text).not.toMatch(/[$\\{}^]/);
    expect(text).toContain("E = mc 2");
  });

  it("reads a table as words, not as bars and dashes", () => {
    const text = speakable("| Ion | Charge |\n| --- | --- |\n| Na | +1 |");
    expect(text).not.toContain("|");
    expect(text).not.toContain("---");
    expect(text).toContain("Na");
  });

  it("is empty for nothing, and for only a code block it still says so", () => {
    expect(speakable("")).toBe("");
    expect(speakable("```js\nlet a = 1\n```")).toBe(
      "(There is a code example here.)"
    );
  });

  it("says each heading and list item as a sentence, without the list's marks", () => {
    // Read as one run, a heading went straight into the paragraph under it
    // and the voice paused in odd places.
    expect(
      speakable(
        "## What osmosis is\n\nOsmosis moves water.\n\n- Water follows solute\n- No energy is needed\n\n1. Cells swell.\n2. Cells shrink."
      )
    ).toBe(
      "What osmosis is. Osmosis moves water. Water follows solute. No energy is needed. Cells swell. Cells shrink."
    );
  });
});
