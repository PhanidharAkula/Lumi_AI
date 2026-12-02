/**
 * Where each screen's code lives. Every screen is its own file, fetched when
 * it is first needed, so the first page loads only what it shows.
 *
 * The loaders are named here, apart from the routes, so that they can also be
 * run ahead of time: all of the everyday ones once the first screen has
 * settled, and the account menu's the moment that menu is opened. Run before
 * the click, a screen opens with no wait for its code; run only by the click,
 * it waits a round trip with nothing changing on screen (about 200 ms on a
 * phone connection, measured).
 *
 * Each goes through `screen`, which reloads the page once when a screen's
 * code can no longer be fetched (see recover.ts).
 */
import { screen } from "./recover";

export const load = {
  landing: screen(() => import("@features/marketing/Landing")),
  login: screen(() => import("@features/auth/Login")),
  authRedirect: screen(() => import("@features/auth/AuthRedirect")),
  openInBrowser: screen(() => import("@features/marketing/OpenInBrowser")),
  privacy: screen(() => import("@features/marketing/PrivacyPage")),
  terms: screen(() => import("@features/marketing/TermsPage")),
  maintenance: screen(() => import("@features/marketing/MaintenanceScreen")),
  notFound: screen(() => import("@features/marketing/NotFound")),
  today: screen(() => import("@features/today/Today")),
  library: screen(() => import("@features/library/Library")),
  classPage: screen(() => import("@features/library/ClassPage")),
  ask: screen(() => import("@features/ask/Ask")),
  progress: screen(() => import("@features/progress/Progress")),
  review: screen(() => import("@features/review/Review")),
  test: screen(() => import("@features/test/Test")),
  settings: screen(() => import("@features/settings/Settings")),
  support: screen(() => import("@features/support/Support")),
  admin: screen(() => import("@features/support/Admin")),
  plans: screen(() => import("@features/plans/Plans")),
};

export const SIGNED_OUT_NEXT = [load.login, load.today];

/** In the order someone is likely to want them. */
export const SIGNED_IN_NEXT = [
  load.today,
  load.review,
  load.library,
  load.classPage,
  load.progress,
  load.test,
  load.ask,
  load.settings,
  load.support,
];

/** Only an admin ever opens this one. */
export const ADMIN_NEXT = [load.admin];
