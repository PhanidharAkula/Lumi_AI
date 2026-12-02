import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "framer-motion";
import App from "./App";
import { ErrorBoundary } from "./ErrorBoundary";
import { queryClient } from "@data/queryClient";
import { AuthProvider } from "@data/auth";
import { TokenBudgetProvider } from "@shared/lib/tokenBudget";
import { Toaster } from "@ui/Toast";
import { ProWelcome } from "./shell/ProWelcome";
import { Tooltips } from "@ui/Tooltip";
import { installChunkRecovery } from "./recover";
import { startTheme } from "./theme";
import { DemoBoundary } from "./DemoBoundary";
import "./index.css";

installChunkRecovery();

// A refresh starts at the top of the page, the same as opening it. Left to
// itself the browser puts a reloaded page back where it had been scrolled
// to, which lands in the middle of a list with no idea how you got there.
// Set here, before anything is drawn, so there is no jump after the fact.
if ("scrollRestoration" in history) history.scrollRestoration = "manual";

// Light, dark or the device's own, kept in step from here on.
startTheme();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      {/* The last one. Each screen has its own (see App), which leaves the
          rest of the app standing around it. This is for what sits outside
          every screen: who is signed in, the day's limit, the line of
          messages at the foot of the page, the labels under the pointer, the
          question asked before signing out. A mistake in any of those took
          the whole page with it, down to a blank white window with nothing
          to press. */}
      <ErrorBoundary resetKey="app">
        <QueryClientProvider client={queryClient}>
          {/* Started again, clean, when the demo starts or ends. */}
          <DemoBoundary>
            <AuthProvider>
              <TokenBudgetProvider>
                {/* reducedMotion="user": people who ask for less motion get
                  fades instead of movement, everywhere, with no per-screen
                  handling. */}
                <MotionConfig reducedMotion="user">
                  <App />
                  <Toaster />
                  <ProWelcome />
                  <Tooltips />
                </MotionConfig>
              </TokenBudgetProvider>
            </AuthProvider>
          </DemoBoundary>
        </QueryClientProvider>
      </ErrorBoundary>
    </BrowserRouter>
  </React.StrictMode>
);
