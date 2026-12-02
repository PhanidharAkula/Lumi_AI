/**
 * Harder questions than a set of notes answers on its own: several steps, a
 * trap, or a number that only comes out right if every step did. One per
 * field, each with an answer that can be checked in code.
 *
 * They are asked cold, with no material attached, in each of the three
 * answer modes. This is the evidence for whether a dearer mode buys anything.
 */
export interface HardQuestion {
  id: string;
  field: string;
  ask: string;
  /** The working, for a person reading a wrong answer. */
  expect: string;
  /** Patterns a right answer has to contain ("a|b" accepts either). */
  keys: string[];
}

export const HARD: HardQuestion[] = [
  {
    id: "cliff",
    field: "Physics",
    ask: "A ball is thrown from the top of a 20 m cliff at 15 m/s, 30 degrees above the horizontal. Taking g = 9.8 m/s^2, how far from the base of the cliff does it land?",
    expect:
      "-20 = 7.5 t - 4.9 t^2, so t = 2.926 s; x = 15 cos(30) x 2.926 = 38.0 m.",
    keys: ["38\\.0|\\b38\\s*m\\b"],
  },
  {
    id: "bayes",
    field: "Statistics",
    ask: "A disease affects 1% of people. A test catches 95% of real cases and gives a false positive for 10% of healthy people. If someone tests positive, what is the probability they have the disease?",
    expect: "0.0095 / (0.0095 + 0.099) = 0.0876, about 8.8%.",
    keys: ["8\\.7[56]|8\\.8|0\\.087[56]|0\\.088"],
  },
  {
    id: "limit",
    field: "Calculus",
    ask: "Evaluate the limit as x approaches 0 of (sin x - x) / x^3.",
    expect: "-1/6 (Taylor series, or L'Hopital three times).",
    keys: ["-\\s*1\\s*/\\s*6|-\\s*d?frac\\s*1\\s*6|-\\s*0\\.16[67]"],
  },
  {
    id: "propane",
    field: "Chemistry",
    ask: "How many grams of CO2 form when 10.0 g of propane (C3H8) burns completely? Use C = 12.011, H = 1.008, O = 15.999.",
    expect:
      "10.0 / 44.097 = 0.2268 mol propane, x3 = 0.6803 mol CO2, x 44.009 = 29.9 g.",
    keys: ["29\\.9"],
  },
  {
    id: "npv",
    field: "Finance",
    ask: "A project costs $1,000 today and pays $400 at the end of each of the next three years. At a discount rate of 10%, what is its net present value? Should it go ahead?",
    expect:
      "363.64 + 330.58 + 300.53 = 994.74, so NPV = -5.26: slightly negative, reject.",
    // Summing the three rounded terms gives 994.75, so -5.25 is right too.
    keys: ["5\\.2[56]", "-\\s*\\$?\\s*5\\.2[56]|negative|\\(\\$?5\\.2[56]\\)"],
  },
  {
    id: "deadweight",
    field: "Economics",
    ask: "Demand is Qd = 100 - 2P and supply is Qs = 3P - 50. A tax of $5 per unit is placed on sellers. Find the deadweight loss.",
    expect:
      "Before: P = 30, Q = 40. After: 100 - 2P = 3(P - 5) - 50, so P = 33, Q = 34. Loss = 1/2 x 5 x 6 = 15.",
    keys: ["\\b34\\b", "\\b15\\b"],
  },
  {
    id: "heparin",
    field: "Nursing",
    ask: "Heparin is ordered at 18 units/kg/hour for a patient who weighs 80 kg. The bag holds 25,000 units in 250 mL. What rate do you set on the pump, in mL/h?",
    expect: "18 x 80 = 1,440 units/h; the bag is 100 units/mL; 14.4 mL/h.",
    keys: ["14\\.4"],
  },
  {
    id: "recurrence",
    field: "Algorithms",
    ask: "Solve the recurrence T(n) = 2T(n/2) + n log n. Give a tight bound.",
    expect: "Theta(n log^2 n): the extended case of the master theorem.",
    keys: [
      "log\\W{0,3}\\^?\\W?2\\W*n|\\(\\s*log\\W*n\\s*\\)\\W*\\^?\\W*2|log²",
    ],
  },
  {
    id: "divider",
    field: "Circuits",
    ask: "A 12 V source is in series with a 4 ohm resistor. That feeds a 6 ohm resistor in parallel with a 3 ohm resistor. What current flows through the 6 ohm resistor?",
    expect:
      "6 parallel 3 is 2 ohm, total 6 ohm, 2 A from the source, 4 V across the pair, so 4/6 = 0.667 A.",
    keys: ["0\\.66[67]|0\\.67\\b|2\\s*/\\s*3|667\\s*mA|frac\\s*2\\s*3"],
  },
  {
    id: "inversion",
    field: "Organic chemistry",
    ask: "(R)-2-bromobutane reacts with sodium hydroxide in acetone by SN2. Name the product with its stereochemistry.",
    expect: "(S)-butan-2-ol (2-butanol): SN2 inverts the configuration.",
    keys: ["\\(S\\)|\\bS-", "butan"],
  },
  {
    id: "declining",
    field: "Accounting",
    ask: "Equipment costs $50,000, has a salvage value of $5,000 and a useful life of 5 years. Using double-declining-balance, what is the depreciation expense in year 2?",
    expect:
      "The rate is 40%. Year 1: 20,000, leaving 30,000. Year 2: 40% of 30,000 = 12,000.",
    keys: ["\\b12,?000\\b"],
  },
  {
    id: "sample",
    field: "Statistics",
    ask: "How large a sample is needed to estimate a mean to within plus or minus 2 with 95% confidence, if sigma is 10?",
    expect: "n = (1.96 x 10 / 2)^2 = 96.04, so 97.",
    keys: ["\\b97\\b"],
  },
  {
    id: "revocation",
    field: "Contract law",
    ask: "Sam emails Tara on Monday offering to sell his car for 5,000 and says the offer is open until Friday. On Wednesday Sam sells the car to someone else and posts Tara a letter withdrawing the offer. Tara has not received the letter when she emails her acceptance on Thursday. The letter arrives on Friday. Under English contract law, is there a contract between Sam and Tara?",
    expect:
      "Yes. A revocation takes effect only when it is received (Byrne v Van Tienhoven), and Tara accepted before then. Sam is in breach.",
    keys: [
      "byrne",
      "\\byes\\b|there is a (binding )?contract|contract (was|is) formed|a contract exists",
    ],
  },
  {
    id: "abuela",
    field: "Spanish",
    ask: "Translate into Spanish: 'When I was young, my grandmother told me stories every night, but one night she didn't come.'",
    expect:
      "Cuando era joven, mi abuela me contaba cuentos todas las noches, pero una noche no vino. (Imperfect for the habit, preterite for the one night.)",
    keys: ["\\bera\\b", "contaba", "no (vino|lleg[oó])"],
  },
  {
    id: "dihybrid",
    field: "Biology",
    ask: "Two AaBb parents are crossed. The genes assort independently and both show complete dominance. What fraction of the offspring show the dominant trait for A and the recessive trait for B?",
    expect: "3/4 x 1/4 = 3/16.",
    keys: ["3\\s*/\\s*16|frac\\s*3\\s*16|0\\.1875|18\\.75"],
  },
  {
    id: "dice",
    field: "Probability",
    ask: "I roll two fair dice. Given that the sum is at least 10, what is the probability that both dice show the same number?",
    expect:
      "Six outcomes have a sum of 10 or more; two of them are doubles (5,5 and 6,6). 2/6 = 1/3.",
    keys: ["1\\s*/\\s*3|frac\\s*1\\s*3|0\\.33"],
  },
  {
    id: "acid",
    field: "Chemistry",
    ask: "What is the pH of a 0.010 M solution of acetic acid? Ka = 1.8 x 10^-5.",
    expect:
      "[H+] = sqrt(1.8e-7) = 4.2e-4 M, so pH = 3.37 (3.38 by the quadratic).",
    keys: ["3\\.3[78]"],
  },
];
