import { Suspense, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { PRO_STARTED } from "./proStarted";
import { ThemeToggle } from "@ui/ThemeToggle";
import { motion } from "framer-motion";
import {
  Sparkle,
  Books,
  CaretUpDown,
  ChartLineUp,
  ChatCircle,
  Gear,
  Lifebuoy,
  ShieldCheck,
  SignOut,
  Sun,
  type Icon,
} from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@data/auth";
import { useStudy } from "@data/queries";
import { prefetchAdmin, prefetchMyTickets } from "@features/support/data";
import { warmNow } from "../recover";
import { load } from "../screens";
import { useAskToSignOut } from "../SignOut";
import { waitingCount } from "@data/memory";
import { leaveDemo } from "@data/demo/mode";
import { Wordmark } from "@ui/Wordmark";
import { Menu, MenuItem, MenuNote } from "@ui/Menu";
import { Button } from "@ui/Button";
import { PageSpinner } from "@ui/PageSpinner";
import { glide } from "@ui/motion";
import { ErrorBoundary } from "../ErrorBoundary";

interface Destination {
  to: string;
  label: string;
  icon: Icon;
}

const DESTINATIONS: Destination[] = [
  { to: "/today", label: "Today", icon: Sun },
  { to: "/library", label: "Library", icon: Books },
  { to: "/ask", label: "Ask", icon: ChatCircle },
  { to: "/progress", label: "Progress", icon: ChartLineUp },
];

/** Cards waiting right now. Shown beside "Today" so the reason to open it is
 *  visible from every screen. */
function useWaiting(): number {
  const { cards } = useStudy();
  return waitingCount(cards).total;
}

/**
 * "Pro", beside the app's name, for an account that is on it. It stands
 * here and not by the person's name: beside the name it had to share a
 * narrow button, and the name was cut short to make room.
 */
function ProMark() {
  const { isPro } = useAuth();
  // Just become Pro: the badge lands with a small bounce (see ProWelcome).
  const [landing, setLanding] = useState(false);
  useEffect(() => {
    const land = () => {
      setLanding(true);
      window.setTimeout(() => setLanding(false), 1200);
    };
    window.addEventListener(PRO_STARTED, land);
    return () => window.removeEventListener(PRO_STARTED, land);
  }, []);
  if (!isPro) return null;
  return (
    <span
      className={`ml-2 rounded-full bg-ink px-2 py-0.5 text-[0.6875rem] font-semibold leading-4 text-paper ${
        landing ? "pro-badge-lands" : ""
      }`}
    >
      Pro
    </span>
  );
}

/** Light or dark, in the demo, where Settings has no themes: the same
 *  button as on the home page. */
function DemoTheme() {
  const { demo } = useAuth();
  return demo ? <ThemeToggle /> : null;
}

function AccountMenu({ side }: { side: "top" | "bottom" }) {
  const { user, userId, firstName, isAdmin, isPro, demo } = useAuth();
  const askToSignOut = useAskToSignOut();
  const navigate = useNavigate();
  const client = useQueryClient();
  const name = demo ? "Demo" : firstName || "Account";

  // Reaching for this menu is the cue that one of its screens is next. Their
  // code and what they show start loading now, so that by the time an item
  // is chosen there is nothing left to wait for. (The code is also fetched
  // when the app goes idle; this covers the moments before that.)
  const warm = () => {
    warmNow(
      isAdmin
        ? [load.settings, load.support, load.admin]
        : [load.settings, load.support]
    );
    if (demo) return;
    prefetchMyTickets(client, userId);
    if (isAdmin) prefetchAdmin(client);
  };

  return (
    <Menu
      side={side}
      align={side === "top" ? "start" : "end"}
      trigger={(props) => (
        <button
          type="button"
          className="flex h-10 items-center gap-2 rounded-control px-2.5 text-body font-medium text-ink transition-colors duration-100 hover:bg-wash active:bg-wash lg:-ml-2.5"
          onPointerEnter={warm}
          onPointerDown={warm}
          onFocus={warm}
          {...props}
        >
          <span className="max-w-36 truncate">{name}</span>
          <CaretUpDown size={14} className="shrink-0 text-pencil" />
        </button>
      )}
    >
      {!demo && user?.email && <MenuNote>{user.email}</MenuNote>}
      <MenuItem icon={<Gear />} onSelect={() => navigate("/settings")}>
        Settings
      </MenuItem>
      <MenuItem icon={<Lifebuoy />} onSelect={() => navigate("/support")}>
        Help and feedback
      </MenuItem>
      {isAdmin && (
        <MenuItem icon={<ShieldCheck />} onSelect={() => navigate("/admin")}>
          Admin
        </MenuItem>
      )}
      {(isAdmin || isPro) && (
        <MenuItem icon={<Sparkle />} onSelect={() => navigate("/pro")}>
          Plans
        </MenuItem>
      )}
      <MenuItem icon={<SignOut />} onSelect={askToSignOut}>
        {demo ? "Leave the demo" : "Sign out"}
      </MenuItem>
    </Menu>
  );
}

/** Desktop: navigation lives in the left margin, as plain words. */
function MarginNav({ fill }: { fill: boolean }) {
  const waiting = useWaiting();
  return (
    <aside
      className={`sticky top-0 hidden w-56 shrink-0 flex-col py-10 pl-8 pr-4 lg:flex ${
        fill ? "h-full" : "h-dvh"
      }`}
    >
      <NavLink
        to="/today"
        aria-label="Lumi AI, go to Today"
        className="flex h-11 items-center"
      >
        <Wordmark />
        <ProMark />
      </NavLink>

      <nav className="mt-12 flex flex-col" aria-label="Main">
        {DESTINATIONS.map((d) => (
          <NavLink
            key={d.to}
            to={d.to}
            className={({ isActive }) =>
              `relative flex h-10 items-center gap-2 text-lead transition-colors duration-100 ${
                isActive
                  ? "font-bold text-ink"
                  : "font-medium text-pencil hover:text-ink"
              }`
            }
          >
            {({ isActive }) => (
              <>
                {isActive && (
                  <motion.span
                    layoutId="margin-nav-tick"
                    className="absolute -left-4 h-5 w-0.75 rounded-full bg-ink"
                    transition={glide}
                  />
                )}
                {d.label}
                {d.to === "/today" && waiting > 0 && (
                  <span className="tnum text-body font-bold text-ink">
                    {waiting}
                  </span>
                )}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="mt-auto flex items-center gap-1">
        <AccountMenu side="top" />
        <DemoTheme />
      </div>
    </aside>
  );
}

/** Phones and tablets: a top bar with the name, and tabs within thumb reach. */
function MobileBars({ fill }: { fill: boolean }) {
  const waiting = useWaiting();
  return (
    <>
      {/* On a screen with almost no height (a phone on its side) the top bar
          stops following the page, and on the chat, which has no page to
          scroll, it steps aside altogether. The tabs below stay. */}
      <header
        className={`sticky top-0 z-(--z-nav) flex h-14 items-center justify-between bg-paper px-5 short:static lg:hidden ${
          fill ? "short:hidden" : ""
        }`}
      >
        <NavLink
          to="/today"
          aria-label="Lumi AI, go to Today"
          className="flex h-11 items-center"
        >
          <Wordmark />
          <ProMark />
        </NavLink>
        <div className="flex items-center gap-1">
          <DemoTheme />
          <AccountMenu side="bottom" />
        </div>
      </header>

      <nav
        aria-label="Main"
        className="safe-x fixed inset-x-0 bottom-0 z-(--z-nav) flex border-t border-rule bg-paper pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {DESTINATIONS.map((d) => (
          <NavLink
            key={d.to}
            to={d.to}
            className={({ isActive }) =>
              `relative flex h-16 flex-1 flex-col items-center justify-center gap-1 text-caption transition-colors duration-100 short:h-12 ${
                isActive ? "font-bold text-ink" : "font-medium text-pencil"
              }`
            }
          >
            {({ isActive }) => (
              <>
                <span className="relative">
                  <d.icon size={24} weight={isActive ? "fill" : "regular"} />
                  {d.to === "/today" && waiting > 0 && (
                    <span className="tnum absolute -right-3.5 -top-1.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-marker px-1 text-[0.6875rem] font-bold leading-none text-on-marker">
                      {waiting > 99 ? "99+" : waiting}
                    </span>
                  )}
                </span>
                {/* Icon only when height is scarce; the word stays as the
                    link's name. */}
                <span className="short:sr-only">{d.label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </>
  );
}

/**
 * An honest note while someone is exploring the sample workspace. It sits in
 * the page, at the top of its column, the way an announcement does. It used
 * to be a bar across the top of the window, above everything: that pushed
 * the whole frame down by its own height, and the foot of the navigation
 * (the account's name) off the bottom of the screen.
 */
function DemoNote() {
  return (
    <div className="px-5 pt-4 lg:px-12 lg:pt-10">
      <div className="page-column on-wash flex items-center justify-between gap-4 rounded-card bg-wash py-2.5 pl-5 pr-2.5 text-body text-ink">
        <p>
          You're in the demo.
          <span className="max-sm:hidden">
            {" "}
            Nothing here is saved, and Lumi answers from a script.
          </span>
        </p>
        <Button
          variant="primary"
          size="sm"
          className="shrink-0"
          onClick={() => leaveDemo("/login")}
        >
          <span className="sm:hidden">Sign in</span>
          <span className="max-sm:hidden">Sign in to use your own notes</span>
        </Button>
      </div>
    </div>
  );
}

/**
 * The frame around every signed-in screen: navigation in the left margin on
 * desktop, a tab bar on phones, and the page on the right.
 */
export function AppShell() {
  const { demo } = useAuth();
  const { pathname } = useLocation();
  // The chat fills the window and scrolls inside itself; every other page is
  // an ordinary document that scrolls with the window.
  const fill = pathname === "/ask";

  return (
    <div className={fill ? "flex h-dvh flex-col overflow-hidden" : undefined}>
      {/* For keyboard users: the first Tab offers a way past the navigation.
          It sits off screen until it has focus. */}
      <button
        type="button"
        onClick={() => document.getElementById("content")?.focus()}
        // Not only moved off the top but unseen as well, until the keyboard
        // reaches it. Pulling a page down to refresh it shows what is above
        // the top, and the button was there to be seen.
        className="fixed left-4 top-4 z-(--z-toast) -translate-y-24 rounded-control bg-ink px-4 py-2.5 text-body font-semibold text-paper opacity-0 transition-transform duration-100 focus-visible:translate-y-0 focus-visible:opacity-100"
      >
        Skip to content
      </button>
      <div
        className={`safe-x mx-auto flex w-full max-w-290 ${fill ? "min-h-0 flex-1" : ""}`}
      >
        <MarginNav fill={fill} />
        <div
          className={`min-w-0 flex-1 ${fill ? "flex min-h-0 flex-col" : ""}`}
        >
          <MobileBars fill={fill} />
          {demo && <DemoNote />}
          {/* Both wrappers sit outside the keyed <main>, so they persist from
              page to page: the frame shows before a page's code has arrived,
              a page that fails leaves the navigation usable, and moving to a
              page that is still loading keeps the current one on screen. */}
          <ErrorBoundary
            resetKey={pathname}
            inPage
            fallbackClassName="px-5 pt-4 lg:px-12 lg:pt-10"
          >
            <Suspense
              fallback={
                <div className="px-5 pt-4 lg:px-12 lg:pt-10">
                  <PageSpinner />
                </div>
              }
            >
              <motion.main
                // A quick fade when the destination changes. No slides: the
                // page is the same sheet of paper, only its content changes.
                key={pathname.split("/")[1]}
                id="content"
                tabIndex={-1}
                className={
                  fill
                    ? "min-h-0 flex-1 pb-[calc(4rem+env(safe-area-inset-bottom))] outline-none max-lg:short:pb-[calc(3rem+env(safe-area-inset-bottom))] lg:px-12 lg:pb-0 lg:pt-6"
                    : "px-5 pb-28 pt-4 outline-none lg:px-12 lg:pb-20 lg:pt-10"
                }
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.16, ease: "easeOut" }}
              >
                <Outlet />
              </motion.main>
            </Suspense>
          </ErrorBoundary>
        </div>
      </div>
    </div>
  );
}
