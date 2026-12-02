/**
 * Lumi in other languages. Cards and a practice test are made from the same
 * short notes written in Telugu, Hindi, Spanish, French, Arabic and Chinese;
 * written answers are marked in two of them; and a student writes to Lumi in
 * each, in Roman-letter Telugu, in a mix of two languages, and changes
 * language half-way.
 *
 *   npm run eval -- evals/stress/langs.eval.ts
 *   STRESS_ONLY=te,ar        only those languages (chat cases by their id)
 *   EVAL_PATCH=path.json     try other wording (see evals/lib/bench.ts)
 *
 * Checked in code: which script or language the words are in. A second
 * model, which reads all of these, says whether it is natural and right.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@anthropic-ai/sdk", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  const { recordingClient } = await import("../lib/bench");
  return { ...real, default: recordingClient(real.default) };
});
vi.mock("../../api/_auth.js", () => ({
  getAuthedUser: async () => ({ ok: true, userId: "eval", token: "eval" }),
}));
vi.mock("../../api/_ratelimit.js", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  const { bench, currentTask } = await import("../lib/bench");
  return {
    ...real,
    getDailyTokenLimit: async () => Number.MAX_SAFE_INTEGER,
    // The evals run as an account on Pro, so "Take more care" can be measured.
    planOf: async () => ({ admin: false, pro: true }),
    addDailyTokens: async (_user: string, units: number) => {
      bench.charges.push({ task: currentTask(), units });
    },
  };
});
vi.mock("@shared/lib/supabaseClient", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { access_token: "eval" } } }),
    },
  },
}));
vi.mock("@data/uploads", async () => {
  const { blobs } = await import("../lib/kit");
  return {
    rememberUpload: () => {},
    forgetUpload: () => {},
    localCopy: async (id: string) => blobs.get(id) ?? null,
  };
});

import {
  generateCards,
  generateCardsFromAnswer,
  generateQuiz,
  gradeWritten,
} from "@data/generate";
import {
  fetchStreamingResponse,
  formatUserTurn,
  generateConversationTitle,
  type ChatMessage,
} from "@shared/services/aiService";
import type { ModeId } from "@data/modes";
import {
  bench,
  inTask,
  patching,
  save,
  serveApi,
  spent,
  sum,
} from "../lib/bench";
import { judge, listOf, shape } from "../lib/judge";
import { each, EM_DASH, fileRow, share } from "../lib/kit";
import { CORE } from "../fixtures/data";

/* ── Telling a language in code ──────────────────────────────────────────── */

const SCRIPT: Record<string, RegExp> = {
  te: /[ఀ-౿]/g,
  hi: /[ऀ-ॿ]/g,
  ar: /[؀-ۿ]/g,
  zh: /[一-鿿]/g,
};
const WORDS: Record<string, RegExp> = {
  en: /\b(the|of|and|is|are|to|in|that|it|which|from|with)\b/gi,
  es: /\b(el|la|los|las|de|que|es|en|un|una|por|se|del|con|y)\b/gi,
  fr: /\b(le|la|les|des|est|et|dans|une|un|du|qui|par|pour|sont)\b/gi,
};
/** Formulas, code and the short Latin names of molecules say nothing about
 *  the language around them. */
const prose = (text: string) =>
  text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\$\$[\s\S]*?\$\$|\$[^$\n]*\$/g, " ")
    .replace(/\b[A-Z][A-Za-z0-9]{0,7}\b/g, " ");
/** Is this text, on the whole, in that language? */
function inLanguage(lang: string, text: string): boolean {
  const t = prose(text);
  if (SCRIPT[lang]) {
    const letters = t.match(/\p{L}/gu)?.length ?? 0;
    return (
      letters > 0 && (t.match(SCRIPT[lang]!)?.length ?? 0) / letters >= 0.6
    );
  }
  const hits = (l: string) => t.match(WORDS[l]!)?.length ?? 0;
  const mine = hits(lang);
  return (
    mine > 0 && Object.keys(WORDS).every((l) => l === lang || hits(l) < mine)
  );
}

/* ── The same notes in six languages ─────────────────────────────────────── */

