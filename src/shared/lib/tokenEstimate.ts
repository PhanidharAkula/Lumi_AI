/**
 * A count of the tokens in a piece of text, close enough to budget with and
 * cheap enough to run over a whole thread.
 *
 * How much text makes a token depends on what the text is. Measured with the
 * provider's own counter on eighteen samples (November 2026): English notes
 * come to a token every 2.7 characters, code every 2.5, a table of numbers or
 * a page of LaTeX every 1.4 to 1.5, and Chinese, Japanese and Korean about
 * one token a character. Counting "a token every few characters" for
 * everything, as this used to, came out 10% short on English and 70% short on
 * Chinese, so material in other scripts went through at three times its
 * budget.
 *
 * So each character is weighed by what it is. On the same samples this lands
 * between 31% under (German, whose long words split into more pieces) and
 * 17% over. The samples and their real counts are in
 * evals/fixtures/scripts.ts, and tests/tokens.test.ts holds this to them.
 *
 * The server keeps its own copy (api/_tokens.ts) because the two are built
 * separately. The same test checks that they agree.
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
    letters * 0.33 + // a to z and spaces
      digits * 0.7 +
      marks * 1 + // punctuation, symbols, line breaks
      cyrillic * 0.42 +
      other * 0.85 + // accents, Greek, Arabic, Indic scripts, maths signs
      wide * 1.15 + // Chinese, Japanese, Korean
      astral * 2 // each half of an emoji or a maths italic letter
  );
}
