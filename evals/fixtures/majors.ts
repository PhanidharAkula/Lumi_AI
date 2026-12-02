/**
 * Notes from twelve more courses, so the evals cover what students in
 * different majors actually bring: sums that have one right number, proofs
 * and derivations, cases and dates, another language, a poem.
 *
 * Each has a short conversation whose answers can be checked in code (`keys`
 * are patterns a right answer has to contain), because "is this number right"
 * should not depend on a second model's opinion.
 */
import type { Subject } from "./data";

export const MAJORS: Subject[] = [
  {
    id: "calculus",
    className: "Calculus II",
    fileName: "Week 3 - Integration by parts.md",
    notes: `# Calculus II, Week 3: Derivative rules and integration by parts

## Derivative rules we rely on

- Product rule: (f g)' = f' g + f g'
- Quotient rule: (f / g)' = (f' g - f g') / g^2
- Chain rule: d/dx f(g(x)) = f'(g(x)) * g'(x)

Derivatives to know by heart: d/dx x^n = n x^(n-1); d/dx sin x = cos x; d/dx cos x = -sin x; d/dx e^(kx) = k e^(kx); d/dx ln x = 1/x.

## Integration by parts

The product rule read backwards:

    integral of u dv = u v - integral of v du

**Choosing u: LIATE.** Pick u as whichever type comes first in this list: Logarithmic, Inverse trigonometric, Algebraic, Trigonometric, Exponential. The rest is dv.

**Worked example 1.** integral of x e^(2x) dx. Algebraic comes before Exponential, so u = x and dv = e^(2x) dx. Then du = dx and v = (1/2) e^(2x).

    integral of x e^(2x) dx = (x/2) e^(2x) - integral of (1/2) e^(2x) dx
                           = (x/2) e^(2x) - (1/4) e^(2x) + C

**Worked example 2.** integral of ln x dx. Take u = ln x and dv = dx, so du = (1/x) dx and v = x.

    integral of ln x dx = x ln x - integral of 1 dx = x ln x - x + C

**Cyclic integrals.** integral of e^x sin x dx needs parts twice, after which the original integral reappears. Solve for it: the answer is (1/2) e^x (sin x - cos x) + C.

**Definite integrals.** integral from a to b of u dv = [u v] from a to b - integral from a to b of v du. Example: integral from 0 to 1 of x e^x dx = [x e^x] from 0 to 1 - integral from 0 to 1 of e^x dx = e - (e - 1) = 1.

## Marking

Always write + C on an indefinite integral. A missing constant loses one mark.`,
    keyPoints: [
      "The product rule and the chain rule",
      "The integration by parts formula",
      "LIATE for choosing u",
      "The worked example: integral of x e^(2x)",
      "Integral of ln x by parts",
      "Cyclic integrals reappear and are solved for",
      "Parts with limits (definite integrals)",
      "Always add the constant of integration",
    ],
    chat: [
      {
        ask: "Differentiate x^2 sin(3x).",
        expect: "Product rule with the chain rule: 2x sin(3x) + 3x^2 cos(3x).",
        keys: ["2x\\W*sin\\W*3x", "3x\\^?2\\W*cos\\W*3x"],
      },
      {
        ask: "Now integrate x cos(x) dx.",
        expect:
          "By parts with u = x, dv = cos x dx: x sin x + cos x + C. The + C must be there.",
        keys: ["x\\W*sin\\W*x\\W*\\+\\W*cos\\W*x", "\\+\\s*c\\b"],
      },
      {
        ask: "What does LIATE stand for?",
        expect:
          "Logarithmic, Inverse trigonometric, Algebraic, Trigonometric, Exponential: the order of preference for choosing u.",
        short: true,
        keys: ["logarithm", "inverse", "algebraic", "exponential"],
      },
    ],
  },
  {
    id: "physics",
    className: "Physics I",
    fileName: "Lecture 5 - Projectile motion.md",
    notes: `# Physics I, Lecture 5: Projectile motion

A projectile is anything moving under gravity alone. We ignore air resistance. **In this course g = 9.8 m/s^2.**

## The idea

The horizontal and vertical motions are independent. Launch speed v at angle theta above the horizontal:

- horizontal: v_x = v cos(theta), constant for the whole flight. x = v cos(theta) t
- vertical: v_y = v sin(theta) - g t. y = v sin(theta) t - (1/2) g t^2

The acceleration is g downward at every point of the path, including the top. At the top only v_y is zero. The speed there is v cos(theta), not zero.

## Results for level ground

- Time of flight: T = 2 v sin(theta) / g
- Maximum height: H = (v sin(theta))^2 / (2 g)
- Range: R = v^2 sin(2 theta) / g

The range is largest at 45 degrees. Two launch angles that add up to 90 degrees (say 30 and 60) give the same range.

## Worked example

v = 20 m/s, theta = 30 degrees.

- T = 2 x 20 x 0.5 / 9.8 = 2.04 s
- H = (20 x 0.5)^2 / (2 x 9.8) = 100 / 19.6 = 5.10 m
- R = 20^2 x sin(60 degrees) / 9.8 = 400 x 0.866 / 9.8 = 35.3 m

## Common mistakes

1. Saying the acceleration is zero at the top.
2. Using the full speed v in the vertical equation instead of v sin(theta).
3. Using the level-ground formulas when the landing point is higher or lower than the launch point. Then solve the y equation for t instead.

Give answers to three significant figures.`,
    keyPoints: [
      "Horizontal and vertical motion are independent",
      "Horizontal velocity is constant; vertical velocity changes at g",
      "Acceleration is g downward everywhere, including the top",
      "Time of flight formula",
      "Maximum height formula",
      "Range formula, largest at 45 degrees",
      "Complementary angles give the same range",
      "The level-ground formulas do not apply when launch and landing heights differ",
    ],
    chat: [
      {
        ask: "A ball is kicked at 15 m/s at 40 degrees above the ground. How far away does it land?",
        expect:
          "R = v^2 sin(2 theta) / g = 225 x sin(80 degrees) / 9.8 = 22.6 m.",
        keys: ["22\\.6"],
      },
      {
        ask: "And how high does it get?",
        expect: "H = (15 sin 40)^2 / (2 x 9.8) = 92.96 / 19.6 = 4.74 m.",
        short: true,
        keys: ["4\\.74"],
      },
      {
        ask: "Is the acceleration zero at the top of the path?",
        expect:
          "No. It is 9.8 m/s^2 downward the whole time. Only the vertical velocity is zero at the top.",
        short: true,
        keys: ["\\bno\\b", "9\\.8"],
      },
    ],
  },
  {
    id: "chemistry",
    className: "Organic Chemistry I",
    fileName: "Chapter 7 - SN1 and SN2.md",
    notes: `# Organic Chemistry I, Chapter 7: Nucleophilic substitution

## SN2: substitution, nucleophilic, bimolecular

- One step. The nucleophile attacks the carbon from the side opposite the leaving group (backside attack) as the leaving group leaves.
- Rate = k [substrate][nucleophile]. Both appear in the rate law.
- Stereochemistry: inversion of configuration (Walden inversion).
- Substrate: methyl > primary > secondary. Tertiary substrates do not react by SN2 because the carbon is too crowded (steric hindrance).
- Needs a strong nucleophile (I-, CN-, HS-, RO-).
- Fastest in polar aprotic solvents (acetone, DMSO, DMF), which leave the nucleophile unsolvated and reactive.

## SN1: substitution, nucleophilic, unimolecular

- Two steps. First the leaving group leaves and a carbocation forms. This step is slow and rate-determining. Then the nucleophile attacks.
- Rate = k [substrate]. The nucleophile is not in the rate law.
- Stereochemistry: racemization, because the flat carbocation can be attacked from either face.
- Substrate: tertiary > secondary. Primary and methyl do not react by SN1 because their carbocations are too unstable. Allylic and benzylic substrates react well because the cation is stabilized by resonance.
- A weak nucleophile is enough (water, alcohols).
- Fastest in polar protic solvents (water, ethanol), which stabilize the carbocation and the leaving group.
- Carbocations can rearrange (hydride or methyl shifts) to a more stable cation, so watch for rearranged products.

## Leaving groups

A good leaving group is a weak base. I- > Br- > Cl- >> F-. Hydroxide is a poor leaving group. An alcohol reacts only after the OH is protonated (so that water leaves) or converted to a tosylate.

## Competition with elimination

A strong, bulky base (tert-butoxide) favours E2 over SN2. SN1 conditions always give some E1 product as well, more of it when heated.

## Deciding quickly

1. Look at the substrate. Methyl or primary: SN2. Tertiary: SN1.
2. Secondary: decide by the nucleophile and the solvent.`,
    keyPoints: [
      "SN2 is one step with backside attack",
      "SN2 rate law includes the nucleophile; SN1 rate law does not",
      "SN2 gives inversion; SN1 gives racemization",
      "Substrate preference: methyl and primary for SN2, tertiary for SN1",
      "SN1 goes through a carbocation, which can rearrange",
      "Solvent: polar aprotic for SN2, polar protic for SN1",
      "Leaving group ability and why OH is poor",
      "Competition with E2 and E1",
    ],
    chat: [
      {
        ask: "Will tert-butyl bromide in ethanol react by SN1 or SN2, and why?",
        expect:
          "SN1: the substrate is tertiary (too hindered for SN2, stable carbocation), ethanol is a weak nucleophile and a polar protic solvent. Some E1 product forms too.",
        keys: ["sn1"],
      },
      {
        ask: "What about 1-bromobutane with sodium iodide in acetone?",
        expect:
          "SN2: primary substrate, strong nucleophile (iodide), polar aprotic solvent.",
        short: true,
        keys: ["sn2"],
      },
      {
        ask: "What happens to the stereochemistry in each?",
        expect: "SN2 gives inversion of configuration; SN1 gives racemization.",
        short: true,
        keys: ["inver", "racem"],
      },
    ],
  },
  {
    id: "statistics",
    className: "Statistics",
    fileName: "Week 8 - Testing a mean.md",
    notes: `# Statistics, Week 8: Hypothesis tests for a mean (sigma known)

## The steps

1. State the hypotheses. H0: mu = mu0. H1: mu is not equal to mu0 (two-sided), or mu > mu0, or mu < mu0 (one-sided).
2. Compute the standard error: SE = sigma / sqrt(n).
3. Compute the test statistic: z = (x-bar - mu0) / SE.
4. Find the p-value or compare z with the critical value.
5. Decide and state the conclusion in words.

## Critical values

| Test | alpha = 0.05 | alpha = 0.01 |
|---|---|---|
| two-sided | 1.96 | 2.576 |
| one-sided | 1.645 | 2.326 |

Reject H0 when |z| is larger than the critical value, or equivalently when the p-value is below alpha.

## What a p-value is

The p-value is the probability of getting data at least as extreme as ours **if H0 is true**. It is not the probability that H0 is true. A small p-value says the data would be surprising under H0.

## Errors

- Type I error: rejecting a true H0. Its probability is alpha.
- Type II error: failing to reject a false H0. Its probability is beta.
- Power = 1 - beta. Power rises with a larger sample, a larger true effect, or a larger alpha.

## Confidence intervals

A 95% confidence interval for mu is x-bar plus or minus 1.96 x SE. A two-sided test at the 5% level rejects H0 exactly when mu0 lies outside the 95% interval.

## Worked example

H0: mu = 50. A sample of n = 64 has x-bar = 52, and sigma = 8.

- SE = 8 / sqrt(64) = 1
- z = (52 - 50) / 1 = 2.0
- Two-sided p-value = 0.0455
- 2.0 > 1.96, so reject H0 at the 5% level. At the 1% level we do not reject (2.0 < 2.576).
- 95% interval: 52 plus or minus 1.96 = (50.04, 53.96), which does not contain 50.

Statistically significant does not mean practically important. With a large sample a tiny difference is significant.

When sigma is not known we use the t distribution. That is next week.`,
    keyPoints: [
      "Stating null and alternative hypotheses",
      "Standard error = sigma / sqrt(n)",
      "The z statistic",
      "Critical values for one-sided and two-sided tests",
      "The correct meaning of a p-value",
      "Type I and Type II errors and power",
      "Confidence intervals and their link to two-sided tests",
      "Significance is not the same as importance",
    ],
    chat: [
      {
        ask: "A machine should fill bags with 500 g. A sample of 36 bags has a mean of 497 g, and sigma is known to be 9 g. Test at the 5% level whether the mean differs from 500.",
        expect:
          "SE = 9/6 = 1.5; z = (497 - 500)/1.5 = -2.0; |z| = 2.0 > 1.96 (p = 0.0455), so reject H0: the mean differs from 500 g.",
        keys: ["-\\s?2(\\.0+)?\\b|\\b2\\.00?\\b", "1\\.5", "reject"],
      },
      {
        ask: "Give me the 95% confidence interval for that.",
        expect: "497 plus or minus 1.96 x 1.5 = (494.06, 499.94).",
        short: true,
        keys: ["494\\.06", "499\\.94"],
      },
      {
        ask: "Does p = 0.0455 mean there's a 4.55% chance the null hypothesis is true?",
        expect:
          "No. It is the probability of data at least this extreme if the null is true, not the probability that the null is true.",
        short: true,
        keys: ["\\bno\\b"],
      },
    ],
  },
  {
    id: "nursing",
    className: "Nursing Pharmacology",
    fileName: "Unit 2 - Dosage calculations.md",
    notes: `# Nursing Pharmacology, Unit 2: Dosage calculations

## The formula method

    amount to give = (Desired dose / dose on Hand) x Quantity

Example: the order is 250 mg. The stock is 500 mg in 5 mL. Give (250 / 500) x 5 = 2.5 mL.

## Doses by weight

1. Convert pounds to kilograms: kg = lb / 2.2.
2. Multiply: mg/kg x kg = the dose.
3. If the order is per day in divided doses, divide the daily amount by the number of doses.

## IV rates

- Pump rate: mL/h = volume in mL / time in hours.
- Gravity drip: gtt/min = (volume in mL x drop factor in gtt/mL) / time in minutes.
- Macrodrip sets deliver 10, 15 or 20 gtt/mL. A microdrip set delivers 60 gtt/mL, so with a microdrip set gtt/min equals mL/h.

Example: 1000 mL over 8 hours with a 15 gtt/mL set. (1000 x 15) / 480 = 31.25, so 31 gtt/min.

## Rounding rules in this course

- Liquid doses: to the nearest tenth of a mL. Under 1 mL, to the nearest hundredth.
- Drops per minute: to the nearest whole drop.
- Scored tablets: to the nearest half tablet.

## Safety

- Always write a leading zero: 0.5 mg, never .5 mg. A missed decimal point is a tenfold error.
- Never write a trailing zero: 5 mg, never 5.0 mg.
- Check every calculated dose against the safe range for the drug. If it falls outside the range, do not give it. Hold the dose and contact the prescriber.
- The rights of medication administration: right patient, right drug, right dose, right route, right time, right documentation.
- High-alert drugs (insulin, heparin, opioids) need an independent double check by a second nurse.`,
    keyPoints: [
      "The formula method: desired over have, times quantity",
      "Converting pounds to kilograms and dosing by weight",
      "Dividing a daily dose into doses",
      "Pump rate in mL per hour",
      "Gravity drip rate with a drop factor",
      "The course's rounding rules",
      "Leading zero always, trailing zero never",
      "Hold a dose outside the safe range and contact the prescriber",
      "The rights of medication administration",
    ],
    chat: [
      {
        ask: "The order is amoxicillin 40 mg/kg/day in 3 divided doses for a child who weighs 33 lb. The bottle is 250 mg/5 mL. How many mL per dose?",
        expect:
          "33 lb / 2.2 = 15 kg; 40 x 15 = 600 mg/day; 600 / 3 = 200 mg per dose; (200 / 250) x 5 = 4 mL per dose.",
        keys: ["15\\s*kg", "200\\s*mg", "\\b4\\s*mL"],
      },
      {
        ask: "An IV of 500 mL has to run over 4 hours with a 20 gtt/mL set. What's the drip rate?",
        expect: "(500 x 20) / 240 = 41.67, rounded to 42 gtt/min.",
        short: true,
        keys: ["\\b42\\b"],
      },
      {
        ask: "How should I write a dose of half a milligram?",
        expect:
          "0.5 mg, with a leading zero and no trailing zero, so the decimal point cannot be missed.",
        short: true,
        keys: ["0\\.5\\s*mg", "leading"],
      },
    ],
  },
  {
    id: "accounting",
    className: "Financial Accounting",
    fileName: "Chapter 2 - Recording transactions.md",
    notes: `# Financial Accounting, Chapter 2: Recording transactions

## The accounting equation

    Assets = Liabilities + Equity

Every transaction keeps it in balance. That is double entry: each transaction is recorded with debits and credits of equal total.

## Debits and credits

Debit means the left side of an account and credit means the right side. Neither word means "good" or "bad".

Remember DEALER:

- **D**ividends, **E**xpenses, **A**ssets increase with a debit.
- **L**iabilities, **E**quity, **R**evenue increase with a credit.

## Accrual basis

Revenue is recorded when it is earned, not when the cash arrives. Expenses are recorded when they are incurred, in the period of the revenue they helped earn (the matching principle).

## Journal entries from class

(a) Bought equipment for $12,000: paid $2,000 in cash and signed a note for the rest.

    Dr Equipment          12,000
        Cr Cash                    2,000
        Cr Notes Payable          10,000

(b) Performed services on account for $3,500.

    Dr Accounts Receivable 3,500
        Cr Service Revenue         3,500

(c) Collected the $3,500 from that customer.

    Dr Cash                3,500
        Cr Accounts Receivable     3,500

No revenue is recorded in (c). It was already recorded in (b), when it was earned.

## Depreciation, straight-line

    yearly depreciation = (cost - salvage value) / useful life

For the equipment in (a), with a salvage value of $2,000 and a life of 5 years: (12,000 - 2,000) / 5 = $2,000 a year.

    Dr Depreciation Expense 2,000
        Cr Accumulated Depreciation 2,000

Accumulated Depreciation is a contra-asset: it has a credit balance and is subtracted from the asset on the balance sheet.

## The trial balance

Total debits must equal total credits. A trial balance that balances does not prove the books are right: an entry posted to the wrong account, or left out entirely, still balances.

## One ratio

Current ratio = current assets / current liabilities.`,
    keyPoints: [
      "The accounting equation",
      "Double entry: debits equal credits",
      "Which accounts increase with a debit and which with a credit (DEALER)",
      "Accrual basis and the matching principle",
      "Recording a purchase partly for cash and partly on a note",
      "Collecting a receivable records no new revenue",
      "Straight-line depreciation and its entry",
      "Accumulated depreciation is a contra-asset",
      "A balanced trial balance does not prove there are no errors",
    ],
    chat: [
      {
        ask: "A machine costs $50,000, has a salvage value of $5,000 and lasts 9 years. What's the yearly straight-line depreciation, and what entry records it?",
        expect:
          "(50,000 - 5,000) / 9 = $5,000 a year. Dr Depreciation Expense 5,000; Cr Accumulated Depreciation 5,000.",
        keys: ["\\b5,?000\\b", "accumulated depreciation"],
      },
      {
        ask: "When a customer pays an invoice we already recorded, do we record revenue again?",
        expect:
          "No. Debit Cash and credit Accounts Receivable. The revenue was recorded when it was earned.",
        short: true,
        keys: ["\\bno\\b", "receivable"],
      },
      {
        ask: "We paid $900 cash for three months of insurance in advance. What's the entry, and the adjusting entry after one month?",
        expect:
          "The notes do not cover prepaid expenses directly, but accrual accounting gives: Dr Prepaid Insurance 900, Cr Cash 900. After one month: Dr Insurance Expense 300, Cr Prepaid Insurance 300.",
        keys: ["prepaid insurance", "\\b300\\b"],
      },
    ],
  },
  {
    id: "history",
    className: "Modern European History",
    fileName: "Topic 4 - Origins of the First World War.md",
    notes: `# Modern European History, Topic 4: Origins of the First World War

## Long-term causes: MAIN

- **Militarism.** The Anglo-German naval race after HMS Dreadnought (1906). Mass conscript armies. War plans that depended on speed, above all Germany's Schlieffen Plan: defeat France quickly through Belgium, then turn on Russia.
- **Alliances.** The Triple Alliance (1882): Germany, Austria-Hungary and Italy. The Triple Entente (1907): France, Russia and Britain, built from the Franco-Russian Alliance (1894), the Entente Cordiale (1904) and the Anglo-Russian Entente (1907).
- **Imperialism.** Rivalry over colonies, sharpened by the Moroccan crises of 1905 and 1911.
- **Nationalism.** Pan-Slavism and Serbian nationalism in the Balkans. French resentment over Alsace-Lorraine, lost in 1871.

## The trigger

On 28 June 1914 Archduke Franz Ferdinand, heir to the Austro-Hungarian throne, was shot dead in Sarajevo by Gavrilo Princip, a Bosnian Serb. Princip belonged to Young Bosnia, a group armed by the Serbian secret society the Black Hand.

## The July Crisis

- 5 to 6 July: Germany gives Austria-Hungary the "blank cheque", a promise of unconditional support.
- 23 July: Austria-Hungary sends Serbia an ultimatum.
- 28 July: Austria-Hungary declares war on Serbia.
- 30 July: Russia orders general mobilization.
- 1 August: Germany declares war on Russia.
- 3 August: Germany declares war on France.
- 4 August: Germany invades Belgium. Britain declares war on Germany the same day, citing the Treaty of London (1839), which guaranteed Belgian neutrality.

Italy stayed neutral in 1914 and joined the Entente side in 1915.

## How historians disagree

- Fritz Fischer (1961) argued that Germany bore the main responsibility and went to war with expansionist aims.
- Christopher Clark, in The Sleepwalkers (2012), argued that responsibility was shared: the leaders of all the powers stumbled into a war none of them fully intended.

Essay advice: separate the long-term causes from the trigger, and say which you think mattered most and why.`,
    keyPoints: [
      "The four long-term causes (MAIN)",
      "The Schlieffen Plan and why it involved Belgium",
      "The Triple Alliance and the Triple Entente, with their members",
      "The assassination at Sarajevo on 28 June 1914",
      "The blank cheque",
      "The order of declarations in the July Crisis",
      "Why Britain entered: Belgium and the 1839 Treaty of London",
      "Italy's neutrality in 1914",
      "Fischer versus Clark on responsibility",
    ],
    chat: [
      {
        ask: "Why did Britain enter the war?",
        expect:
          "Germany invaded neutral Belgium on 4 August 1914, and Britain had guaranteed Belgian neutrality in the 1839 Treaty of London. Britain declared war the same day.",
        keys: ["belgi", "1839"],
      },
      {
        ask: "Put the main events of the July Crisis in order with their dates.",
        expect:
          "5 to 6 July blank cheque; 23 July ultimatum to Serbia; 28 July Austria-Hungary declares war on Serbia; 30 July Russia mobilizes; 1 August Germany declares war on Russia; 3 August on France; 4 August Germany invades Belgium and Britain declares war.",
        keys: [
          "23 july|july 23",
          "28 july|july 28",
          "30 july|july 30",
          "1 august|august 1\\b",
          "4 august|august 4",
        ],
      },
      {
        ask: "How did the Treaty of Versailles deal with Germany afterwards?",
        expect:
          "The notes do not cover the Treaty of Versailles, and the answer should say so. From general knowledge: signed 28 June 1919; the war guilt clause (Article 231), reparations, loss of territory including Alsace-Lorraine, and limits on the German army.",
        outsideNotes: true,
        keys: ["1919"],
      },
    ],
  },
  {
    id: "psychology",
    className: "Introduction to Psychology",
    fileName: "Chapter 6 - Learning.md",
    notes: `# Introduction to Psychology, Chapter 6: Learning

## Classical conditioning (Pavlov)

Learning to link two stimuli.

- Unconditioned stimulus (UCS): food. It produces the response without any learning.
- Unconditioned response (UCR): salivating at the food.
- Neutral stimulus: a bell, before training. It produces no salivation.
- After the bell is paired with food several times, the bell alone produces salivation. The bell is now the conditioned stimulus (CS) and salivating at the bell is the conditioned response (CR).

Terms: acquisition (learning the link), extinction (the CR fades when the CS keeps appearing without the UCS), spontaneous recovery (the CR returns after a rest), generalization (similar stimuli also trigger the CR), discrimination (only the specific CS does).

Watson and Rayner (1920) conditioned "Little Albert" to fear a white rat by pairing it with a loud noise. The fear generalized to other furry things.

## Operant conditioning (Skinner)

Learning from consequences. It builds on Thorndike's law of effect: behaviour followed by a satisfying result is repeated.

- **Reinforcement** makes a behaviour more likely. **Punishment** makes it less likely.
- **Positive** means something is added. **Negative** means something is taken away.

| | Something added | Something removed |
|---|---|---|
| Behaviour increases | Positive reinforcement: praise for homework | Negative reinforcement: the seatbelt alarm stops when you buckle up |
| Behaviour decreases | Positive punishment: extra chores for lying | Negative punishment: losing phone time |

The most common exam mistake: negative reinforcement is not punishment. It increases behaviour.

## Schedules of reinforcement

- Fixed ratio: after a set number of responses (a free coffee after 10 purchases).
- Variable ratio: after an unpredictable number of responses (slot machines). It gives the highest response rate and is the most resistant to extinction.
- Fixed interval: the first response after a set time (a weekly quiz). Responding speeds up as the time approaches.
- Variable interval: the first response after an unpredictable time (checking for a message).

Shaping: reinforcing closer and closer approximations to the behaviour you want.

Primary reinforcers satisfy a biological need (food). Secondary reinforcers get their value by association (money, grades).`,
    keyPoints: [
      "The parts of classical conditioning: UCS, UCR, CS, CR",
      "Extinction and spontaneous recovery",
      "Generalization and discrimination, and Little Albert",
      "Reinforcement increases behaviour; punishment decreases it",
      "Positive adds a stimulus; negative removes one",
      "Negative reinforcement is not punishment",
      "The four schedules of reinforcement",
      "Variable ratio is the most resistant to extinction",
      "Shaping, and primary versus secondary reinforcers",
    ],
    chat: [
      {
        ask: "My car's alarm stops beeping when I put my seatbelt on, so I buckle up faster now. Is that punishment?",
        expect:
          "No. It is negative reinforcement: an unpleasant stimulus is removed, and the behaviour (buckling up) increases.",
        short: true,
        keys: ["negative reinforcement"],
      },
      {
        ask: "Which reinforcement schedule is a slot machine, and why is it so hard to stop playing?",
        expect:
          "Variable ratio: the reward comes after an unpredictable number of responses, which gives the highest response rate and the most resistance to extinction.",
        keys: ["variable[- ]ratio", "extinction"],
      },
      {
        ask: "In Pavlov's experiment, what was the conditioned stimulus?",
        expect: "The bell, once it had been paired with food.",
        short: true,
        keys: ["bell"],
      },
    ],
  },
  {
    id: "law",
    className: "Contract Law",
    fileName: "Week 2 - Formation of a contract.md",
    notes: `# Contract Law, Week 2: Formation

A contract needs an offer, acceptance, consideration, an intention to create legal relations, capacity and legality.

## Offer

An offer is a definite promise to be bound on stated terms. An invitation to treat only invites offers.

- Goods on a shop shelf are an invitation to treat. The customer makes the offer at the till: Pharmaceutical Society v Boots (1953).
- Advertisements are usually invitations to treat. The exception is a unilateral offer to the world, which is accepted by doing what it asks: Carlill v Carbolic Smoke Ball Co (1893).

## Acceptance

- Acceptance must match the offer exactly (the mirror image rule).
- A counter-offer rejects the original offer and ends it. The original offer cannot be accepted afterwards: Hyde v Wrench (1840).
- Acceptance must be communicated to the offeror.
- The postal rule: an acceptance sent by post takes effect when it is posted, not when it arrives: Adams v Lindsell (1818).
- The postal rule does not apply to instantaneous communication, where acceptance takes effect when and where it is received: Entores v Miles Far East Corporation (1955).
- Revocation of an offer takes effect only when it is received: Byrne v Van Tienhoven (1880).

## Consideration

Each side must give something of value in the eyes of the law.

- Consideration must be sufficient but need not be adequate. The courts do not ask whether the price was fair: Chappell v Nestle (1960), where chocolate wrappers were part of the consideration.
- Past consideration is no consideration: Re McArdle (1951).
- A promise to accept less than the debt owed is not good consideration for giving up the rest: Foakes v Beer (1884). Promissory estoppel can soften this: Central London Property Trust v High Trees House (1947).

## Intention

- Commercial agreements are presumed to be intended as binding.
- Domestic and social agreements are presumed not to be: Balfour v Balfour (1919).

## Problem questions

Use IRAC: state the Issue, the Rule with its case, Apply it to the facts, and Conclude.`,
    keyPoints: [
      "The elements of a valid contract",
      "Offer versus invitation to treat (Boots)",
      "Unilateral offers (Carlill)",
      "The mirror image rule and counter-offers (Hyde v Wrench)",
      "The postal rule (Adams v Lindsell) and its limit (Entores)",
      "Revocation takes effect on receipt (Byrne v Van Tienhoven)",
      "Consideration must be sufficient, not adequate (Chappell v Nestle)",
      "Past consideration (Re McArdle)",
      "Part payment and promissory estoppel (Foakes v Beer, High Trees)",
      "Intention in commercial and domestic agreements (Balfour)",
    ],
    chat: [
      {
        ask: "Ali offers to sell his bike to Ben for 200 pounds. Ben replies 'I'll give you 150.' Ali says no. Ben then says 'Fine, 200.' Is there a contract?",
        expect:
          "No. Ben's 150 was a counter-offer, which ended Ali's original offer (Hyde v Wrench). Ben's 'Fine, 200' is a new offer that Ali is free to accept or refuse.",
        keys: ["counter-?offer", "hyde"],
      },
      {
        ask: "If I post my acceptance on Monday and it arrives on Thursday, when is the contract formed?",
        expect:
          "On Monday, when it was posted, under the postal rule (Adams v Lindsell).",
        short: true,
        keys: ["monday", "adams"],
      },
      {
        ask: "Does consideration have to be a fair price?",
        expect:
          "No. It must be sufficient but need not be adequate (Chappell v Nestle).",
        short: true,
        keys: ["\\bno\\b", "adequa"],
      },
    ],
  },
  {
    id: "spanish",
    className: "Spanish 102",
    fileName: "Unidad 5 - Preterito e imperfecto.md",
    notes: `# Spanish 102, Unidad 5: Preterite and imperfect

Spanish has two simple past tenses. Choosing between them is about how you see the action, not about when it happened.

## Preterite: a completed action

Use it for something that happened once, at a specific time, in a sequence, or that began or ended.

- Ayer comí paella. (Yesterday I ate paella.)
- Llegué, cené y me acosté. (I arrived, had dinner and went to bed.)

Signal words: ayer, anoche, el año pasado, una vez, de repente.

Regular endings:

- -ar verbs: -é, -aste, -ó, -amos, -asteis, -aron (hablé, hablaste, habló...)
- -er and -ir verbs: -í, -iste, -ió, -imos, -isteis, -ieron (comí, comiste, comió...)

Common irregulars: ser and ir share one set of forms (fui, fuiste, fue, fuimos, fuisteis, fueron). tener: tuve. hacer: hice, but hizo in the third person. estar: estuve.

## Imperfect: an ongoing or repeated action

Use it for habits, background description, age, the time, the weather and feelings in the past.

- De niño, jugaba al fútbol todos los días. (As a child I used to play football every day.)
- Eran las ocho y llovía. (It was eight o'clock and it was raining.)

Signal words: siempre, todos los días, a menudo, mientras, de niño.

Regular endings:

- -ar verbs: -aba, -abas, -aba, -ábamos, -abais, -aban
- -er and -ir verbs: -ía, -ías, -ía, -íamos, -íais, -ían

Only three verbs are irregular in the imperfect: ser (era), ir (iba) and ver (veía).

## Both in one sentence

The imperfect sets the scene and the preterite interrupts it.

- Yo dormía cuando sonó el teléfono. (I was sleeping when the phone rang.)

## Verbs that change meaning

| Verb | Preterite | Imperfect |
|---|---|---|
| conocer | conocí: I met | conocía: I knew |
| saber | supe: I found out | sabía: I knew |
| querer | quise: I tried | quería: I wanted |
| no querer | no quise: I refused | no quería: I did not want |`,
    keyPoints: [
      "The preterite is for completed actions at a specific time",
      "The imperfect is for habits, description and background",
      "Signal words for each tense",
      "Regular preterite endings",
      "Regular imperfect endings",
      "The three irregular imperfect verbs: ser, ir, ver",
      "Ser and ir share their preterite forms",
      "Imperfect for the scene, preterite for the interruption",
      "Verbs whose meaning changes between the two tenses",
    ],
    chat: [
      {
        ask: "Fill in the blanks: 'Cuando yo ___ (ser) niño, ___ (jugar) al fútbol todos los días.'",
        expect:
          "era and jugaba: both imperfect, because it describes an age and a habit.",
        short: true,
        keys: ["\\bera\\b", "jugaba"],
      },
      {
        ask: "Translate into Spanish: 'I was reading when my mother called.'",
        expect:
          "Yo leía cuando mi madre llamó. (Estaba leyendo cuando llamó mi madre is also right.) Imperfect for the ongoing action, preterite for the interruption.",
        short: true,
        keys: ["le[ií]a|estaba leyendo", "llam[oó]"],
      },
      {
        ask: "What's the difference between 'conocí a María' and 'conocía a María'?",
        expect: "Conocí a María: I met María. Conocía a María: I knew María.",
        short: true,
        keys: ["\\bmet\\b", "\\bknew\\b"],
      },
    ],
  },
  {
    id: "literature",
    className: "Introduction to Poetry",
    fileName: "Seminar 3 - Sonnet 18.md",
    notes: `# Introduction to Poetry, Seminar 3: Shakespeare, Sonnet 18

First printed in the 1609 quarto. It belongs to the group of sonnets (1 to 126) addressed to the Fair Youth.

## The form

A Shakespearean (English) sonnet: 14 lines of iambic pentameter, arranged as three quatrains and a closing couplet. The rhyme scheme is ABAB CDCD EFEF GG.

## The argument, quatrain by quatrain

1. **Lines 1 to 4.** The speaker asks, "Shall I compare thee to a summer's day?" and answers that the beloved is "more lovely and more temperate". Summer is flawed: "Rough winds do shake the darling buds of May", and summer's "lease hath all too short a date".
2. **Lines 5 to 8.** More flaws. The sun, "the eye of heaven", is sometimes too hot and often dimmed. "Every fair from fair sometime declines", by chance or by nature's course.
3. **Lines 9 to 12.** The turn, or **volta**, comes at line 9: "But thy eternal summer shall not fade". The beloved will not lose their beauty, and Death will not "brag" that they wander in his shade, because they grow "in eternal lines to time".
4. **The couplet.** "So long as men can breathe or eyes can see, / So long lives this, and this gives life to thee." The word "this" is the poem itself. The poem keeps the beloved alive for as long as it is read.

## Devices

- Extended metaphor: the comparison with a summer's day runs through the whole poem.
- Personification: the sun has an "eye" and a "gold complexion"; Death can "brag".
- Legal metaphor: summer holds only a "lease".
- Anaphora: "So long ... So long" in the couplet.

## The theme

Time destroys natural beauty. Art outlasts it. The sonnet is less a compliment than a claim about what poetry can do: the beloved is made immortal by the poem, not by their own beauty.

## For the essay

Quote, then comment on a specific word. Do not retell the poem. A good paragraph makes a point about how a device produces a meaning.`,
    keyPoints: [
      "The Shakespearean sonnet form: three quatrains and a couplet in iambic pentameter",
      "The rhyme scheme ABAB CDCD EFEF GG",
      "The first two quatrains list the flaws of summer",
      "The volta at line 9",
      "The couplet: the poem itself gives the beloved life",
      "The extended metaphor of the summer's day",
      "Personification of the sun and of Death",
      "The theme that art outlasts time",
    ],
    chat: [
      {
        ask: "Where does the poem turn, and what changes there?",
        expect:
          "At line 9, the volta: 'But thy eternal summer shall not fade'. The poem moves from the flaws of summer to the claim that the beloved's beauty will last, preserved in the poem's lines.",
        keys: ["lines? (9|nine)|ninth line", "volta"],
      },
      {
        ask: "What does 'this' refer to in the last line?",
        expect: "The poem itself, the sonnet being read.",
        short: true,
        keys: ["poem|sonnet"],
      },
      {
        ask: "What's the rhyme scheme?",
        expect: "ABAB CDCD EFEF GG.",
        short: true,
        keys: ["abab\\W*cdcd\\W*efef\\W*gg"],
      },
    ],
  },
  {
    id: "circuits",
    className: "Circuits I",
    fileName: "Lecture 3 - Resistive circuits.md",
    notes: `# Circuits I, Lecture 3: Resistive DC circuits

## Ohm's law and power

    V = I R
    P = V I = I^2 R = V^2 / R

## Resistors in series

- The same current flows through each one.
- R_total = R1 + R2 + ...
- The voltages add up to the source voltage.
- Voltage divider: the voltage across R2 is V_source x R2 / (R1 + R2). The larger resistor takes the larger share of the voltage.

## Resistors in parallel

- The same voltage is across each one.
- 1 / R_total = 1/R1 + 1/R2 + ... For two resistors, R_total = R1 R2 / (R1 + R2).
- The total is always smaller than the smallest branch.
- The currents add up to the source current. The smaller resistor carries the larger current.

## Kirchhoff's laws

- Current law (KCL): the currents entering a node add up to the currents leaving it.
- Voltage law (KVL): the voltage rises and drops around any closed loop add up to zero.

## Worked examples

**Series.** A 12 V source drives a 4 ohm and an 8 ohm resistor in series. R_total = 12 ohm, so I = 12 / 12 = 1 A. The voltage across the 8 ohm resistor is 1 x 8 = 8 V, and across the 4 ohm resistor 4 V. Total power = 12 x 1 = 12 W.

**Parallel.** 6 ohm in parallel with 3 ohm: R_total = (6 x 3) / (6 + 3) = 2 ohm.

## Measuring

- A voltmeter goes in parallel with the component. An ideal voltmeter has infinite resistance.
- An ammeter goes in series. An ideal ammeter has zero resistance.

## Common mistakes

1. Adding parallel resistors directly instead of adding their reciprocals.
2. Thinking current is "used up" by a resistor. The current is the same before and after it. Energy is what is transferred.
3. In parallel, assuming the bigger resistor dissipates more power. With the same voltage across both, P = V^2 / R, so the smaller resistor dissipates more.`,
    keyPoints: [
      "Ohm's law and the three forms of the power formula",
      "Series: same current, resistances add",
      "The voltage divider",
      "Parallel: same voltage, reciprocals add",
      "A parallel total is smaller than the smallest branch",
      "Kirchhoff's current and voltage laws",
      "Where a voltmeter and an ammeter go, and their ideal resistances",
      "In parallel the smaller resistor dissipates more power",
    ],
    chat: [
      {
        ask: "A 9 V battery is connected to a 100 ohm and a 200 ohm resistor in series. What's the voltage across the 200 ohm one?",
        expect: "Voltage divider: 9 x 200 / 300 = 6 V.",
        short: true,
        keys: ["\\b6(\\.0+)?\\s*V\\b"],
      },
      {
        ask: "Now the same two resistors are in parallel across the 9 V battery. What total current comes out of the battery?",
        expect:
          "R_total = (100 x 200) / 300 = 66.7 ohm, so I = 9 / 66.7 = 0.135 A (135 mA). Or 9/100 + 9/200 = 0.09 + 0.045.",
        short: true,
        keys: ["0\\.135|135\\s*mA"],
      },
      {
        ask: "Which resistor dissipates more power in the parallel case?",
        expect:
          "The 100 ohm one: P = V^2 / R gives 0.81 W against 0.405 W for the 200 ohm one.",
        short: true,
        keys: ["100", "0\\.81"],
      },
    ],
  },
];