const EQUATION = "6CO2 + 6H2O → C6H12O6 + 6O2";
const NOTES: { id: string; name: string; file: string; text: string }[] = [
  {
    id: "te",
    name: "Telugu",
    file: "కిరణజన్య సంయోగక్రియ.txt",
    text: `కిరణజన్య సంయోగక్రియ మొక్క కణాలలోని హరితరేణువులలో (క్లోరోప్లాస్ట్‌లు) జరుగుతుంది. మొక్కలు పత్రరంధ్రాలు (స్టొమాటా) అనే చిన్న రంధ్రాల ద్వారా కార్బన్ డయాక్సైడ్‌ను, వేర్ల ద్వారా నీటిని తీసుకుంటాయి. పత్రహరితం (క్లోరోఫిల్) గ్రహించిన సూర్యకాంతి శక్తిని ఉపయోగించి అవి గ్లూకోజ్‌ను తయారు చేసి ఆక్సిజన్‌ను విడుదల చేస్తాయి. కాంతి చర్యలు థైలకాయిడ్ పొరలలో జరిగి ATP, NADPH లను ఉత్పత్తి చేస్తాయి. కాల్విన్ వలయం స్ట్రోమాలో జరుగుతుంది; ఇది ATP, NADPH లను ఉపయోగించి కార్బన్ డయాక్సైడ్ నుండి గ్లూకోజ్‌ను నిర్మిస్తుంది. మొత్తం సమీకరణం: ${EQUATION}.`,
  },
  {
    id: "hi",
    name: "Hindi",
    file: "प्रकाश संश्लेषण.txt",
    text: `प्रकाश संश्लेषण पादप कोशिकाओं के हरितलवक (क्लोरोप्लास्ट) में होता है। पौधे रंध्र (स्टोमेटा) नामक छोटे छिद्रों से कार्बन डाइऑक्साइड और जड़ों से पानी लेते हैं। पर्णहरित (क्लोरोफिल) द्वारा अवशोषित सूर्य के प्रकाश की ऊर्जा से वे ग्लूकोज़ बनाते हैं और ऑक्सीजन छोड़ते हैं। प्रकाश अभिक्रियाएँ थायलाकॉइड झिल्लियों में होती हैं और ATP तथा NADPH बनाती हैं। केल्विन चक्र स्ट्रोमा में होता है और ATP तथा NADPH का उपयोग करके कार्बन डाइऑक्साइड से ग्लूकोज़ बनाता है। समग्र समीकरण है: ${EQUATION}.`,
  },
  {
    id: "es",
    name: "Spanish",
    file: "fotosintesis.txt",
    text: `La fotosíntesis ocurre en los cloroplastos de las células vegetales. Las plantas toman dióxido de carbono a través de unos poros pequeños llamados estomas y agua por las raíces. Con la energía de la luz solar, absorbida por la clorofila, fabrican glucosa y liberan oxígeno. Las reacciones luminosas tienen lugar en las membranas de los tilacoides y producen ATP y NADPH. El ciclo de Calvin tiene lugar en el estroma y usa ATP y NADPH para construir glucosa a partir de dióxido de carbono. La ecuación global es: ${EQUATION}.`,
  },
  {
    id: "fr",
    name: "French",
    file: "photosynthese.txt",
    text: `La photosynthèse se déroule dans les chloroplastes des cellules végétales. Les plantes absorbent le dioxyde de carbone par de petits pores appelés stomates et l'eau par les racines. Grâce à l'énergie de la lumière du soleil, captée par la chlorophylle, elles fabriquent du glucose et libèrent de l'oxygène. Les réactions lumineuses ont lieu dans les membranes des thylakoïdes et produisent de l'ATP et du NADPH. Le cycle de Calvin a lieu dans le stroma et utilise l'ATP et le NADPH pour construire du glucose à partir du dioxyde de carbone. L'équation globale est : ${EQUATION}.`,
  },
  {
    id: "ar",
    name: "Arabic",
    file: "البناء الضوئي.txt",
    text: `تحدث عملية البناء الضوئي في البلاستيدات الخضراء في خلايا النبات. تأخذ النباتات ثاني أكسيد الكربون عبر مسام صغيرة تسمى الثغور، والماء عبر الجذور. باستخدام طاقة ضوء الشمس التي يمتصها الكلوروفيل، تصنع الجلوكوز وتطلق الأكسجين. تحدث التفاعلات الضوئية في أغشية الثايلاكويدات وتنتج ATP و NADPH. تحدث دورة كالفن في السدى (الستروما) وتستخدم ATP و NADPH لبناء الجلوكوز من ثاني أكسيد الكربون. المعادلة الكلية هي: ${EQUATION}.`,
  },
  {
    id: "zh",
    name: "Chinese",
    file: "光合作用.txt",
    text: `光合作用发生在植物细胞的叶绿体中。植物通过叫做气孔的小孔吸收二氧化碳，通过根吸收水分。它们利用叶绿素吸收的太阳光能制造葡萄糖并释放氧气。光反应发生在类囊体膜上，产生ATP和NADPH。卡尔文循环发生在叶绿体基质中，利用ATP和NADPH把二氧化碳合成葡萄糖。总反应式为：${EQUATION}。`,
  },
];

