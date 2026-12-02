import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  type ReactNode,
} from "react";
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useSearchParams,
} from "react-router-dom";
import { useAuth } from "@data/auth";
import { insideApp, isDemo, setDemo } from "@data/demo/mode";
import { isInAppBrowser } from "@shared/lib/inAppBrowser";
import { PageSpinner } from "@ui/PageSpinner";
import { AppShell } from "./shell/AppShell";
import { ErrorBoundary } from "./ErrorBoundary";
import { useOriginTracker } from "./origin";
import { warmNow, warmWhenIdle } from "./recover";
import { ADMIN_NEXT, SIGNED_IN_NEXT, SIGNED_OUT_NEXT, load } from "./screens";
import { SignOutGuard } from "./SignOut";

// Every screen is its own chunk, so the first page loads only what it shows.
const Landing = lazy(load.landing);
const Login = lazy(load.login);
const AuthRedirect = lazy(load.authRedirect);
const OpenInBrowser = lazy(load.openInBrowser);
const PrivacyPage = lazy(load.privacy);
const TermsPage = lazy(load.terms);
const Maintenance = lazy(load.maintenance);
const NotFound = lazy(load.notFound);

const Today = lazy(load.today);
const Library = lazy(load.library);
const ClassPage = lazy(load.classPage);
const Ask = lazy(load.ask);
const Progress = lazy(load.progress);
const Settings = lazy(load.settings);
const Support = lazy(load.support);
const Admin = lazy(load.admin);
const Plans = lazy(load.plans);

const Review = lazy(load.review);
const Test = lazy(load.test);

/** New route, top of the page. Query-only changes (tabs, filters) keep their
 *  scroll position. */
function ScrollToTop(): null {
  const { pathname } = useLocation();
  useEffect(() => {
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  }, []);
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [pathname]);
  return null;
}

/** Notes where each screen is opened from, so Close can return there. */
function OriginTracker(): null {
  useOriginTracker();
  return null;
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { session, leftTo } = useAuth();
  const location = useLocation();
  if (!session) {
    // Signed out on purpose: straight to where that leads, with no note of
    // this page to come back to (see returnTo.ts).
    if (leftTo) return <Navigate to={leftTo} replace />;
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location.pathname + location.search }}
      />
    );
  }
  return <>{children}</>;
}

function SignedOutOnly({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  if (session) return <Navigate to="/today" replace />;
  return <>{children}</>;
}

/** Old bookmarks and links from before the redesign still land somewhere
 *  sensible. */
function LegacyDashboard() {
  const params = new URLSearchParams(useLocation().search);
  const classId = params.get("classId");
  const conversationId = params.get("conversationId");
  // The voice screen is gone; its old links open the chat instead.
  if (params.get("talk") === "true") return <Navigate to="/ask" replace />;
  if (params.get("chat") === "true") {
    const query = new URLSearchParams();
    if (classId) query.set("class", classId);
    if (conversationId) query.set("c", conversationId);
    const qs = query.toString();
    return <Navigate to={`/ask${qs ? `?${qs}` : ""}`} replace />;
  }
  if (classId) {
    const tab = params.get("quiz") === "true" ? "?tab=tests" : "";
    return <Navigate to={`/library/${classId}${tab}`} replace />;
  }
  return <Navigate to="/today" replace />;
}

/**
 * "/demo" starts the demo and goes on to Today. The demo is switched on
 * here, with this screen (which draws nothing) the only one on the page: the
 * app is started again around it (DemoBoundary), this screen with it, and
 * the second time round it finds the demo on and moves on. No page is
 * loaded, so there is nothing to flicker.
 */
function EnterDemo() {
  const demo = isDemo();
  // The demo is for someone with no account to look round. Someone signed
  // in already has the real thing: sent to it, and not into a copy of the
  // app with sample data and "Demo" where their name was, which reads as
  // their own classes having gone.
  const { session } = useAuth();
  const signedIn = !!session && !demo;
  useLayoutEffect(() => {
    if (!demo && !signedIn) setDemo(true);
  }, [demo, signedIn]);
  if (signedIn) return <Navigate to="/today" replace />;
  return demo ? <Navigate to="/today" replace /> : null;
}

/** "/demo/leave?to=..." ends the demo the same way and goes on to `to`:
 *  the landing page, or the sign-in page. */
function LeaveDemo() {
  const demo = isDemo();
  const [params] = useSearchParams();
  const wanted = params.get("to");
  const to = insideApp(wanted) ? wanted : "/";
  useLayoutEffect(() => {
    if (demo) setDemo(false);
  }, [demo]);
  return demo ? null : <Navigate to={to} replace />;
}

/** What people type when they guess at the sign-in page's address. */
const SIGN_IN_GUESSES = [
  "/signin",
  "/sign-in",
  "/log-in",
  "/signup",
  "/sign-up",
  "/register",
];

/** Pages that need no account. Maintenance never covers them: the legal
 *  pages are for anyone, the demo runs on sample data, and the way back from
 *  Google has to finish before anyone is signed in at all. */
const NEVER_CLOSED = [
  "/privacy",
  "/terms",
  "/demo",
  "/demo/leave",
  "/auth/callback",
];

/** While it is being found out whether the app is open to this person. Most
 *  of the time the answer is back before this has faded in. */
function Checking() {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <PageSpinner label="Loading" />
    </div>
  );
}

