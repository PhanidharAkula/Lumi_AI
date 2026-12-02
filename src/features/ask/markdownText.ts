/**
 * Text helpers for chat messages: keeping currency out of math mode, and
 * turning an answer written in Markdown and LaTeX into clean plain text when
 * someone copies it.
 */
import React from "react";

// Escape currency dollar signs so remark-math doesn't pair "$5 ... $10" into an
// inline-math span (which renders the text between as italic math). Uses the
// SAME currency-vs-math test as the copy path (markdownToPlainText) so the
// screen and the clipboard agree: a $...$ span is left as real math unless it
// looks like currency, in which case its $ are escaped (KaTeX then ignores them
// and they render as literal dollar signs).
export const escapeCurrency = (md: string): string =>
  md.replace(/\$([^$\n]+?)\$/g, (m, inner) => {
    const s = String(inner);
    const isMath =
      !/^\s|\s$/.test(s) && // padded -> currency
      (/[\^_\\{}]/.test(s) || // math symbols
        /^[^\d]/.test(s) || // starts non-digit
        /^\d[A-Za-z]/.test(s) || // digit then letter (3x)
        /[A-Za-z]/.test(s) || // digit-led but has a letter (5x)
        /^\d[\d.,]*$/.test(s)); // a clean PAIRED number ($72$, $8.49$) is the
    //   model's math formatting of a value, not currency (currency is unpaired
    //   "$5" or padded "$5 and $10").
    return isMath ? m : "\\$" + s + "\\$";
  });

