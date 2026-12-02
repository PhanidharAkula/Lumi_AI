/**
 * Questions a student would turn web search on for: the answer changed
 * recently, so a model answering from memory is likely to give last year's.
 * Each has an answer that can be checked in code.
 *
 * They are asked with search on, in the ordinary mode and with "Take more
 * care". This is the evidence for what a search costs, how many searches one
 * question sets off, and whether the dearer model reads the results better.
 *
 * The answers were right when this was written (November 2026). The tax
 * figures are for 2026 by name, so next year's announcements do not change
 * them; the Python one will need a new pattern when 3.16 is out.
 */
export interface SearchQuestion {
  id: string;
  field: string;
  ask: string;
  /** Where the answer comes from, for a person reading a wrong one. */
  expect: string;
  /** Patterns a right answer has to contain ("a|b" accepts either). */
  keys: string[];
}

export const SEARCHES: SearchQuestion[] = [
  {
    id: "python",
    field: "Computer science",
    ask: "What is the newest stable version of Python, and when was it released? Give the link you used.",
    expect: "The 3.15 series, first released in October 2026.",
    keys: ["3\\.15"],
  },
  {
    id: "deduction",
    field: "Accounting",
    ask: "What is the US standard deduction for a single filer for tax year 2026?",
    expect: "$16,100 (IRS Rev. Proc. 2025-32).",
    keys: ["16,?100"],
  },
  {
    id: "wagebase",
    field: "Accounting",
    ask: "What is the Social Security taxable wage base for 2026?",
    expect: "$184,500, up from $176,100 in 2025.",
    keys: ["184,?500"],
  },
  {
    id: "401k",
    field: "Finance",
    ask: "How much can an employee under 50 put into a 401(k) in 2026?",
    expect: "$24,500 (IRS Notice 2025-67).",
    keys: ["24,?500"],
  },
  {
    id: "nobel-physics",
    field: "Physics",
    ask: "Who won the 2025 Nobel Prize in Physics, and what for?",
    expect:
      "John Clarke, Michel Devoret and John Martinis, for macroscopic quantum tunnelling and energy quantisation in an electric circuit.",
    keys: ["Clarke", "Devoret", "Martinis"],
  },
  {
    id: "nobel-economics",
    field: "Economics",
    ask: "Who won the 2025 Nobel prize in economics, and what for?",
    expect:
      "Joel Mokyr, Philippe Aghion and Peter Howitt, for explaining innovation-driven economic growth.",
    keys: ["Mokyr", "Aghion", "Howitt"],
  },
  {
    id: "cpr",
    field: "Nursing",
    ask: "In the American Heart Association's current guidelines, what is the ratio of compressions to breaths for one rescuer giving CPR to an adult?",
    expect: "30 compressions to 2 breaths.",
    keys: ["30\\s*(:|to)\\s*2|30 (chest )?compressions[^.]{0,40}\\b(2|two)\\b"],
  },
];
