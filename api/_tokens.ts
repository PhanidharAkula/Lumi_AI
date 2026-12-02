/**
 * A count of the tokens in a piece of text, for the limits the server puts on
 * a request before it is sent to a model. The model reports the exact count
 * afterwards, and that is what a request is charged by.
 *
 * This is the same arithmetic as src/shared/lib/tokenEstimate.ts in the app,
 * which explains where the weights come from. The two are built separately,
 * so each has its own copy, and tests/tokens.test.ts checks that they agree.
 *
 * Underscore-prefixed so the platform treats it as a helper, not a route.
 */
export function estimateTokens(text: string | null | undefined): number {
  if (!text) return 0;
  let letters = 0;
  let digits = 0;
  let marks = 0;
  let cyrillic = 0;
  let other = 0;
  let wide = 0;
  let astral = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) {
      if ((c >= 97 && c <= 122) || (c >= 65 && c <= 90) || c === 32) letters++;
      else if (c >= 48 && c <= 57) digits++;
      else marks++;
    } else if (c >= 0x400 && c < 0x530) cyrillic++;
    else if (c < 0x2e80) other++;
    else if (c >= 0xd800 && c <= 0xdfff) astral++;
    else wide++;
  }
  return Math.ceil(
    letters * 0.33 +
      digits * 0.7 +
      marks * 1 +
      cyrillic * 0.42 +
      other * 0.85 +
      wide * 1.15 +
      astral * 2
  );
}

/** Text with any half of a character pair that lost its other half replaced.
 *  Cutting a long text can split one (an emoji, a maths italic letter), and a
 *  request carrying half a character can be refused whole. */
export function wellFormed(text: string): string {
  return text.replace(
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
    "�"
  );
}

/**
 * The start of `text`, cut so that it comes to at most `maxTokens` by the
 * estimate above. Text within the limit is returned as it is.
 */
export function clipTokens(text: string, maxTokens: number): string {
  let kept = text;
  let size = estimateTokens(kept);
  // Each pass cuts in proportion to the overshoot; two or three are enough.
  for (let pass = 0; size > maxTokens && pass < 8; pass++) {
    kept = kept.slice(0, Math.floor(kept.length * (maxTokens / size) * 0.98));
    size = estimateTokens(kept);
  }
  return size > maxTokens ? "" : kept;
}
