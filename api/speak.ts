/**
 * Vercel serverless function - an answer read aloud.
 *
 * The browser sends the words of one answer; this sends back speech, made by
 * ElevenLabs. It is for Pro accounts (the screen shows everyone else a lock;
 * this refuses a request that asks all the same), and each account has its
 * own listening time for the week, counted in seconds of speech and kept
 * apart from the allowance for questions: one answer read aloud costs as
 * much as hundreds of answers written.
 *
 *   POST { text }  ->  audio/mpeg
 *   GET            ->  { used, limit, resetsAt, resetsIn }   (seconds)
 *
 *   POST { text, voice }   voice is "female" (the default) or "male"
 *
 * Needs ELEVENLABS_API_KEY. ELEVENLABS_MODEL chooses the voice model.
 */
import { getAuthedUser } from "./_auth.js";
import { weekFor, zoneOf } from "./_day.js";
import {
  LISTEN_WEEK_SEC,
  MAX_SPEAK_CHARS,
  SPEECH_CHARS_PER_SEC,
} from "./_models.js";
import {
  addListenSeconds,
  countCall,
  getListenSeconds,
  planOf,
  aiPaused,
  stoppedFor,
} from "./_ratelimit.js";

const MODEL = process.env.ELEVENLABS_MODEL || "eleven_flash_v2_5";

/**
 * The two voices there are to choose between (Settings, Voice), each one of
 * ElevenLabs' own, with how it reads. The browser names "female" or "male"
 * and never a voice id, so a request cannot be read in a voice the app does
 * not offer. ELEVENLABS_VOICE_FEMALE and ELEVENLABS_VOICE_MALE replace the
 * voices.
 *
 * Chosen by measurement, not by ear: the same seven-sentence answer was
 * read by each candidate and timed letter by letter. `speed` is a little
 * over the voice's own pace (1), which was slow for an answer someone is
 * following on screen; the service takes 0.7 to 1.2.
 *   Female, Bella (American). Of five American voices she and one other
 *   kept the steadiest pace from sentence to sentence (within 7%), and her
 *   pauses were the most regular of all (about half a second each, never
 *   more than 0.08 s apart). Matilda, used first, paused 0.6 s after every
 *   sentence and sounded slow to start; Alice, used second, was even but
 *   British, and at 1.12 a little fast.
 *   Male, Eric (American). Liked as he is; 1.15 and then 1.08 were both
 *   heard as a little fast, and so were 1.04 and his own pace: a little under it.
 */
const VOICES = {
  female: {
    id: process.env.ELEVENLABS_VOICE_FEMALE || "hpp4J3VqNfWAUOO0d1Us",
    model: MODEL,
    even: false,
    settings: { stability: 0.85, similarity_boost: 0.75, speed: 1.08 },
  },
  male: {
    id: process.env.ELEVENLABS_VOICE_MALE || "cjVigY5qzO86Huf0OWal",
    // On the quicker model his pace swung by 11 to 14% from sentence to
    // sentence and ran 11 to 16% faster in the second half of an answer,
    // with pauses anywhere from 0.25 to 1 s: heard as starting one speed
    // and ending another. On this model, held steadier, it is 8% and 5%.
    model: "eleven_turbo_v2_5",
    // And what is left is evened out as it plays (see evenPace).
    even: true,
    settings: { stability: 0.9, similarity_boost: 0.75, speed: 0.91 },
  },
};
/** The voice a request asks for: the female one unless it says "male". */
export const voiceFor = (value: unknown) =>
  value === "male" ? VOICES.male : VOICES.female;

function sendJson(res: any, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

async function readBody(req: any): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 200_000) throw new Error("too large");
    chunks.push(Buffer.from(chunk));
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

/** The text that will be spoken: tidied, and no longer than one reading may
 *  be, ending on a whole sentence where it had to be cut. */
export function spoken(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length <= MAX_SPEAK_CHARS) return text;
  const cut = text.slice(0, MAX_SPEAK_CHARS);
  const end = Math.max(
    cut.lastIndexOf(". "),
    cut.lastIndexOf("? "),
    cut.lastIndexOf("! ")
  );
  return end > MAX_SPEAK_CHARS / 2 ? cut.slice(0, end + 1) : cut;
}

