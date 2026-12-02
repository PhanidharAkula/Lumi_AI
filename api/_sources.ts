/**
 * The pages a searched answer rests on, for an answer that does not name any.
 *
 * The model is told to give the links it relied on, and the larger one always
 * does. The small one left them out of four of its twelve searched answers
 * on the evals. The search results it quoted from come back attached to the
 * answer either way, so the links can be added here without asking it again.
 *
 * Pure, and underscore-prefixed so the platform treats it as a helper.
 */

/** At most this many links: the ones cited first are the ones leaned on most. */
const MAX_SOURCES = 3;

interface Citation {
  type?: unknown;
  url?: unknown;
}

interface Block {
  type?: unknown;
  citations?: unknown;
}

/** A web address as the text of a link: its site, without the "www.". */
function siteOf(address: string): string | null {
  try {
    const url = new URL(address);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/**
 * A closing line of links to the pages the answer cited, or "" when the
 * answer already carries a link of its own or cited nothing.
 *
 * `content` is the model's finished reply, block by block; `answer` is the
 * text the student was shown.
 */
export function sourceLine(content: unknown, answer: string): string {
  if (!Array.isArray(content) || !answer.trim()) return "";
  if (/https?:\/\//i.test(answer)) return "";

  const links: string[] = [];
  const seen = new Set<string>();
  for (const block of content as Block[]) {
    if (block?.type !== "text" || !Array.isArray(block.citations)) continue;
    for (const citation of block.citations as Citation[]) {
      if (citation?.type !== "web_search_result_location") continue;
      if (typeof citation.url !== "string") continue;
      const site = siteOf(citation.url);
      if (!site || seen.has(citation.url)) continue;
      seen.add(citation.url);
      // Brackets in an address would end the Markdown link early.
      const address = citation.url.replace(/\(/g, "%28").replace(/\)/g, "%29");
      links.push(`[${site}](${address})`);
      if (links.length === MAX_SOURCES) return `\n\n${links.join(", ")}`;
    }
  }
  return links.length ? `\n\n${links.join(", ")}` : "";
}
