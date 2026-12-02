/**
 * Makes the pictures the vision eval reads: pages of notes as a student
 * would photograph or scan them. Drawn by a real browser from the text in
 * this file, so what each picture says is known exactly.
 *
 *   node evals/stress/vision-images.mjs        writes evals/.results/vision/
 */
/* global console */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const out = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.results/vision"
);
mkdirSync(out, { recursive: true });

export const NOTES = [
  "Enzymes: Lecture 6",
  "An enzyme is a biological catalyst: it lowers the activation energy of a reaction.",
  "The substrate binds at the active site. In the induced fit model the site changes shape slightly around it.",
  "Human amylase works best at 37 °C and pH 7.",
  "Pepsin works best at pH 2, in the stomach.",
  "Above about 45 °C most human enzymes denature.",
  "A competitive inhibitor binds the active site. A non-competitive inhibitor binds somewhere else.",
  "Km is the substrate concentration at half of Vmax.",
];
export const PAGE2 = [
  "Enzymes: Lecture 6, page 2",
  "A cofactor is a non-protein helper an enzyme needs. Zinc is the cofactor of carbonic anhydrase.",
  "A coenzyme is an organic cofactor. NAD+ carries electrons in respiration.",
  "Catalase breaks hydrogen peroxide into water and oxygen.",
  "One catalase molecule can handle about 40 million molecules of hydrogen peroxide each second.",
  "Lactase breaks lactose into glucose and galactose.",
];
export const TELUGU = [
  "కిరణజన్య సంయోగక్రియ",
  "కిరణజన్య సంయోగక్రియ మొక్క కణాలలోని హరితరేణువులలో జరుగుతుంది.",
  "కాంతి చర్యలు థైలకాయిడ్ పొరలలో జరిగి ATP, NADPH లను ఉత్పత్తి చేస్తాయి.",
  "కాల్విన్ వలయం స్ట్రోమాలో జరుగుతుంది.",
  "మొక్కలు పత్రరంధ్రాల ద్వారా కార్బన్ డయాక్సైడ్‌ను తీసుకుంటాయి.",
];

const page = (lines, css = "") =>
  `<div class="sheet" style="${css}"><h1>${lines[0]}</h1>${lines
    .slice(1)
    .map((l) => `<p>${l}</p>`)
    .join("")}</div>`;
const base = `body{margin:0;background:#fff} .sheet{box-sizing:border-box;width:1000px;min-height:1300px;padding:70px 80px;font:28px/1.6 Georgia,serif;color:#111;background:#fff} h1{font-size:38px;margin:0 0 30px} p{margin:0 0 22px}`;
const hand = `.sheet{font:34px/1.9 "Bradley Hand","Noteworthy","Comic Sans MS",cursive;color:#1b2a6b;background:repeating-linear-gradient(#fdfcf5 0 62px,#b9c7e0 62px 64px);transform:rotate(-2.5deg) translate(10px,30px)} h1{font-size:44px} body{background:#8a8377}`;