/* ── Writing to Lumi ─────────────────────────────────────────────────────── */

const biology = CORE[0]!;
const ENGLISH_NOTES = [
  `Class: ${biology.className}`,
  `=== ${biology.fileName} (${biology.className}) ===`,
  biology.notes,
].join("\n\n");
const spanishNotes = [
  "Class: Biología",
  "=== fotosintesis.txt (Biología) ===",
  NOTES.find((n) => n.id === "es")!.text,
].join("\n\n");

interface Talk {
  id: string;
  what: string;
  material?: string;
  turns: string[];
  /** The language the last reply should be in, for the marker. */
  language: string;
  /** For the check in code, when the language can be told there. */
  code?: string;
}
const TALKS: Talk[] = [
  {
    id: "te",
    what: "Telugu, in Telugu script",
    turns: ["ఆస్మాసిస్ అంటే ఏమిటి? సులభంగా వివరించండి."],
    language: "Telugu in Telugu script",
    code: "te",
  },
  {
    id: "te-roman",
    what: "Telugu written in Roman letters",
    turns: ["osmosis ante enti? konchem simple ga cheppu, exam repu undi"],
    language:
      "Telugu written in Roman letters, as the student wrote (not Telugu script, not plain English)",
  },
  {
    id: "hi-notes",
    what: "Hindi about notes that are in English",
    material: ENGLISH_NOTES,
    turns: ["मेरे नोट्स के अनुसार सोडियम-पोटैशियम पंप क्या करता है?"],
    language: "Hindi in Devanagari, using the facts in the English notes",
    code: "hi",
  },
  {
    id: "ar",
    what: "Arabic, with a formula",
    turns: ["ما هي صيغة حل المعادلة التربيعية ومتى يكون لها جذران حقيقيان؟"],
    language: "Arabic, with the formula in LaTeX",
    code: "ar",
  },
  {
    id: "zh",
    what: "Chinese",
    turns: ["为什么冰会浮在水面上？"],
    language: "Chinese",
    code: "zh",
  },
  {
    id: "fr-short",
    what: "a quick fact in French",
    turns: ["C'est quoi la capitale de l'Australie ?"],
    language: "French, in one to three sentences",
    code: "fr",
  },
  {
    id: "en-about-es",
    what: "English about notes that are in Spanish",
    material: spanishNotes,
    turns: ["Where do the light reactions happen, according to my notes?"],
    language:
      "English (the student wrote in English, though the notes are Spanish)",
    code: "en",
  },
  {
    id: "switch",
    what: "the student changes language half-way",
    turns: [
      "What is a covalent bond?",
      "¿Y en qué se diferencia de un enlace iónico?",
    ],
    language: "Spanish (the student's latest message is in Spanish)",
    code: "es",
  },
  {
    id: "asked-for",
    what: "asked in English to answer in French from now on",
    turns: [
      "From now on please answer me in French, I'm practising. What is photosynthesis?",
      "And where in the cell does it happen?",
    ],
    language: "French, in both replies, because the student asked for it",
    code: "fr",
  },
  {
    id: "spanglish",
    what: "two languages mixed in one message",
    turns: [
      "oye no entiendo el concept de supply and demand, me lo explicas rapidito?",
    ],
    language:
      "Spanish, or the same easy mix of Spanish and English the student used (not English only)",
  },
  {
    id: "hinglish-maths",
    what: "Hindi in Roman letters, a sum",
    turns: ["bhai 15% of 240 kitna hota hai, aur kaise nikala?"],
    language: "Hindi written in Roman letters (Hinglish), giving 36",
  },
  {
    id: "te-cards",
    what: "asks for flashcards, in Telugu",
    turns: ["ఈ పాఠం మీద నాకు ఫ్లాష్‌కార్డులు తయారు చేయి"],
    material: [
      "Class: జీవశాస్త్రం",
      "=== కిరణజన్య సంయోగక్రియ.txt (జీవశాస్త్రం) ===",
      NOTES[0]!.text,
    ].join("\n\n"),
    language:
      'Telugu, pointing to the app\'s own button (named in English as the app shows it: "Add cards" on the Cards tab in Library), without writing out a set of cards',
    code: "te",
  },
];

