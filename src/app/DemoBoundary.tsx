import {
  Fragment,
  useEffect,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router-dom";
import {
  isDemo,
  onDemoSwitch,
  setDemoNavigator,
  watchDemo,
} from "@data/demo/mode";
import { queryClient } from "@data/queryClient";

// Whatever was read in one mode is no use in the other, and must not be
// shown there: a class from the sample data, or the real account's.
onDemoSwitch(() => queryClient.clear());

/**
 * Everything that knows who is signed in is started again, clean, when the
 * demo starts or ends: who it is, what has been read for them, the day's
 * limit, every screen's own state. That is what loading the page afresh used
 * to do for it, and loading the page showed: a blank window, then the app
 * building itself again. Here only this part of the app is rebuilt, and the
 * page stays where it is.
 *
 * It also hands the demo the app's own way of moving between screens, so
 * that leaving the demo is a move like any other.
 */
export function DemoBoundary({ children }: { children: ReactNode }) {
  const demo = useSyncExternalStore(watchDemo, isDemo, isDemo);
  const navigate = useNavigate();
  useEffect(() => {
    setDemoNavigator((to) => navigate(to));
    return () => setDemoNavigator(null);
  }, [navigate]);
  return <Fragment key={demo ? "demo" : "app"}>{children}</Fragment>;
}
