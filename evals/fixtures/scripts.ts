/**
 * Short passages in different scripts and styles, each with the number of
 * tokens the provider's own counter gave for it on 2026-11-26. The small and
 * the medium model agreed on every one. The app's token estimate
 * (src/shared/lib/tokenEstimate.ts) is fitted to these and tested against
 * them in tests/tokens.test.ts.
 *
 * To count them again, which costs nothing:
 *   EVAL_TASKS=tokens npm run eval
 */
export interface ScriptSample {
  name: string;
  text: string;
  /** What the provider counted. */
  tokens: number;
}

/** The first characters of three of the eval courses' notes. */
export const NOTE_SAMPLES = [
  { name: "English notes", file: "biology.md", chars: 6000, tokens: 2212 },
  { name: "English prose", file: "economics.md", chars: 6000, tokens: 1828 },
  {
    name: "Markdown notes with a table",
    file: "algorithms.md",
    chars: 6000,
    tokens: 1987,
  },
] as const;

const table = Array.from(
  { length: 120 },
  (_, i) =>
    `${2000 + i},${(i * 37.5).toFixed(2)},${(1.03 ** i).toFixed(4)},Q${(i % 4) + 1}`
).join("\n");

export const SCRIPT_SAMPLES: ScriptSample[] = [
  { name: "Numbers table", text: table, tokens: 2012 },
  {
    name: "LaTeX maths",
    text: "The derivative of $f(x)=x^2\\sin(3x)$ is $f'(x)=2x\\sin(3x)+3x^2\\cos(3x)$. For the integral $\\int_0^{\\pi} x\\sin x\\,dx$ use parts: $u=x$, $dv=\\sin x\\,dx$, so $\\int x\\sin x\\,dx=-x\\cos x+\\sin x+C$ and the value is $\\pi$. The Taylor series $e^x=\\sum_{n=0}^{\\infty}\\frac{x^n}{n!}$ converges for all $x$, and $\\lim_{x\\to 0}\\frac{\\sin x-x}{x^3}=-\\frac{1}{6}$. ".repeat(
      6
    ),
    tokens: 1398,
  },
  {
    name: "Chemistry and units",
    text: "The molar mass of H2SO4 is 98.08 g/mol. At 25 °C and 1 atm, 2 H2(g) + O2(g) -> 2 H2O(l) has ΔH = -571.6 kJ. For a 0.250 M solution, n = M x V = 0.250 mol/L x 0.0400 L = 0.0100 mol. pH = -log[H+] = -log(1.0 x 10^-3) = 3.00. Ka for acetic acid is 1.8 x 10^-5; Kw = 1.0 x 10^-14 at 25 °C. ".repeat(
      6
    ),
    tokens: 1170,
  },
  {
    name: "Maths with italic symbols",
    text: "Let 𝑓(𝑥) = 𝑥² + 3𝑥 − 5 and 𝑔(𝑥) = 2𝑥 + 1. Then (𝑓∘𝑔)(𝑥) = (2𝑥+1)² + 3(2𝑥+1) − 5 = 4𝑥² + 10𝑥 − 1. For all ε > 0 there exists δ > 0 such that |𝑥 − 𝑎| < δ ⇒ |𝑓(𝑥) − 𝐿| < ε. ∑ᵢ 𝑎ᵢ ≤ ∫ 𝑓 ≤ ∞. ".repeat(
      6
    ),
    tokens: 1350,
  },
  {
    name: "Spanish",
    text: "La fotosíntesis es el proceso por el cual las plantas, las algas y algunas bacterias convierten la energía de la luz en energía química. Ocurre en los cloroplastos, donde la clorofila absorbe la luz. En la fase luminosa se producen ATP y NADPH; en el ciclo de Calvin se fija el dióxido de carbono para formar glucosa. El pretérito imperfecto se usa para acciones habituales en el pasado, mientras que el pretérito indefinido describe acciones terminadas. Por ejemplo: cuando era niño, jugaba al fútbol todos los días, pero ayer jugué solo una hora. ".repeat(
      4
    ),
    tokens: 880,
  },
  {
    name: "French",
    text: "La Révolution française commence en 1789 avec la convocation des États généraux et la prise de la Bastille. L'Assemblée nationale abolit les privilèges féodaux et adopte la Déclaration des droits de l'homme et du citoyen. La monarchie constitutionnelle échoue, la République est proclamée en 1792, et la Terreur s'installe sous le Comité de salut public jusqu'à la chute de Robespierre en 1794. ".repeat(
      5
    ),
    tokens: 750,
  },
  {
    name: "German",
    text: "Die Zellatmung ist der Stoffwechselweg, durch den Zellen Glukose abbauen, um Energie in Form von ATP zu gewinnen. Sie besteht aus der Glykolyse im Zytoplasma, dem Citratzyklus in der Mitochondrienmatrix und der Atmungskette an der inneren Mitochondrienmembran. Die Geschwindigkeitsbegrenzung auf Autobahnen wird seit Jahrzehnten diskutiert. ".repeat(
      5
    ),
    tokens: 850,
  },
  {
    name: "Russian",
    text: "Фотосинтез — это процесс, при котором растения, водоросли и некоторые бактерии преобразуют энергию света в химическую энергию. Он происходит в хлоропластах, где хлорофилл поглощает свет. В световой фазе образуются АТФ и НАДФН, а в цикле Кальвина углекислый газ фиксируется с образованием глюкозы. Второй закон Ньютона утверждает, что ускорение тела прямо пропорционально действующей на него силе и обратно пропорционально его массе. ".repeat(
      4
    ),
    tokens: 708,
  },
  {
    name: "Arabic",
    text: "التمثيل الضوئي هو العملية التي تحول بها النباتات والطحالب وبعض أنواع البكتيريا طاقة الضوء إلى طاقة كيميائية. تحدث هذه العملية في البلاستيدات الخضراء حيث يمتص الكلوروفيل الضوء. في التفاعلات الضوئية ينتج ATP و NADPH، وفي دورة كالفن يثبت ثاني أكسيد الكربون لتكوين الجلوكوز. ينص قانون نيوتن الثاني على أن تسارع الجسم يتناسب طرديا مع القوة المؤثرة فيه وعكسيا مع كتلته. ".repeat(
      4
    ),
    tokens: 944,
  },
  {
    name: "Hindi",
    text: "प्रकाश संश्लेषण वह प्रक्रिया है जिसके द्वारा पौधे, शैवाल और कुछ जीवाणु प्रकाश ऊर्जा को रासायनिक ऊर्जा में बदलते हैं। यह क्लोरोप्लास्ट में होता है, जहाँ क्लोरोफिल प्रकाश को अवशोषित करता है। प्रकाश अभिक्रिया में एटीपी और एनएडीपीएच बनते हैं, और केल्विन चक्र में कार्बन डाइऑक्साइड से ग्लूकोज बनता है। न्यूटन का दूसरा नियम कहता है कि किसी वस्तु का त्वरण उस पर लगने वाले बल के समानुपाती और उसके द्रव्यमान के व्युत्क्रमानुपाती होता है। ".repeat(
      4
    ),
    tokens: 1212,
  },
  {
    name: "Telugu",
    text: "కిరణజన్య సంయోగక్రియ అనేది మొక్కలు, శైవలాలు మరియు కొన్ని బ్యాక్టీరియాలు కాంతి శక్తిని రసాయన శక్తిగా మార్చే ప్రక్రియ. ఇది హరితరేణువులలో జరుగుతుంది, అక్కడ పత్రహరితం కాంతిని గ్రహిస్తుంది. కాంతి చర్యలలో ఏటీపీ మరియు ఎన్ఏడీపీహెచ్ ఏర్పడతాయి, కాల్విన్ చక్రంలో కార్బన్ డయాక్సైడ్ నుండి గ్లూకోజ్ తయారవుతుంది. న్యూటన్ రెండవ నియమం ప్రకారం వస్తువు త్వరణం దానిపై పనిచేసే బలానికి అనులోమానుపాతంలో ఉంటుంది. ".repeat(
      4
    ),
    tokens: 1372,
  },
  {
    name: "Chinese",
    text: "光合作用是植物、藻类和某些细菌把光能转化为化学能的过程。它发生在叶绿体中，叶绿素在那里吸收光。光反应产生ATP和NADPH，卡尔文循环则固定二氧化碳生成葡萄糖。牛顿第二定律指出，物体的加速度与作用在它上面的合力成正比，与它的质量成反比。供给与需求决定了市场价格：当需求增加而供给不变时，价格上升；当供给增加而需求不变时，价格下降。细胞膜由磷脂双分子层构成，具有选择透过性。".repeat(
      6
    ),
    tokens: 1230,
  },
  {
    name: "Japanese",
    text: "光合成は、植物や藻類、一部の細菌が光エネルギーを化学エネルギーに変換する過程です。葉緑体の中で起こり、クロロフィルが光を吸収します。光化学反応ではATPとNADPHが作られ、カルビン回路では二酸化炭素が固定されてグルコースが作られます。ニュートンの第二法則によれば、物体の加速度は加えられた力に比例し、質量に反比例します。需要と供給が市場価格を決めます。".repeat(
      6
    ),
    tokens: 1008,
  },
  {
    name: "Korean",
    text: "광합성은 식물과 조류, 일부 세균이 빛 에너지를 화학 에너지로 바꾸는 과정입니다. 엽록체에서 일어나며 엽록소가 빛을 흡수합니다. 명반응에서는 ATP와 NADPH가 만들어지고, 캘빈 회로에서는 이산화탄소가 고정되어 포도당이 만들어집니다. 뉴턴의 제2법칙에 따르면 물체의 가속도는 가해진 힘에 비례하고 질량에 반비례합니다. 수요와 공급이 시장 가격을 결정합니다.".repeat(
      6
    ),
    tokens: 1284,
  },
];