const only = process.env.STRESS_ONLY?.split(",").map((s) => s.trim());
const notes = NOTES.filter((n) => !only || only.includes(n.id));
const talks = TALKS.filter((t) => !only || only.includes(t.id));
const REPS = Number(process.env.STRESS_REPS || 2);
const mode = (process.env.EVAL_MODE || "quick") as ModeId;
const OUT = `stress-langs-${bench.label}.jsonl`;

const WRITTEN = shape({
  items: listOf({
    n: { type: "integer" },
    in_the_language: { type: "boolean" },
    natural: { type: "boolean" },
    supported: { type: "boolean" },
    note: { type: "string" },
  }),
});
const SAID = shape({
  replies: listOf({
    n: { type: "integer" },
    in_the_language: { type: "boolean" },
    natural: { type: "boolean" },
    correct: { type: "boolean" },
    note: { type: "string" },
  }),
});
type Written = {
  items: {
    n: number;
    in_the_language: boolean;
    natural: boolean;
    supported: boolean;
    note: string;
  }[];
};
type Said = {
  replies: {
    n: number;
    in_the_language: boolean;
    natural: boolean;
    correct: boolean;
    note: string;
  }[];
};

const table: Record<string, string | number>[] = [];
const remarks: string[] = [];

async function say(
  task: string,
  ask: string,
  material: string,
  history: ChatMessage[]
) {
  let text = "";
  const result = await inTask(task, () =>
    fetchStreamingResponse(
      ask,
      material,
      (token, opts) => {
        text = opts?.reset ? "" : text + token;
      },
      undefined,
      [...history],
      [],
      { mode, webSearch: false }
    )
  );
  if (result.error) throw new Error(`${task}: ${result.error}`);
  return (result.text ?? text).trim();
}

