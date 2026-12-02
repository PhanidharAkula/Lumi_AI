/*
 * Sets the theme before the page is drawn, so a dark page never opens white.
 * A file of its own, loaded from the head: the site allows no script written
 * into the page itself. The app keeps the choice from here on
 * (src/app/theme.ts, which must agree with this on the key, the values and
 * the colours).
 */
(function () {
  try {
    var choice = localStorage.getItem("lumiTheme");
    // base: dark or light. bar: the page colour, for a phone's own bars.
    var themes = {
      dark: { dark: true, bar: "#141b2b" },
      sunset: { palette: "sunset", bar: "#f3ede4" },
      sage: { palette: "sage", bar: "#f3faf4" },
      blossom: { palette: "blossom", bar: "#fcf2f6" },
      midnight: { dark: true, palette: "midnight", bar: "#1b1429" },
    };
    var theme = themes[choice];
    // A Pro theme belongs to an account. With nobody signed in (the sign-in
    // is kept under a key that starts "sb-"), the page opens in this
    // browser's own light or dark, as theme.ts will make it a moment later.
    if (theme && theme.palette) {
      var signedIn = false;
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i) || "";
        if (key.indexOf("sb-") === 0 && key.indexOf("auth-token") > 0) {
          signedIn = true;
        }
      }
      if (!signedIn) {
        theme = themes[localStorage.getItem("lumiBase")];
      }
    }
    if (!theme) return;
    var page = document.documentElement;
    if (theme.dark) page.setAttribute("data-theme", "dark");
    if (theme.palette) page.setAttribute("data-palette", theme.palette);
    var bar = document.querySelector('meta[name="theme-color"]');
    if (bar) bar.setAttribute("content", theme.bar);
  } catch (e) {
    /* No storage (a private window that refuses it): the light theme. */
  }
})();
