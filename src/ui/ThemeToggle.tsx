import { Moon, Sun } from "@phosphor-icons/react";
import { useThemeChoice } from "@app/theme";
import { IconButton } from "./Button";

/**
 * Light or dark, in one press: for the pages in front of the app (the home
 * page, the sign-in page and the demo, where there is no Settings to go to).
 * It is the same choice Settings makes, kept in this browser, so each of
 * them opens the way it was left. The button shows what a press will give.
 */
export function ThemeToggle() {
  const [theme, choose] = useThemeChoice();
  const dark = theme === "dark" || theme === "midnight";
  return (
    <IconButton
      label={dark ? "Switch to the light theme" : "Switch to the dark theme"}
      onClick={() => choose(dark ? "light" : "dark")}
    >
      {dark ? <Sun size={20} /> : <Moon size={20} />}
    </IconButton>
  );
}
