/**
 * An answer read aloud.
 *
 * The words are sent to the app's own server, which has them spoken (see
 * api/speak.ts) and sends the sound back. One answer plays at a time:
 * starting another stops the one before it.
 */
import { supabase } from "@shared/lib/supabaseClient";
import { said, startsAgain } from "@shared/lib/budget";
import { deviceZone } from "@shared/lib/zone";
import { markdownToPlainText } from "./markdownText";

/**
 * An answer as it should be heard. What is drawn on the page is not all
 * worth saying: a block of code read aloud is noise, a table is a list of
 * loose words, and formula markup is symbols. Code is named and left out,
 * and the rest is read as plain sentences.
 */
export function speakable(markdown: string): string {
  const withoutCode = (markdown || "")
    .replace(/```[\s\S]*?(```|$)/g, " (There is a code example here.) ")
    // Display maths as its own sentence, without its delimiters.
    .replace(/\$\$([\s\S]*?)\$\$/g, " $1. ")
    .replace(/\\\[([\s\S]*?)\\\]/g, " $1. ")
    .replace(/\\\(([\s\S]*?)\\\)/g, " $1 ");
  const lines = markdownToPlainText(withoutCode)
    // Table rules and leftover markup characters.
    .replace(/^[\s|:-]+$/gm, " ")
    .replace(/[|]/g, ", ")
    .replace(/\\(text|mathrm|mathbf|frac|left|right|cdot|times)\b/g, " ")
    .replace(/[\\{}_^$*#`~]/g, " ")
    .split("\n")
    // A heading, a list item and a paragraph are each a line on the page,
    // and each is said as a sentence of its own. Without a full stop a
    // heading ran straight into the paragraph under it, and the voice
    // paused in the wrong places to make sense of it. The marks that set a
    // list out (a bullet, "1.") are not said.
    .map((line) =>
      line
        .replace(/^\s*(?:[•\-–]|\d{1,2}[.)])\s+/, "")
        .replace(/•/g, " ")
        .replace(/\s+/g, " ")
        .trim()
    )
    .filter(Boolean)
    .map((line) => (/[.!?:;,)]$/.test(line) ? line : `${line}.`));
  return lines.join(" ").trim();
}

/* ── Which voice ── */

export type Voice = "female" | "male";
const VOICE_KEY = "lumiVoice";

/** The voice chosen in this browser (Settings, Voice). Female until someone
 *  chooses. Kept here and not with the account, like the theme. */
export function voiceChoice(): Voice {
  try {
    return localStorage.getItem(VOICE_KEY) === "male" ? "male" : "female";
  } catch {
    return "female";
  }
}

export function chooseVoice(voice: Voice): void {
  try {
    localStorage.setItem(VOICE_KEY, voice);
  } catch {
    /* It is only not kept. */
  }
}

/** How much of the week's listening time is used, in seconds. */
export interface ListenTime {
  used: number;
  limit: number;
  resetsAt?: string;
}

export async function fetchListenTime(): Promise<ListenTime> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const headers: Record<string, string> = {};
  if (session?.access_token)
    headers.Authorization = `Bearer ${session.access_token}`;
  const zone = deviceZone();
  if (zone) headers["X-Lumi-Zone"] = zone;
  const resp = await fetch("/api/speak", { headers });
  if (!resp.ok) throw new Error(`listen time ${resp.status}`);
  return (await resp.json()) as ListenTime;
}

export type Listening = "idle" | "loading" | "playing";

let current: { stop: () => void } | null = null;

/** Stop whatever is being read. */
export function stopListening(): void {
  current?.stop();
  current = null;
}

/**
 * Read `markdown` aloud. `onState` hears how far it has got; the promise
 * resolves when the reading ends or is stopped, and rejects with a sentence
 * to show when it could not be read.
 */
export async function listenTo(
  markdown: string,
  onState: (state: Listening) => void
): Promise<void> {
  stopListening();
  const text = speakable(markdown);
  if (!text) throw new Error("There is nothing in this answer to read aloud.");

  const control = new AbortController();
  let audio: HTMLAudioElement | null = null;
  let url = "";
  let finish: (() => void) | null = null;
  const mine = {
    stop: () => {
      control.abort();
      audio?.pause();
      if (url) URL.revokeObjectURL(url);
      onState("idle");
      finish?.();
    },
  };
  current = mine;
  onState("loading");

  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (session?.access_token)
      headers.Authorization = `Bearer ${session.access_token}`;
    const zone = deviceZone();
    if (zone) headers["X-Lumi-Zone"] = zone;
    const resp = await fetch("/api/speak", {
      method: "POST",
      headers,
      body: JSON.stringify({ text, voice: voiceChoice() }),
      signal: control.signal,
    });
    if (!resp.ok) {
      const data = await resp.json().catch(() => ({}) as any);
      throw new Error(
        said(
          data.error || "Couldn't read that aloud just now. Try again.",
          data.code === "listen_used" ? startsAgain(data.resetsAt) : ""
        )
      );
    }
    // Either the sound itself, or the sound with the pace to play each
    // sentence at (see evenPace in api/speak.ts).
    let pace: [number, number, number][] = [];
    let sound: Blob;
    if ((resp.headers.get("content-type") ?? "").includes("json")) {
      const made = (await resp.json()) as {
        audio?: string;
        pace?: [number, number, number][];
        error?: string;
      };
      if (!made.audio) {
        throw new Error(
          made.error || "Couldn't read that aloud just now. Try again."
        );
      }
      const bytes = Uint8Array.from(atob(made.audio), (c) => c.charCodeAt(0));
      sound = new Blob([bytes], { type: "audio/mpeg" });
      pace = Array.isArray(made.pace) ? made.pace : [];
    } else {
      sound = await resp.blob();
    }
    if (control.signal.aborted) return;
    url = URL.createObjectURL(sound);
    audio = new Audio(url);
    if (pace.length) {
      // Each sentence at its own speed, a little either side of as recorded,
      // so the whole answer is heard at one pace. The pitch is kept.
      const player = audio;
      player.preservesPitch = true;
      let at = 0;
      const keep = () => {
        if (player.paused && player.currentTime > 0 && !player.ended) return;
        const now = player.currentTime;
        while (at < pace.length - 1 && now >= pace[at]![1]) at += 1;
        while (at > 0 && now < pace[at]![0]) at -= 1;
        const want = pace[at]![2];
        if (Math.abs(player.playbackRate - want) > 0.004) {
          player.playbackRate = want;
        }
      };
      player.addEventListener("timeupdate", keep);
      player.addEventListener("playing", keep);
    }
    await new Promise<void>((resolve, reject) => {
      finish = resolve;
      audio!.onended = () => resolve();
      audio!.onerror = () =>
        reject(new Error("Couldn't play that just now. Try again."));
      onState("playing");
      audio!
        .play()
        .catch(() =>
          reject(new Error("Couldn't play that just now. Try again."))
        );
    });
  } catch (err) {
    if (control.signal.aborted) return;
    throw err instanceof Error
      ? err
      : new Error("Couldn't read that aloud just now. Try again.");
  } finally {
    if (current === mine) {
      current = null;
      if (url) URL.revokeObjectURL(url);
      onState("idle");
    }
  }
}
