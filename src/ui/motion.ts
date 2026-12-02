/**
 * Motion vocabulary. Everything that moves in the app uses one of these, so
 * the whole product shares one feel.
 *
 * - A spring where something follows the hand or has weight: a press, the
 *   switch, the study card, a sheet rising on a phone.
 * - A set time for everything else that moves (`pop`, `glide`). A spring
 *   never quite arrives: it spends as long on its last pixel as on all the
 *   rest. Measured here, a row pushed down by an opening answer was within a
 *   pixel of its place after 360 ms and still creeping until 480; the line
 *   under a tab took 570. With a set time both are still by 230.
 * - Motion answers the person. Nothing loops or drifts on its own except a
 *   spinner, and nothing slides in just because a page loaded.
 * - Color and background changes are plain 100ms CSS transitions.
 */
import type { Transition } from "framer-motion";

export const spring = {
  /** Presses, toggles, small controls. Fast and dead-stop. */
  snap: { type: "spring", stiffness: 560, damping: 42, mass: 0.8 },
  /** A sheet rising from the bottom of a phone's screen. */
  move: { type: "spring", stiffness: 380, damping: 38, mass: 1 },
  /** The study card: a little weight, a small settle. */
  card: { type: "spring", stiffness: 250, damping: 27, mass: 1 },
} satisfies Record<string, Transition>;

/**
 * Something appearing where it will stay: a menu, a dialog, a message at the
 * bottom of the screen, the next question of a test. On a spring a menu of
 * six rows was still creeping its last pixel a tenth of a second after it
 * looked open. This ends when it looks finished.
 */
export const pop: Transition = { duration: 0.13, ease: [0.2, 0.8, 0.2, 1] };

/**
 * Something travelling, or changing size and taking its neighbours with it:
 * an answer opening in a list of cards, the line under a tab, the marker
 * beside the page you are on, a progress bar.
 */
export const glide: Transition = { duration: 0.2, ease: [0.2, 0.8, 0.2, 1] };

/** Quick cross-fade for content swaps. */
export const fade: Transition = { duration: 0.14, ease: "easeOut" };

/** Press feedback for anything tappable. */
export const press = { whileTap: { scale: 0.97 }, transition: spring.snap };