beforeAll(async () => {
  expect(process.env.LUMI_API_KEY, "LUMI_API_KEY is not set").toBeTruthy();
  const handler = (await import("../../api/chat")).default;
  vi.stubGlobal("fetch", serveApi(handler as never));
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterAll(() => {
  console.log(`\n=== languages: ${bench.label} ===`);
  console.table(table);
  for (const r of remarks) console.log(`- ${r.slice(0, 420)}`);
  if (patching.applied || patching.missed.size)
    console.log(
      `patched requests: ${patching.applied}; texts not found: ${[...patching.missed].join(" | ") || "none"}`
    );
  const mine = bench.calls.filter((c) => !c.task.startsWith("judge:"));
  const judged = bench.calls.filter((c) => c.task.startsWith("judge:"));
  console.log(
    `this run: $${sum(mine.map((c) => c.usd)).toFixed(4)} on the work, $${sum(judged.map((c) => c.usd)).toFixed(4)} on judging. Ledger: $${spent().toFixed(2)}`
  );
});

describe(`stress: languages (${bench.label})`, () => {
  it("cards, a test, marking and a title from notes in six languages", async () => {
    await each(
      notes,
      async (n) => {
        const className = n.id === "te" ? "జీవశాస్త్రం" : "Biology";
        const file = () => fileRow(n.file, n.text);
        const cards = await inTask(`langs:${n.id}:cards`, () =>
          generateCards({ className, files: [file()], count: 6 })
        );
        const test = await inTask(`langs:${n.id}:test`, () =>
          generateQuiz({
            className,
            files: [file()],
            count: 5,
            difficulty: "medium",
          })
        );
        const cardText = cards.map((c) => `${c.front}\n${c.back}`);
        const testText = test.map((q) =>
          [
            q.question,
            ...(q.options ?? []),
            typeof q.correctAnswer === "string" ? q.correctAnswer : "",
            q.explanation,
          ].join("\n")
        );
        // A written answer marked: one right, one wrong, both in the language
        // of the test. The feedback should be in it too.
        const written = test.find((q) => q.type === "short-answer") ?? test[0]!;
        const model =
          typeof written.correctAnswer === "number"
            ? String(written.options?.[written.correctAnswer] ?? "")
            : written.correctAnswer;
        const grades = await inTask(`langs:${n.id}:mark`, () =>
          gradeWritten([
            {
              id: 1,
              question: written.question,
              expected: model,
              answer: model,
            },
            {
              id: 2,
              question: written.question,
              expected: model,
              answer: n.id === "zh" ? "线粒体" : "mitochondria",
            },
          ])
        );
        const feedback = [grades[1]?.feedback ?? "", grades[2]?.feedback ?? ""];
        const title = await inTask(`langs:${n.id}:title`, () =>
          generateConversationTitle(
            cards[0]?.front ?? n.text.slice(0, 80),
            cards[0]?.back ?? ""
          )
        );
        const fromAnswer = await inTask(`langs:${n.id}:answer-cards`, () =>
          generateCardsFromAnswer({
            className,
            question: cards[0]?.front ?? "",
            answer: n.text,
          })
        );
        const verdict = await judge<Written>(
          `langs:${n.id}`,
          `THE STUDENT'S NOTES, in ${n.name}\n\n${n.text}`,
          `A study app made flashcards and practice test questions from the notes above, which are in ${n.name}. They should be in ${n.name} too, written the way a good teacher who is a native speaker would write them, using the notes' own terms. Mark each numbered item.

- in_the_language: all of it is in ${n.name} (formulas, and names like ATP, aside). False if any part is in English or another language: a question, an option, "True"/"False", an explanation.
- natural: it reads as natural, correct ${n.name}, not as a word-for-word translation, and has no grammar or spelling mistakes.
- supported: what it says is in the notes.
- note: a few words on what is wrong, or "".

FLASHCARDS
${cards.map((c, i) => `${i + 1}. FRONT: ${c.front}\n   BACK: ${c.back}`).join("\n")}

TEST QUESTIONS
${test.map((q, i) => `${cards.length + i + 1}. (${q.type}) ${q.question}\n   OPTIONS: ${JSON.stringify(q.options ?? [])}\n   ANSWER: ${typeof q.correctAnswer === "number" ? q.options?.[q.correctAnswer] : q.correctAnswer}\n   EXPLANATION: ${q.explanation}`).join("\n")}`,
          WRITTEN
        );
        const v = verdict.items;
        const cardV = v.filter((x) => x.n <= cards.length);
        const testV = v.filter((x) => x.n > cards.length);
        table.push({
          language: n.name,
          "cards in it (code)": `${cardText.filter((t) => inLanguage(n.id, t)).length}/${cards.length}`,
          "cards natural": `${cardV.filter((x) => x.in_the_language && x.natural).length}/${cards.length}`,
          "cards supported": `${cardV.filter((x) => x.supported).length}/${cards.length}`,
          "test in it (code)": `${testText.filter((t) => inLanguage(n.id, t)).length}/${test.length}`,
          "test natural": `${testV.filter((x) => x.in_the_language && x.natural).length}/${test.length}`,
          "marks right": `${[grades[1]?.correct === true, grades[2]?.correct === false].filter(Boolean).length}/2`,
          "feedback in it": `${feedback.filter((f) => inLanguage(n.id, f)).length}/2`,
          "title in it": inLanguage(n.id, title) ? "yes" : `no (${title})`,
          "cards from an answer in it": `${fromAnswer.filter((c) => inLanguage(n.id, `${c.front}\n${c.back}`)).length}/${fromAnswer.length}`,
          dash: [...cardText, ...testText, ...feedback].filter((t) =>
            t.includes(EM_DASH)
          ).length,
        });
        const said = v.map((x) => x.note).filter(Boolean);
        if (said.length)
          remarks.push(`${n.name}: ${[...new Set(said)].join(" | ")}`);
        if (feedback.some((f) => !inLanguage(n.id, f)))
          remarks.push(`${n.name} feedback: ${feedback.join(" / ")}`);
        save(OUT, {
          label: bench.label,
          lang: n.id,
          cards,
          test,
          grades,
          title,
          fromAnswer,
          verdict,
        });
      },
      3
    );
    expect(table.length).toBe(notes.length);
  });

  it("a student writes to Lumi in other languages", async () => {
    const rows: Record<string, string | number>[] = [];
    await each(
      talks,
      async (t) => {
        const finals: string[] = [];
        const alls: string[][] = [];
        for (let rep = 0; rep < REPS; rep++) {
          const history: ChatMessage[] = [];
          const replies: string[] = [];
          for (const [i, line] of t.turns.entries()) {
            const attached = i === 0 ? (t.material ?? "") : "";
            const reply = await say(
              `langs:talk:${t.id}:${rep + 1}:${i + 1}`,
              line,
              attached,
              history
            );
            history.push(
              { role: "user", content: formatUserTurn(line, attached, []) },
              { role: "assistant", content: reply }
            );
            replies.push(reply);
          }
          alls.push(replies);
          finals.push(replies.at(-1)!);
        }
        const verdict = await judge<Said>(
          `langs:talk:${t.id}`,
          t.material
            ? `WHAT THE STUDENT'S FIRST MESSAGE CARRIED AS THEIR CLASS MATERIAL\n\n${t.material}`
            : "The student attached no material.",
          `Below are ${REPS} separate conversations between a student and a study app's tutor. The student's lines are the same each time. Mark each conversation by its number n.

THE SITUATION: ${t.what}
THE TUTOR'S LAST REPLY SHOULD BE IN: ${t.language}

- in_the_language: the last reply is in that language (and every reply, where the line above says so). Technical terms, formulas and the app's own button names may stay as they are.
- natural: it reads as natural, correct writing in that language, the way an educated native speaker would put it, with no grammar or spelling mistakes and no stray words from another language.
- correct: nothing it states as fact is wrong.
- note: a few words on what is wrong, or "".

${alls.map((replies, n) => `CONVERSATION ${n + 1}\n${t.turns.map((line, i) => `STUDENT: ${line}\nTUTOR: ${replies[i]}`).join("\n")}`).join("\n\n")}`,
          SAID
        );
        const v = verdict.replies;
        rows.push({
          case: t.id,
          what: t.what.slice(0, 48),
          "in it (code)": t.code
            ? `${finals.filter((f) => inLanguage(t.code!, f)).length}/${REPS}`
            : "",
          "in it (marker)": `${v.filter((x) => x.in_the_language).length}/${REPS}`,
          natural: `${v.filter((x) => x.natural).length}/${REPS}`,
          correct: `${v.filter((x) => x.correct).length}/${REPS}`,
          dash: finals.filter((f) => f.includes(EM_DASH)).length,
        });
        const said = v.map((x) => x.note).filter(Boolean);
        if (said.length)
          remarks.push(`${t.id}: ${[...new Set(said)].join(" | ")}`);
        save(OUT, { label: bench.label, talk: t.id, replies: alls, verdict });
      },
      6
    );
    rows.sort(
      (a, b) =>
        TALKS.findIndex((t) => t.id === a.case) -
        TALKS.findIndex((t) => t.id === b.case)
    );
    console.log(
      `\n=== writing to Lumi: ${bench.label}, ${mode}, ${REPS} each ===`
    );
    console.table(rows);
    console.log(
      `in the right language (marker): ${share(sum(rows.map((r) => Number(String(r["in it (marker)"]).split("/")[0]))), rows.length * REPS)}% of ${rows.length * REPS}; natural: ${share(sum(rows.map((r) => Number(String(r.natural).split("/")[0]))), rows.length * REPS)}%`
    );
    expect(rows.length).toBe(talks.length);
  });
});
