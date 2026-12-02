/**
 * What a call to the model takes from a person's daily allowance. The
 * allowance is counted in units of cost, one unit being the price of one
 * input token of the larger model, so these are the numbers that decide
 * what one person can cost in a day.
 */
import { describe, expect, it } from "vitest";
import {
  MODEL,
  MODES,
  UNIT_USD,
  ceilingUsd,
  ceilingUnits,
  costUnits,
  costUsd,
  promptTokens,
  streamedUnits,
} from "../api/_models";

const { small, medium } = MODEL;
/** Not used by default, but priced, and what an unlisted model is charged as. */
const large = "claude-opus-5-5";

describe("costUnits", () => {
  it("is nothing for no usage", () => {
    expect(costUnits(medium, null)).toBe(0);
    expect(costUnits(medium, undefined)).toBe(0);
    expect(costUnits(medium, {})).toBe(0);
  });

  it("counts the larger model's input token as one unit and its output token as five", () => {
    expect(costUnits(medium, { input_tokens: 1200 })).toBe(1200);
    expect(costUnits(medium, { output_tokens: 300 })).toBe(1500);
    expect(costUnits(medium, { input_tokens: 1200, output_tokens: 300 })).toBe(
      2700
    );
  });

  it("charges text read from the cache a twentieth, and text written to it a quarter more", () => {
    expect(costUnits(medium, { cache_read_input_tokens: 1000 })).toBe(50);
    expect(costUnits(medium, { cache_creation_input_tokens: 1000 })).toBe(1250);
    // Kept for an hour instead of five minutes: twice the plain price.
    expect(
      costUnits(medium, {
        cache_creation_input_tokens: 1000,
        cache_creation: { ephemeral_1h_input_tokens: 1000 },
      })
    ).toBe(2000);
  });

  it("makes a long cached conversation cost what it costs, not what it weighs", () => {
    // Turn ten of a chat about a long reading: 30,000 tokens re-read from the
    // cache, a short new question, a medium answer.
    const usage = {
      input_tokens: 150,
      cache_creation_input_tokens: 600,
      cache_read_input_tokens: 30_000,
      output_tokens: 400,
    };
    expect(costUnits(medium, usage)).toBe(150 + 750 + 1500 + 2000);
    // Counted by raw tokens, the same turn would have been 31,150.
    expect(costUnits(medium, usage)).toBeLessThan(31_150 / 7);
  });

  it("charges the small model a twentieth of the larger one", () => {
    const usage = { input_tokens: 10_000, output_tokens: 1_000 };
    expect(costUnits(medium, usage)).toBe(15_000);
    expect(costUnits(small, usage)).toBe(750);
    expect(costUnits(large, usage)).toBe(30_000);
  });

  it("rounds a small charge up, never down to nothing", () => {
    expect(costUnits(small, { input_tokens: 1 })).toBe(1);
    expect(costUnits(small, { cache_read_input_tokens: 3 })).toBe(1);
  });

  it("does not let rounding noise add a unit", () => {
    expect(costUnits(medium, { input_tokens: 2000, output_tokens: 300 })).toBe(
      3500
    );
  });

  it("charges the small model five times as much once a prompt passes 100,000 tokens", () => {
    const under = { input_tokens: 100_000 };
    const over = { input_tokens: 100_001 };
    expect(costUnits(small, under)).toBe(5_000);
    expect(costUnits(small, over)).toBe(25_001);
  });

  it("charges for each web search on top of the tokens", () => {
    expect(
      costUnits(small, {
        input_tokens: 2000,
        server_tool_use: { web_search_requests: 3 },
      })
    ).toBe(100 + 15_000);
  });

  it("charges a model missing from the price list as the dearest one", () => {
    const usage = { input_tokens: 1000, output_tokens: 100 };
    expect(costUnits("some-future-model", usage)).toBe(costUnits(large, usage));
  });
});

