/** Said to the window when an account has just become Pro (see ProWelcome,
 *  which answers it). */
export const PRO_STARTED = "lumi:pro-started";
export function announcePro(): void {
  window.dispatchEvent(new Event(PRO_STARTED));
}