/** Seconds of speech a text is counted as. */
export const secondsFor = (text: string) =>
  Math.max(1, Math.ceil(text.length / SPEECH_CHARS_PER_SEC));

/* ── One pace through an answer ──────────────────────────────────────────── */

interface Alignment {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
}

/** How far a sentence may be nudged: little enough that it is never heard
 *  as speeded up or slowed down, only as steady. */
const NUDGE = 0.14;
/** Too short to time: "Yes." takes as long as it takes. */
const SHORT = 25;

/**
 * A voice reads each sentence at its own pace: measured on every voice
 * tried, one sentence is up to a fifth quicker than the next, and a short
 * answer is then heard as starting fast and ending slow. The service tells
 * when each letter is said, so the pace of every sentence is known, and the
 * player can run each one a little quicker or slower to bring them all to
 * the pace of the middle one.
 *
 * Returns, for each sentence, when it starts and ends in the sound and how
 * fast to play it (1 is as recorded). Pure, and never throws: anything it
 * cannot make sense of plays as recorded.
 */
export function evenPace(alignment: unknown): [number, number, number][] {
  const a = alignment as Partial<Alignment> | null;
  const chars = a?.characters;
  const starts = a?.character_start_times_seconds;
  const ends = a?.character_end_times_seconds;
  if (
    !Array.isArray(chars) ||
    !Array.isArray(starts) ||
    !Array.isArray(ends) ||
    chars.length === 0 ||
    starts.length !== chars.length ||
    ends.length !== chars.length
  ) {
    return [];
  }
  const sentences: { from: number; to: number; pace: number | null }[] = [];
  let first = 0;
  for (let i = 0; i < chars.length; i++) {
    const last = i === chars.length - 1;
    // A sentence ends at a full stop, question or exclamation mark with a
    // space after it: the point in "3.14" ends nothing.
    const ends_here = /[.!?]/.test(chars[i]!) && chars[i + 1] === " ";
    if (!ends_here && !last) continue;
    const length = i - first + 1;
    const took = Number(ends[i]) - Number(starts[first]);
    sentences.push({
      from: Number(starts[first]),
      // Up to where the next one begins, so its pause plays at its pace too.
      to: last
        ? Number(ends[i])
        : Number(starts[Math.min(i + 2, chars.length - 1)]),
      pace: length >= SHORT && took > 0 ? length / took : null,
    });
    first = i + 2;
    if (first >= chars.length) break;
  }
  const paces = sentences
    .map((s) => s.pace)
    .filter((p): p is number => p !== null && Number.isFinite(p))
    .sort((x, y) => x - y);
  if (paces.length < 2) return [];
  const middle = paces[Math.floor(paces.length / 2)]!;
  return sentences
    .filter(
      (s) => Number.isFinite(s.from) && Number.isFinite(s.to) && s.to > s.from
    )
    .map((s) => [
      Number(s.from.toFixed(3)),
      Number(s.to.toFixed(3)),
      s.pace === null
        ? 1
        : Number(
            Math.min(1 + NUDGE, Math.max(1 - NUDGE, middle / s.pace)).toFixed(3)
          ),
    ]);
}

