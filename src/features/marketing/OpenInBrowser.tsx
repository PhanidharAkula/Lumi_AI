import { useState } from "react";
import { Link } from "react-router-dom";
import { getInAppBrowserName, getPlatform } from "@shared/lib/inAppBrowser";
import { Button } from "@ui/Button";
import { Wordmark } from "@ui/Wordmark";

/**
 * Shown in place of the sign-in screen inside an app's built-in browser
 * (LinkedIn, Instagram and the like), where Google refuses to sign people in.
 * Points the way out to a real browser, and to the demo, which works here.
 */
export default function OpenInBrowser() {
  const [copied, setCopied] = useState(false);
  const platform = getPlatform();
  const appName = getInAppBrowserName();
  const url = `${window.location.origin}/login`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const input = document.createElement("input");
      input.value = url;
      document.body.appendChild(input);
      input.select();
      document.execCommand("copy");
      input.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  // Android can hand the link straight to Chrome.
  const openChrome = () => {
    window.location.href = `intent://${window.location.host}/login#Intent;scheme=https;package=com.android.chrome;end`;
  };

  const how =
    platform === "ios"
      ? "Tap the share or ••• button at the top of this screen, then choose Open in Safari."
      : platform === "android"
        ? "Tap the ⋮ menu at the top of this screen, then choose Open in Chrome."
        : "Copy the link and open it in your usual browser.";

  return (
    <div className="safe-gutter mx-auto flex min-h-dvh w-full max-w-290 flex-col lg:px-12">
      <header className="flex h-20 items-center">
        <Link
          to="/"
          aria-label="Lumi AI, home"
          className="flex h-11 items-center"
        >
          <Wordmark />
        </Link>
      </header>
      <main className="flex flex-1 flex-col justify-center pb-24">
        <div className="w-full max-w-md">
          <h1 className="text-heading font-bold lg:text-display">
            Open Lumi in your browser to sign in
          </h1>
          <p className="mt-3 text-lead text-pencil">
            Google doesn't allow sign-in inside{" "}
            {appName ? `${appName}'s` : "an app's"} built-in browser. {how}
          </p>
          <div className="mt-8 inline-flex flex-col items-stretch gap-2">
            {platform === "android" && (
              <Button size="lg" onClick={openChrome}>
                Open in Chrome
              </Button>
            )}
            <Button
              size="lg"
              variant={platform === "android" ? "soft" : "primary"}
              onClick={copy}
            >
              {copied ? "Link copied" : "Copy the link"}
            </Button>
            <Button size="lg" variant="quiet" to="/demo">
              Or look around the demo here
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
}