describe("what is held while a call is in flight", () => {
  // The estimate of a prompt's size was seen to fall as much as 31% short
  // of the model's own count (German prose, on the evals).
  const real = (estimate: number) => Math.ceil(estimate / 0.69);
  /** The dearest a call can turn out: all of it written to the cache, and
   *  the reply run to its ceiling. */
  const worst = (model: string, estimate: number, maxTokens: number) =>
    costUnits(model, {
      cache_creation_input_tokens: real(estimate),
      output_tokens: maxTokens,
    });

  it("is never less than the call can cost, however far short its size was counted", () => {
    for (const model of [small, medium]) {
      for (let estimate = 1_000; estimate <= 97_000; estimate += 1_000) {
        expect(
          ceilingUnits(model, { promptTokens: estimate, maxTokens: 6_000 })
        ).toBeGreaterThanOrEqual(worst(model, estimate, 6_000));
      }
    }
  });

  it("is at the dearer rate when the prompt could be past where the price steps up", () => {
    // Estimated at 96,400 and held at the ordinary rate (7,525), it was
    // 101,000 by the model's count and charged 32,188: twenty-six such
    // calls started together were let in on one day's allowance.
    const held = ceilingUnits(small, {
      promptTokens: 96_400,
      maxTokens: 6_000,
    });
    expect(held).toBeGreaterThan(
      costUnits(small, {
        cache_creation_input_tokens: 101_000,
        output_tokens: 500,
      })
    );
    expect(Math.floor(200_000 / held)).toBeLessThanOrEqual(3);
  });

  it("covers a searched answer, whose count is the sum of every read the search made", () => {
    // The two recorded on the evals, for prompts of about 7,300 tokens:
    // one search on the small model, two on the larger.
    const quick = {
      input_tokens: 8,
      cache_creation_input_tokens: 15_124,
      cache_read_input_tokens: 14_756,
      output_tokens: 526,
      server_tool_use: { web_search_requests: 1 },
    };
    const careful = {
      input_tokens: 10,
      cache_creation_input_tokens: 10_581,
      cache_read_input_tokens: 23_607,
      output_tokens: 869,
      server_tool_use: { web_search_requests: 2 },
    };
    const held = (model: string, promptTokens: number) =>
      ceilingUnits(model, { promptTokens, maxTokens: 6_000, searches: 2 });
    expect(held(small, 7_303)).toBeGreaterThanOrEqual(costUnits(small, quick));
    expect(held(medium, 7_296)).toBeGreaterThanOrEqual(
      costUnits(medium, careful)
    );
  });

  it("holds a searched call at the dearer rate when its reads could add up past the step", () => {
    // A class chat with 24,000 tokens of material, searched: about 31,350
    // tokens sent, and 102,837 by the sum of its reads. Tested against one
    // read, it was held at 15,940 and charged 19,672 with one search and
    // 27,964 with two.
    const shape = (prompt: number, searches: number) => ({
      // The prompt written once with what each search found, and read again
      // for every further step (two for one search on the evals, a little
      // over three for two).
      cache_creation_input_tokens: prompt + searches * 8_610,
      cache_read_input_tokens: (searches + 2) * prompt,
      output_tokens: 6_000,
      server_tool_use: { web_search_requests: searches },
    });
    for (const model of [small, medium]) {
      for (let estimate = 1_000; estimate <= 97_000; estimate += 2_000) {
        const held = ceilingUnits(model, {
          promptTokens: estimate,
          maxTokens: 6_000,
          searches: 2,
        });
        for (const searches of [1, 2]) {
          expect(held).toBeGreaterThanOrEqual(
            costUnits(model, shape(real(estimate), searches))
          );
        }
      }
    }
    expect(
      ceilingUnits(small, {
        promptTokens: 31_351,
        maxTokens: 6_000,
        searches: 2,
      })
    ).toBeGreaterThan(27_964);
  });

  it("is still small for an ordinary question", () => {
    // 3,000 tokens of prompt on the small model: under 2,000 units, a
    // hundredth of a day. A hold this size keeps nobody waiting.
    expect(
      ceilingUnits(small, { promptTokens: 3_000, maxTokens: 6_000 })
    ).toBeLessThan(2_000);
  });

  it("includes each search that may be run, and what it can add to the prompt", () => {
    const plain = ceilingUnits(small, {
      promptTokens: 3_000,
      maxTokens: 6_000,
    });
    const searched = ceilingUnits(small, {
      promptTokens: 3_000,
      maxTokens: 6_000,
      searches: 2,
    });
    // Two searches at a cent each is 10,000 units, before a word is read.
    expect(searched).toBeGreaterThan(plain + 10_000);
  });
});

describe("costUsd", () => {
  it("matches the published prices", () => {
    // 50,000 tokens each way: a twentieth of the per-million rates.
    const usage = { input_tokens: 50_000, output_tokens: 50_000 };
    expect(costUsd(small, usage)).toBeCloseTo(0.03, 9);
    expect(costUsd(medium, usage)).toBeCloseTo(0.6, 9);
    expect(costUsd(large, usage)).toBeCloseTo(1.2, 9);
  });
});

describe("streamedUnits", () => {
  it("is nothing for no text", () => {
    expect(streamedUnits(medium, 0)).toBe(0);
    expect(streamedUnits(medium, -5)).toBe(0);
  });

  it("stays under what the text will turn out to cost", () => {
    // 4,000 characters of prose is about 1,250 tokens. Charging for 1,000
    // while it streams leaves the exact figure to the settle-up at the end.
    expect(streamedUnits(medium, 4000)).toBe(5000);
    expect(streamedUnits(small, 4000)).toBe(250);
  });
});

describe("the allowance", () => {
  it("is a ceiling on dollars: 500,000 units is one dollar", () => {
    expect(UNIT_USD * 500_000).toBeCloseTo(1, 9);
    expect(ceilingUsd(200_000)).toBeCloseTo(0.4, 9);
    expect(ceilingUsd(1_000_000)).toBeCloseTo(2, 9);
  });

  it("counts everything sent as the prompt, cached or not", () => {
    expect(
      promptTokens({
        input_tokens: 10,
        cache_creation_input_tokens: 200,
        cache_read_input_tokens: 3000,
      })
    ).toBe(3210);
    expect(promptTokens(null)).toBe(0);
  });
});

describe("an ordinary answer and a careful one", () => {
  it("run on the small model and the larger one", () => {
    expect(MODES.quick.model).toBe(small);
    expect(MODES.careful.model).toBe(medium);
  });

  it("show a weight that is about what a careful answer really costs", () => {
    // The same answer (2,000 tokens in, 400 out, thinking included) both
    // ways. The weight shown to people is rounded from measured answers,
    // which also differ in length; it must stay within a factor of two of the
    // bare price ratio or the menu is telling people the wrong thing.
    const usage = { input_tokens: 2000, output_tokens: 400 };
    const ratio =
      costUnits(MODES.careful.model, usage) /
      costUnits(MODES.quick.model, usage);
    expect(MODES.careful.weight / ratio).toBeGreaterThan(0.5);
    expect(MODES.careful.weight / ratio).toBeLessThan(2);
    expect(MODES.quick.weight).toBe(1);
  });
});