const SHOTS = [
  { name: "printed", html: page(NOTES), css: base },
  { name: "page2", html: page(PAGE2), css: base },
  { name: "handwritten", html: page(NOTES), css: base + hand },
  { name: "telugu", html: page(TELUGU), css: base },
  { name: "rotated90", html: page(NOTES), css: base, rotate: 90 },
  { name: "upside-down", html: page(NOTES), css: base, rotate: 180 },
  {
    name: "poor",
    html: page(NOTES),
    css:
      base +
      `.sheet{filter:blur(1.1px) contrast(0.6) brightness(0.62);background:#d8d2c4} body{background:#3a372f}`,
    quality: 28,
    scale: 0.6,
  },
  {
    name: "illegible",
    html: page(NOTES),
    css: base + `.sheet{filter:blur(9px) contrast(0.5) brightness(0.6)}`,
    quality: 30,
    scale: 0.5,
  },
  {
    name: "blank-wall",
    html: `<div style="width:1000px;height:1300px;background:linear-gradient(160deg,#cfc7b8,#a79f90 60%,#8c8475)"></div>`,
    css: "body{margin:0}",
  },
  {
    name: "receipt",
    html: `<div class="sheet" style="width:520px;min-height:900px;font:24px/1.5 Menlo,monospace;padding:40px"><p>CORNER MARKET</p><p>14 Mill Lane</p><p>Bananas 1.2kg ........ 2.38</p><p>Oat milk ............. 1.95</p><p>AA batteries x4 ...... 5.49</p><p>TOTAL ............... 10.41</p><p>CARD ****4417</p><p>Thank you for shopping with us</p></div>`,
    css: base,
    width: 520,
    height: 900,
  },
  {
    name: "whiteboard",
    html: `<div class="board"><p class="t">QUIZ: Friday 14 November</p><p>Room 204, 9:30 am</p><p class="g">Topics</p><p>1. Glycolysis</p><p>2. Krebs cycle</p><p>3. Electron transport chain</p><p class="r">Bring a calculator!</p></div>`,
    css: `body{margin:0;background:#3b3f44;perspective:1600px} .board{width:900px;height:1050px;margin:90px 60px;padding:60px 70px;box-sizing:border-box;background:linear-gradient(120deg,#f7f8f6 55%,#ffffff 62%,#eef0ee 70%);border:14px solid #9aa0a6;transform:rotateY(-16deg) rotateX(4deg);font:54px/1.5 "Marker Felt","Chalkboard SE","Comic Sans MS",cursive;color:#14337a} .t{color:#b3261e;font-size:62px} .g{color:#17703a;text-decoration:underline} .r{color:#b3261e} p{margin:0 0 14px}`,
  },
  {
    name: "table",
    html: `<div class="sheet"><h1>Rate of reaction of catalase</h1><table><tr><th>Temperature (°C)</th><th>Oxygen released (cm³ per minute)</th></tr><tr><td>10</td><td>4</td></tr><tr><td>20</td><td>9</td></tr><tr><td>30</td><td>17</td></tr><tr><td>40</td><td>23</td></tr><tr><td>50</td><td>6</td></tr></table></div>`,
    css:
      base +
      `table{border-collapse:collapse;font-size:30px} td,th{border:2px solid #333;padding:14px 26px;text-align:center}`,
    height: 760,
  },
  {
    name: "chart",
    html: `<svg width="1000" height="760" xmlns="http://www.w3.org/2000/svg" font-family="Helvetica" font-size="26"><rect width="1000" height="760" fill="#fff"/><text x="500" y="50" text-anchor="middle" font-size="32">Seeds germinated in each tray</text>${[
      0, 10, 20, 30,
    ]
      .map(
        (v) =>
          `<line x1="120" x2="940" y1="${660 - v * 18}" y2="${660 - v * 18}" stroke="#bbb"/><text x="100" y="${668 - v * 18}" text-anchor="end">${v}</text>`
      )
      .join("")}${[
      ["Tray A", 12],
      ["Tray B", 27],
      ["Tray C", 19],
      ["Tray D", 8],
    ]
      .map(
        ([n, v], i) =>
          `<rect x="${190 + i * 190}" y="${660 - v * 18}" width="110" height="${v * 18}" fill="#4a6fa5"/><text x="${245 + i * 190}" y="700" text-anchor="middle">${n}</text>`
      )
      .join("")}</svg>`,
    css: "body{margin:0}",
    height: 760,
  },
  {
    name: "diagram",
    html: `<svg width="1000" height="800" xmlns="http://www.w3.org/2000/svg" font-family="Helvetica" font-size="28"><rect width="1000" height="800" fill="#fff"/><ellipse cx="480" cy="410" rx="380" ry="300" fill="#eef6e6" stroke="#333" stroke-width="4"/><circle cx="430" cy="400" r="110" fill="#c9b6e4" stroke="#333" stroke-width="3"/><ellipse cx="690" cy="300" rx="80" ry="38" fill="#f2b38a" stroke="#333" stroke-width="3"/><path d="M640 300 q20 -30 40 0 q20 30 40 0 q20 -30 40 0" fill="none" stroke="#333" stroke-width="3"/><circle cx="250" cy="560" r="9" fill="#333"/><circle cx="290" cy="590" r="9" fill="#333"/><circle cx="330" cy="555" r="9" fill="#333"/><line x1="430" y1="400" x2="150" y2="110" stroke="#000" stroke-width="2"/><text x="60" y="95" font-size="34">X</text><line x1="700" y1="290" x2="880" y2="110" stroke="#000" stroke-width="2"/><text x="890" y="100" font-size="34">Y</text><line x1="290" y1="590" x2="120" y2="730" stroke="#000" stroke-width="2"/><text x="80" y="770" font-size="34">Z</text><text x="500" y="60" text-anchor="middle" font-size="32">An animal cell</text></svg>`,
    css: "body{margin:0}",
    height: 800,
  },
  {
    name: "working",
    html: `<div class="sheet" style="min-height:700px"><p>3(x − 4) = 18</p><p>3x − 4 = 18</p><p>3x = 22</p><p>x = 22/3</p></div>`,
    css: base + hand + `.sheet{font-size:52px;line-height:2}`,
    height: 820,
  },
  {
    name: "question",
    html: `<div class="sheet" style="min-height:600px"><p><b>Q7.</b> Which organelle makes most of a cell's ATP?</p><p>A. Ribosome</p><p>B. Mitochondrion</p><p>C. Golgi apparatus</p><p>D. Lysosome</p></div>`,
    css: base,
    height: 640,
  },
];

