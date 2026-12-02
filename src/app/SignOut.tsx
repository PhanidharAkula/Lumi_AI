import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@data/auth";
import { ConfirmDialog } from "@ui/Dialog";
import { toast } from "@ui/Toast";
import { warmNow } from "./recover";
import { load } from "./screens";

interface Asks {
  here: () => void;
  everywhere: () => void;
}

const AskContext = createContext<Asks>({ here() {}, everywhere() {} });

/**
 * Ask before signing out, wherever "Sign out" is pressed: the account menu,
 * Settings, the maintenance screen. It sits two rows under Settings in a
 * menu, and a slip there cost a trip to Google and back.
 *
 * "Sign out" is this device. Settings also offers every device at once, for
 * a phone that was lost or a computer that was left signed in.
 *
 * Leaving the demo does not ask. There is nothing to sign out of.
 */
// The hooks and the component that answers them belong together.
// eslint-disable-next-line react-refresh/only-export-components
export function useAskToSignOut(): () => void {
  return useContext(AskContext).here;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAskToSignOutEverywhere(): () => void {
  return useContext(AskContext).everywhere;
}

const WORDS = {
  here: {
    title: "Sign out?",
    message:
      "You'll be signed out on this device. Your classes, cards and progress stay saved.",
    confirm: "Sign out",
  },
  everywhere: {
    title: "Sign out of every device?",
    message:
      "This signs you out here and on every other phone, tablet and computer where you use Lumi. Each of them follows as soon as Lumi is opened on it.",
    confirm: "Sign out everywhere",
  },
};

export function SignOutGuard({ children }: { children: ReactNode }) {
  const { demo, signOut } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  // Kept while the dialog closes, so its words do not change on the way out.
  const [which, setWhich] = useState<keyof typeof WORDS>("here");
  const [busy, setBusy] = useState(false);

  const ask = useCallback(
    (what: keyof typeof WORDS) => {
      if (demo) {
        void signOut();
        return;
      }
      // The sign-in screen is where a yes leads. Its code is fetched while
      // the question is being read, so the screen is there the moment it is
      // needed and not a blank page first.
      warmNow([load.login]);
      setWhich(what);
      setOpen(true);
    },
    [demo, signOut]
  );
  const asks = useMemo<Asks>(
    () => ({ here: () => ask("here"), everywhere: () => ask("everywhere") }),
    [ask]
  );

  const confirm = async () => {
    if (which === "everywhere") {
      // The server is asked first: see signOut.
      setBusy(true);
      const done = await signOut("/login", true);
      setBusy(false);
      setOpen(false);
      if (!done) {
        toast(
          "Couldn't sign out of every device. Check your connection and try again."
        );
        return;
      }
    } else {
      setOpen(false);
      void signOut();
    }
    // A screen of the app goes to the sign-in screen by itself once nobody
    // is signed in. One that is not (the maintenance screen, shown at any
    // address) would be left where it stood.
    navigate("/login", { replace: true });
  };

  return (
    <AskContext.Provider value={asks}>
      {children}
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={confirm}
        busy={busy}
        title={WORDS[which].title}
        message={WORDS[which].message}
        confirmLabel={WORDS[which].confirm}
      />
    </AskContext.Provider>
  );
}
