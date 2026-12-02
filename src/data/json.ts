import type { Card } from "./types";

/**
 * Parse JSON that a language model wrote. Models sometimes wrap the object in
 * a code fence, add a sentence before it, use curly quotes, or leave a
 * trailing comma. This strips all of that before giving up. A reply that was
 * cut off part-way (it hit the length ceiling) keeps the items that arrived
 * whole.
 */
export function parseModelJson<T = unknown>(raw: string): T | null {
  if (!raw) return null;
  let text = raw.trim();
  text = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const start = text.search(/[{[]/);
  const end = Math.max(text.lastIndexOf("}"), text.lastIndexOf("]"));
  if (start === -1 || end <= start) return null;
  text = text.slice(start, end + 1);

  try {
    return JSON.parse(text) as T;
  } catch {
    /* fall through to the repair pass */
  }

  const repaired = text
    .replace(/[“”]/g, '\\"')
    .replace(/[‘’]/g, "'")
    .replace(/,(\s*[}\]])/g, "$1");
  try {
    return JSON.parse(repaired) as T;
  } catch {
    /* fall through to the cut-off case */
  }

  // {"cards":[{...},{...},{"front":"unfinish  ->  close the list and the
  // object after the last complete item to keep everything before the cut.
  // The last "}" is usually that item's end; if it sits inside the unfinished
  // one instead (a brace in a formula, say), step back to the one before.
  let cut = repaired.length;
  for (let tries = 0; tries < 12; tries++) {
    cut = repaired.lastIndexOf("}", cut - 1);
    if (cut <= 0) break;
    try {
      return JSON.parse(`${repaired.slice(0, cut + 1)}]}`) as T;
    } catch {
      /* try the brace before this one */
    }
  }
  return null;
}

/**
 * The cards in a reply of the shape {"cards":[{"front","back","category"}]}.
 * A card missing either side is dropped rather than saved half-made, and the
 * cards are numbered in the order they are kept.
 */
export function cardsFromReply(raw: string, limit = Infinity): Card[] {
  const parsed = parseModelJson<{ cards?: unknown }>(raw);
  const list = Array.isArray(parsed?.cards) ? (parsed!.cards as unknown[]) : [];
  const cards: Card[] = [];
  for (const item of list) {
    if (cards.length >= limit) break;
    const c = item as Record<string, unknown> | null;
    const front = String(c?.front ?? "").trim();
    const back = String(c?.back ?? "").trim();
    if (!front || !back) continue;
    cards.push({
      id: cards.length + 1,
      front,
      back,
      category: c?.category ? String(c.category).trim() : null,
    });
  }
  return cards;
}
