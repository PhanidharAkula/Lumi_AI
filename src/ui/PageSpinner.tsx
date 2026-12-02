import { useEffect, useState } from "react";
import { Button } from "./Button";
import { Spinner } from "./Spinner";

/** How long a load may run before the screen admits it is slow. */
const SLOW_AFTER_MS = 8000;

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
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="flex min-h-[40dvh] w-full animate-appear flex-col items-center justify-center gap-5 text-pencil">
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
