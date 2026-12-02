import { useEffect, useState } from "react";
import { Button } from "./Button";
import { Spinner } from "./Spinner";

/** How long a load may run before the screen admits it is slow. */
const SLOW_AFTER_MS = 8000;
/** How long the fade-in waits (the delay in `--animate-appear`). */
const APPEAR_AFTER_MS = 320;

/**
 * One wait is often two spinners in a row: the app's own (is it open to this
 * person?) and then the page's (its data). Each waited 320 ms before fading
 * in, so on a slow connection the screen showed a spinner, went blank for
 * about 380 ms, and showed one again (measured on every page opened cold).
 * A spinner that takes over from one that was on screen a moment ago is
 * there at once, and its eight seconds count from the first.
 */
let handOver: { until: number; since: number } | null = null;
const HAND_OVER_MS = 400;

/**
 * Centered loading state for a page or panel that has nothing to show yet.
 * It fades in after a short wait: most loads finish first, and a spinner that
 * flashes for a tenth of a second reads as a glitch.
 *
 * A load that is still going after eight seconds says so and offers a
 * reload. Every load ends by itself now, in content or in a screen that says
 * what went wrong, but that can take half a minute on a dead connection, and
 * a spinner with nothing to press for that long is what being stuck looks
 * like.
 */
export function PageSpinner({ label = "Loading" }: { label?: string }) {
  const [start] = useState(() => {
    const now = performance.now();
    return handOver && now < handOver.until
      ? { at: handOver.since, atOnce: true }
      : { at: now, atOnce: false };
  });
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(
      () => setSlow(true),
      Math.max(0, SLOW_AFTER_MS - (performance.now() - start.at))
    );
    return () => {
      clearTimeout(timer);
      // Only a spinner that could be seen hands over: one gone before it
      // faded in leaves nothing on screen to carry on from.
      const now = performance.now();
      if (start.atOnce || now - start.at > APPEAR_AFTER_MS) {
        handOver = { until: now + HAND_OVER_MS, since: start.at };
      }
    };
  }, [start]);

  return (
    <div
      className={`flex min-h-[40dvh] w-full flex-col items-center justify-center gap-5 text-pencil ${
        start.atOnce ? "" : "animate-appear"
      }`}
    >
      <Spinner size={22} label={label} />
      {slow && (
        <div className="flex animate-appear flex-col items-center gap-3 text-center">
          <p className="text-body text-pencil">
            This is taking longer than usual.
          </p>
          <Button
            variant="soft"
            size="sm"
            onClick={() => window.location.reload()}
          >
            Reload
          </Button>
        </div>
      )}
    </div>
  );
}