// Convert LaTeX math to a readable plain-text approximation for COPYING, so a
// formula like `\frac{\sigma^2}{n}` copies as `σ²/n` instead of raw KaTeX
// source. Best-effort: Greek letters, common operators, super/subscripts,
// fractions, roots and accents map to Unicode; anything unrecognized degrades
// to its bare name.
const TEX_GREEK: Record<string, string> = {
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
  epsilon: "ε",
  varepsilon: "ε",
  zeta: "ζ",
  eta: "η",
  theta: "θ",
  vartheta: "ϑ",
  iota: "ι",
  kappa: "κ",
  lambda: "λ",
  mu: "μ",
  nu: "ν",
  xi: "ξ",
  pi: "π",
  varpi: "ϖ",
  rho: "ρ",
  sigma: "σ",
  varsigma: "ς",
  tau: "τ",
  upsilon: "υ",
  phi: "φ",
  varphi: "φ",
  chi: "χ",
  psi: "ψ",
  omega: "ω",
  Gamma: "Γ",
  Delta: "Δ",
  Theta: "Θ",
  Lambda: "Λ",
  Xi: "Ξ",
  Pi: "Π",
  Sigma: "Σ",
  Upsilon: "Υ",
  Phi: "Φ",
  Psi: "Ψ",
  Omega: "Ω",
};
const TEX_SYM: Record<string, string> = {
  times: "×",
  cdot: "·",
  div: "÷",
  pm: "±",
  mp: "∓",
  leq: "≤",
  le: "≤",
  geq: "≥",
  ge: "≥",
  neq: "≠",
  ne: "≠",
  approx: "≈",
  equiv: "≡",
  sim: "~",
  propto: "∝",
  infty: "∞",
  partial: "∂",
  nabla: "∇",
  sum: "∑",
  prod: "∏",
  int: "∫",
  forall: "∀",
  exists: "∃",
  in: "∈",
  notin: "∉",
  subset: "⊂",
  supset: "⊃",
  subseteq: "⊆",
  cup: "∪",
  cap: "∩",
  emptyset: "∅",
  rightarrow: "→",
  to: "→",
  leftarrow: "←",
  Rightarrow: "⇒",
  leftrightarrow: "↔",
  langle: "⟨",
  rangle: "⟩",
  ldots: "...",
  cdots: "...",
  dots: "...",
  angle: "∠",
  prime: "′",
  ast: "*",
  star: "⋆",
  circ: "∘",
  bullet: "•",
};
const TEX_SUP: Record<string, string> = {
  "0": "⁰",
  "1": "¹",
  "2": "²",
  "3": "³",
  "4": "⁴",
  "5": "⁵",
  "6": "⁶",
  "7": "⁷",
  "8": "⁸",
  "9": "⁹",
  "+": "⁺",
  "-": "⁻",
  "=": "⁼",
  "(": "⁽",
  ")": "⁾",
  n: "ⁿ",
  i: "ⁱ",
};
const TEX_SUB: Record<string, string> = {
  "0": "₀",
  "1": "₁",
  "2": "₂",
  "3": "₃",
  "4": "₄",
  "5": "₅",
  "6": "₆",
  "7": "₇",
  "8": "₈",
  "9": "₉",
  "+": "₊",
  "-": "₋",
  "=": "₌",
  "(": "₍",
  ")": "₎",
  a: "ₐ",
  e: "ₑ",
  i: "ᵢ",
  j: "ⱼ",
  o: "ₒ",
  x: "ₓ",
  n: "ₙ",
  m: "ₘ",
  t: "ₜ",
};
const texScript = (str: string, map: Record<string, string>): string | null => {
  let o = "";
  for (const c of str) {
    if (!(c in map)) return null;
    o += map[c];
  }
  return o;
};
export const latexToReadable = (tex: string): string => {
  let s = tex;
  // Environment delimiters (matrices, aligned, cases): drop them; the & column
  // separators and \\ row breaks are turned into spaces / "; " in cleanup.
  s = s.replace(/\\(?:begin|end)\s*\{[^{}]*\}/g, "");
  // Strip styling wrappers (keep the content).
  s = s.replace(
    /\\(?:text|mathrm|mathbf|mathit|mathsf|mathtt|mathcal|mathbb|operatorname)\s*\{([^{}]*)\}/g,
    "$1"
  );
  // Greek + symbol commands -> Unicode. Structural commands (\frac, \sqrt, \bar)
  // aren't in the maps, so they're left intact for the brace loop below.
  s = s.replace(/\\([A-Za-z]+)/g, (m, n) => TEX_GREEK[n] ?? TEX_SYM[n] ?? m);
  // Brace-commands, INNERMOST-FIRST: each pass only matches braces with no
  // nested braces, so looping resolves nesting like \frac{\sqrt{..}}{..} (the
  // \sqrt becomes √(..) first, freeing the \frac on the next pass).
  for (let i = 0; i < 6; i++) {
    const before = s;
    // Accents -> combining marks (computed so no combining char sits in source).
    s = s.replace(
      /\\bar\s*\{([^{}]*)\}/g,
      (_m, x) => x + String.fromCharCode(0x0304)
    );
    s = s.replace(
      /\\hat\s*\{([^{}]*)\}/g,
      (_m, x) => x + String.fromCharCode(0x0302)
    );
    s = s.replace(
      /\\vec\s*\{([^{}]*)\}/g,
      (_m, x) => x + String.fromCharCode(0x20d7)
    );
    s = s.replace(
      /\\tilde\s*\{([^{}]*)\}/g,
      (_m, x) => x + String.fromCharCode(0x0303)
    );
    s = s.replace(
      /\\dot\s*\{([^{}]*)\}/g,
      (_m, x) => x + String.fromCharCode(0x0307)
    );
    s = s.replace(
      /\^\{([^{}]*)\}/g,
      (_m, x) => texScript(x, TEX_SUP) ?? `^(${x})`
    );
    s = s.replace(
      /_\{([^{}]*)\}/g,
      (_m, x) => texScript(x, TEX_SUB) ?? `_(${x})`
    );
    s = s.replace(/\\sqrt\s*\{([^{}]*)\}/g, (_m, x) => `√(${x})`);
    s = s.replace(
      /\\(?:d|t)?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g,
      (_m, a, b) => {
        const w = (x: string) => {
          x = x.trim();
          return /[+\-=\s]/.test(x) && x.length > 1 ? `(${x})` : x;
        };
        return `${w(a)}/${w(b)}`;
      }
    );
    if (s === before) break;
  }
  // Single-char scripts (no braces): x^2 -> x², a_i -> aᵢ.
  s = s.replace(/\^(\\?\w)/g, (_m, x) => texScript(x, TEX_SUP) ?? `^${x}`);
  s = s.replace(/_(\\?\w)/g, (_m, x) => texScript(x, TEX_SUB) ?? `_${x}`);
  s = s.replace(/\\left\s*/g, "").replace(/\\right\s*/g, "");
  s = s.replace(/\s*\\\\\s*/g, "; "); // matrix/aligned row break
  s = s.replace(/\s*&\s*/g, " "); // matrix/aligned column separator
  s = s.replace(/\\[,;:!> ]/g, " "); // spacing commands
  s = s.replace(/[{}]/g, "");
  s = s.replace(/\\([%$&#_])/g, "$1"); // escaped literals
  s = s.replace(/\\([A-Za-z]+)/g, "$1"); // unknown command -> its bare name
  s = s.replace(/\\/g, "");
  return s.replace(/[ \t]+/g, " ").trim();
};

// Utility: extract plain text from React nodes / arrays / markdown node structures
export const getPlainText = (node: any): string => {
  if (node == null) return "";
  if (typeof node === "string") return node;
  if (typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(getPlainText).join("");
  // React element
  if (React && React.isValidElement && React.isValidElement(node)) {
    return getPlainText((node.props as any) && (node.props as any).children);
  }
  // Generic object from remark/rehype
  if (typeof node === "object") {
    if (typeof node.value === "string") return node.value;
    if (node.children) return getPlainText(node.children);
  }
  return "";
};

// Convert Lumi's Markdown answer to clean plain text for copying: strip
// heading/emphasis/link/list/table syntax, keep code blocks verbatim and math
// readable. Students want the prose, not the raw Markdown source.
export const markdownToPlainText = (md: string): string => {
  if (!md || typeof md !== "string") return "";
  const stash: string[] = [];
  const SENT = String.fromCharCode(0); // NUL - cannot occur in markdown text
  let t = md;
  // Protect code (fenced + inline) so their contents aren't stripped.
  t = t.replace(/```[^\n]*\n?([\s\S]*?)```/g, (_m, code) => {
    stash.push(String(code).replace(/\n$/, ""));
    return SENT + (stash.length - 1) + SENT;
  });
  t = t.replace(/`([^`\n]+)`/g, (_m, code) => {
    stash.push(String(code));
    return SENT + (stash.length - 1) + SENT;
  });
  t = t
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1") // images -> alt text
    // Links -> "text (url)" so the destination isn't lost on a plain-text
    // paste; a link whose url equals its text, or an in-page (#) anchor, keeps
    // just the text. (Rich HTML paste keeps the real clickable link.)
    .replace(/\[([^\]]+)\]\(([^)]*)\)/g, (_m, text, url) => {
      const u = String(url).trim();
      return !u || u === text || u.startsWith("#") ? text : `${text} (${u})`;
    })
    .replace(/\[\^([^\]]+)\]/g, "[$1]") // footnote refs/defs: [^1] -> [1]
    // Headings/blockquotes: trim only horizontal space ([ \t]) so the regex
    // can't swallow the preceding blank line and glue blocks together on copy.
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, "") // headings
    .replace(/^[ \t]{0,3}(?:>[ \t]?)+/gm, "") // blockquotes (incl. nested >)
    // Thematic breaks (***, ___, ---, * * *) BEFORE emphasis - otherwise the
    // emphasis rules chew a run of * / _ down into a stray bullet/underscore.
    .replace(/^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/gm, "")
    .replace(/~~(?=\S)(.*?\S)~~/g, "$1") // strikethrough
    // Task-list items -> a real checkbox glyph (BEFORE bullets so the "- "
    // isn't turned into a bullet first): - [ ] -> ☐, - [x] -> ☑.
    .replace(
      /^([ \t]*)[-*+][ \t]+\[([ xX])\][ \t]+/gm,
      (_m, ind, mk) => ind + (mk === " " ? "☐ " : "☑ ")
    )
    .replace(/^([ \t]*)[-*+][ \t]+/gm, "$1• "); // bullet markers
  // Bold/italic, LOOPED so italic nested inside bold is fully unwrapped (the
  // outer ** goes first, then the inner * on the next pass). Underscore
  // emphasis is intentionally NOT stripped: `__init__`/`__name__` dunders and
  // snake_case identifiers are far more common in study prose than `_italic_`.
  for (let i = 0; i < 3; i++) {
    const before = t;
    t = t.replace(/(\*\*\*|\*\*|\*)(?=\S)(.*?\S)\1/g, "$2");
    if (t === before) break;
  }
  // Inline math unwrap (shared so table cells get their FINAL width before
  // padding): real math (incl. digit-led like $3x$, $5+x$, $2\pi r$) is
  // unwrapped; currency ($5, "$5 and $10") and lone amounts are kept.
  const unwrapInlineMath = (str: string) =>
    str.replace(/\$([^$\n]+?)\$/g, (m, inner) => {
      const s = String(inner);
      if (/^\s|\s$/.test(s)) return m; // padded -> currency-ish, keep
      if (/[\^_\\{}]/.test(s)) return latexToReadable(s); // math symbols
      if (/^[^\d]/.test(s)) return latexToReadable(s); // starts non-digit
      if (/^\d[A-Za-z]/.test(s)) return latexToReadable(s); // digit then letter
      if (/[A-Za-z]/.test(s)) return latexToReadable(s); // digit-led + letter
      // A clean PAIRED number ($72$, $8.49$) is the model's math formatting,
      // not currency (currency is unpaired "$5" or padded "$5 and $10").
      if (/^\d[\d.,]*$/.test(s)) return latexToReadable(s);
      return m; // else -> currency, keep
    });
  // Tables -> aligned columns. Only a real block (a |-bearing header line
  // immediately followed by a separator row) is converted, so prose that
  // merely contains a | is never touched. Handles outer-pipe and pipe-less,
  // and pads each column to its widest cell so it lines up in monospace.
  const isTableSep = (l: string) =>
    /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)+\|?[ \t]*$/.test(l);
  const splitCells = (l: string) =>
    l
      .replace(/^[ \t]*\|/, "")
      .replace(/\|[ \t]*$/, "")
      .split("|")
      .map((c) => unwrapInlineMath(c.trim()));
  const lines = t.split("\n");
  const tableOut: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (
      i + 1 < lines.length &&
      /\|/.test(lines[i]!) &&
      isTableSep(lines[i + 1]!)
    ) {
      const rows: string[][] = [splitCells(lines[i]!)]; // header
      i++; // skip the separator row
      while (i + 1 < lines.length && /\|/.test(lines[i + 1]!)) {
        i++;
        rows.push(splitCells(lines[i]!));
      }
      const cols = Math.max(...rows.map((r) => r.length));
      const widths: number[] = [];
      for (let c = 0; c < cols; c++) {
        widths[c] = Math.max(...rows.map((r) => (r[c] || "").length));
      }
      for (const r of rows) {
        tableOut.push(
          r
            .map((cell, c) =>
              c < cols - 1 ? (cell || "").padEnd(widths[c]!) : cell || ""
            )
            .join("  ")
            .replace(/[ \t]+$/, "") // never leave trailing padding
        );
      }
    } else {
      tableOut.push(lines[i]!);
    }
  }
  // Non-table math (table cells were already unwrapped above).
  t = unwrapInlineMath(
    tableOut
      .join("\n")
      .replace(/\$\$([\s\S]*?)\$\$/g, (_m, x) => latexToReadable(x))
  );
  // Restore protected code verbatim (the NUL sentinel can't collide with text).
  t = t.replace(
    new RegExp(SENT + "(\\d+)" + SENT, "g"),
    (_m, i) => stash[Number(i)] ?? ""
  );
  // Per-line trailing-space trim + strip leading/trailing blank lines, but
  // KEEP leading spaces on content lines: a table whose header has an empty
  // leading cell pads that header so its columns sit over the data, and a
  // whole-string .trim() would strip the pad and shift the header out of line.
  return t
    .replace(/\n{3,}/g, "\n\n")
    .split("\n")
    .map((l) => l.replace(/[ \t]+$/, ""))
    .join("\n")
    .replace(/^\n+/, "")
    .replace(/\n+$/, "");
};