export default async function handler(req: any, res: any): Promise<void> {
  if (req.method !== "POST" && req.method !== "GET") {
    return sendJson(res, 405, { error: "Method not allowed" });
  }
  const auth = await getAuthedUser(req);
  if (!auth.ok) {
    return sendJson(res, auth.status, { error: "Please sign in." });
  }
  const [account, paused] = await Promise.all([
    // Read now: see chat.ts. The readout of time left may use the copy.
    planOf(auth.userId, auth.token, req.method === "POST"),
    req.method === "POST" ? aiPaused(auth.token) : false,
  ]);
  // Stopped by an admin (see stoppedFor). The readout of time left is not.
  const stopped = req.method === "POST" && stoppedFor(account, paused);
  if (stopped) return sendJson(res, 403, stopped);
  if (!account.pro) {
    return sendJson(res, 403, {
      code: "pro_only",
      error: "Listening to answers is part of Pro.",
    });
  }

  const who = auth.meterId ?? auth.userId;
  const week = weekFor(zoneOf(req), Date.now());
  const used = await getListenSeconds(who, week.day);

  if (req.method === "GET") {
    if (used === null) {
      return sendJson(res, 503, {
        error: "Listening time is unavailable now.",
      });
    }
    return sendJson(res, 200, {
      used,
      limit: LISTEN_WEEK_SEC,
      resetsAt: week.resetsAt,
      resetsIn: week.resetsIn,
    });
  }

  let text = "";
  let voice = VOICES.female;
  try {
    const body = await readBody(req);
    text = spoken(body.text);
    voice = voiceFor(body.voice);
  } catch {
    return sendJson(res, 400, { error: "Invalid request body" });
  }
  if (!text) return sendJson(res, 400, { error: "There is nothing to read." });

  const seconds = secondsFor(text);
  // A store that cannot be read lets the reading through, as it does a
  // question (see admit in _ratelimit.ts).
  if ((used ?? 0) + seconds > LISTEN_WEEK_SEC) {
    return sendJson(res, 429, {
      code: "listen_used",
      error:
        (used ?? 0) >= LISTEN_WEEK_SEC
          ? "You've used this week's listening time."
          : "There isn't enough of this week's listening time left for this answer.",
      resetsAt: week.resetsAt,
      resetsIn: week.resetsIn,
    });
  }

  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) {
    return sendJson(res, 503, { error: "Listening is unavailable right now." });
  }

  let upstream: Response;
  try {
    upstream = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice.id)}/${
        voice.even ? "with-timestamps" : "stream"
      }?output_format=mp3_44100_128`,
      {
        method: "POST",
        headers: {
          "xi-api-key": key,
          "Content-Type": "application/json",
          Accept: voice.even ? "application/json" : "audio/mpeg",
        },
        body: JSON.stringify({
          text,
          model_id: voice.model,
          voice_settings: voice.settings,
        }),
        signal: AbortSignal.timeout(60_000),
      }
    );
  } catch (err) {
    console.error("[speak] could not reach the voice service:", err);
    return sendJson(res, 502, {
      error: "Couldn't reach the voice just now. Try again in a moment.",
    });
  }
  if (!upstream.ok || !upstream.body) {
    const detail = await upstream.text().catch(() => "");
    console.error(
      "[speak] voice service said",
      upstream.status,
      detail.slice(0, 300)
    );
    // The voice service's own allowance for the month is used up. Trying
    // again in a moment will not help, so it is not said that it will.
    if (/quota_exceeded/.test(detail)) {
      return sendJson(res, 503, {
        error: "Listening is unavailable right now.",
      });
    }
    return sendJson(res, 502, {
      error: "The voice couldn't read that just now. Try again in a moment.",
    });
  }

  // Charged once the voice has begun to answer: a reading that never
  // started costs the person nothing.
  const charge = () =>
    Promise.all([
      addListenSeconds(who, seconds, week.day),
      countCall("listen"),
    ]);
  res.statusCode = 200;
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Lumi-Listen-Seconds", String(seconds));
  if (voice.even) {
    // The sound together with when each sentence is said, so the player
    // can hold one pace through it.
    try {
      const made = (await upstream.json()) as {
        audio_base64?: string;
        alignment?: unknown;
      };
      if (!made.audio_base64) throw new Error("no sound came back");
      await charge();
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          audio: made.audio_base64,
          pace: evenPace(made.alignment),
        })
      );
    } catch (err) {
      console.error("[speak] the reading could not be read:", err);
      if (!res.headersSent) {
        res.statusCode = 502;
        res.setHeader("Content-Type", "application/json");
      }
      res.end(
        JSON.stringify({
          error:
            "The voice couldn't read that just now. Try again in a moment.",
        })
      );
    }
    return;
  }
  res.setHeader("Content-Type", "audio/mpeg");
  const charged = charge();
  try {
    const reader = upstream.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(Buffer.from(value));
    }
  } catch (err) {
    console.error("[speak] the reading broke off:", err);
  } finally {
    await charged;
    res.end();
  }
}