export default function App() {
  const { session, gate, isAdmin } = useAuth();
  const { pathname } = useLocation();

  const signedIn = !!session;
  useEffect(
    () =>
      warmWhenIdle(
        !signedIn
          ? SIGNED_OUT_NEXT
          : isAdmin
            ? [...SIGNED_IN_NEXT, ...ADMIN_NEXT]
            : SIGNED_IN_NEXT
      ),
    [signedIn, isAdmin]
  );

  // Google blocks sign-in inside embedded browsers (LinkedIn, Instagram...).
  // The landing page and the demo still work there; only the sign-in screen
  // is swapped for directions to a real browser.
  const embedded = isInAppBrowser();

  // The maintenance screen's code is fetched while the answer is waited
  // for, so that it is drawn the moment the answer says it is needed.
  const mayClose = gate !== "open";
  useEffect(() => {
    if (mayClose) warmNow([load.maintenance]);
  }, [mayClose]);

  if (session && gate !== "open" && !NEVER_CLOSED.includes(pathname)) {
    return (
      <SignOutGuard>
        {gate === "checking" ? (
          <Checking />
        ) : (
          <ErrorBoundary resetKey={pathname}>
            <Suspense fallback={<Checking />}>
              <Maintenance />
            </Suspense>
          </ErrorBoundary>
        )}
      </SignOutGuard>
    );
  }

  return (
    <SignOutGuard>
      <ErrorBoundary resetKey={pathname}>
        <Suspense fallback={null}>
          <ScrollToTop />
          <OriginTracker />
          <Routes>
            <Route
              path="/"
              element={
                <SignedOutOnly>
                  <Landing />
                </SignedOutOnly>
              }
            />
            <Route
              path="/login"
              element={
                <SignedOutOnly>
                  {embedded ? <OpenInBrowser /> : <Login />}
                </SignedOutOnly>
              }
            />
            {SIGN_IN_GUESSES.map((path) => (
              <Route
                key={path}
                path={path}
                element={<Navigate to="/login" replace />}
              />
            ))}
            <Route path="/demo" element={<EnterDemo />} />
            <Route path="/demo/leave" element={<LeaveDemo />} />
            <Route path="/auth/callback" element={<AuthRedirect />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/terms" element={<TermsPage />} />

            <Route
              element={
                <RequireAuth>
                  <AppShell />
                </RequireAuth>
              }
            >
              <Route path="/today" element={<Today />} />
              <Route path="/library" element={<Library />} />
              <Route path="/library/:classId" element={<ClassPage />} />
              <Route path="/ask" element={<Ask />} />
              <Route path="/progress" element={<Progress />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/support" element={<Support />} />
              <Route path="/admin" element={<Admin />} />
            </Route>

            {/* Focus screens: the navigation steps aside, one job, one way
                out (see Focus). The same paper and the same width as the
                frame. */}
            <Route
              path="/pro"
              element={
                <RequireAuth>
                  <Plans />
                </RequireAuth>
              }
            />
            <Route
              path="/review"
              element={
                <RequireAuth>
                  <Review />
                </RequireAuth>
              }
            />
            <Route
              path="/library/:classId/test"
              element={
                <RequireAuth>
                  <Test />
                </RequireAuth>
              }
            />

            <Route path="/dashboard" element={<LegacyDashboard />} />
            <Route
              path="/chat/:classId?"
              element={<Navigate to="/ask" replace />}
            />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </SignOutGuard>
  );
}