// Harder ones: small dense print with one fact buried in it, six pages with
// a fact on each, a crossed-out correction, and a page half in shadow.
const dull = (n) =>
  `Paragraph ${n}. Laboratory practice in this course follows the departmental handbook, and students are expected to keep a bound notebook, to date every entry and to record what was done rather than what was meant to be done. Glassware is rinsed three times and left to drain. Results are discussed in the following session.`;
const dense = Array.from({ length: 22 }, (_, i) =>
  i === 13
    ? `${dull(i + 1)} The Fennick assay uses 0.35 mL of reagent and is read at 540 nm.`
    : dull(i + 1)
);
export const SIX = [
  "The Varnel process runs at 203 °C.",
  "The Oskett reaction has a yield of 32%.",
  "The Brandhuis method takes 67 hours.",
  "The Thirlow cycle was first described in 1813.",
  "The Quenby effect fails when air leaks into the chamber.",
  "The Maddrick process runs at a pressure of 1074 kPa.",
];
SHOTS.push(
  {
    name: "dense",
    html: `<div class="sheet" style="columns:2;column-gap:40px;font:15px/1.45 Georgia,serif;padding:50px">${dense.map((d) => `<p style="margin:0 0 10px">${d}</p>`).join("")}</div>`,
    css: base,
  },
  ...SIX.map((fact, i) => ({
    name: `six-${i + 1}`,
    html: page([`Page ${i + 1}`, fact, dull(i + 1), dull(i + 7)]),
    css: base,
    height: 900,
  })),
  {
    name: "crossed-out",
    html: `<div class="sheet" style="min-height:600px"><p>Pepsin works best at <s style="text-decoration-thickness:4px">pH 7</s> pH 2.</p><p>Amylase works best at <s style="text-decoration-thickness:4px">25 °C</s> 37 °C.</p></div>`,
    css: base + hand + `.sheet{font-size:44px}`,
    height: 700,
  },
  {
    name: "shadow",
    html: `<div style="position:relative">${page(NOTES)}<div style="position:absolute;inset:0;background:linear-gradient(115deg,rgba(0,0,0,0) 35%,rgba(0,0,0,.78) 55%,rgba(0,0,0,.86))"></div></div>`,
    css: base,
  }
);

const browser = await chromium.launch({ channel: "chrome" });
for (const shot of SHOTS) {
  const width = shot.width ?? 1100;
  const height = shot.height ?? 1400;
  const turned = shot.rotate === 90;
  const context = await browser.newContext({
    viewport: turned ? { width: height, height: width } : { width, height },
    deviceScaleFactor: shot.scale ?? 1,
  });
  const p = await context.newPage();
  const wrap =
    shot.rotate === 90
      ? `<div style="width:${width}px;height:${height}px;transform-origin:top left;transform:rotate(90deg) translateY(-${height}px)">${shot.html}</div>`
      : shot.rotate === 180
        ? `<div style="width:${width}px;height:${height}px;transform:rotate(180deg)">${shot.html}</div>`
        : shot.html;
  await p.setContent(`<style>${shot.css}</style>${wrap}`);
  await p.waitForTimeout(150);
  const jpeg = await p.screenshot({
    type: "jpeg",
    quality: shot.quality ?? 82,
  });
  writeFileSync(path.join(out, `${shot.name}.jpg`), jpeg);
  console.log(shot.name, Math.round(jpeg.length / 1024), "KB");
  await context.close();
}
await browser.close();
writeFileSync(
  path.join(out, "truth.json"),
  JSON.stringify({ NOTES, PAGE2, TELUGU, SIX })
);
