import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

// Dev-only plugin: serve the /api/* serverless functions (chat, usage)
// through Vite's dev server so AI + the usage bar work locally without
// `vercel dev`. The API key stays server-side (process.env, never the bundle).
function devApiPlugin() {
  return {
    name: "lumi-dev-api",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const route = (req.url || "").match(
          /^\/api\/(chat|usage|stats|speak|support)(?:[/?]|$)/
        );
        if (!route) return next();
        try {
          const mod = await server.ssrLoadModule(`/api/${route[1]}.ts`);
          await mod.default(req, res);
        } catch (err) {
          server.config.logger.error(
            "[dev-api] " + (err?.stack || String(err))
          );
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader("Content-Type", "application/json");
            res.end(
              JSON.stringify({
                error: "Dev API error: " + (err?.message || err),
              })
            );
          }
        }
      });
    },
  };
}

// Build-only plugin: preload the two typefaces every screen uses (the latin
// cuts of Host Grotesk and Literata). Without the hint the browser only finds
// them after the stylesheet and the first render, and text flashes from the
// fallback font to the real one. The file names are hashed, so the tags are
// written from the finished bundle.
function preloadFontsPlugin() {
  const wanted = [
    /host-grotesk-latin-wght-normal-[\w-]+\.woff2$/,
    /literata-latin-wght-normal-[\w-]+\.woff2$/,
  ];
  return {
    name: "lumi-preload-fonts",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        return Object.keys(ctx.bundle ?? {})
          .filter((file) => wanted.some((re) => re.test(file)))
          .sort()
          .map((file) => ({
            tag: "link",
            attrs: {
              rel: "preload",
              as: "font",
              type: "font/woff2",
              href: `/${file}`,
              crossorigin: "",
            },
            injectTo: "head",
          }));
      },
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // Load non-VITE_ env (e.g. LUMI_API_KEY) so the dev API can read it.
  const env = loadEnv(mode, process.cwd(), "");
  if (env.LUMI_API_KEY) process.env.LUMI_API_KEY = env.LUMI_API_KEY;
  // The models are named in api/_models.ts. These two are only for trying a
  // different one without a code change.
  // The voice (api/speak.ts). Without these the endpoint has no key and
  // answers "Listening is unavailable right now."
  for (const name of [
    "ELEVENLABS_API_KEY",
    "ELEVENLABS_MODEL",
    "ELEVENLABS_VOICE_FEMALE",
    "ELEVENLABS_VOICE_MALE",
    // Help messages, emailed to the support inbox (api/support.ts).
    "BREVO_API_KEY",
  ]) {
    if (env[name]) process.env[name] = env[name];
  }
  if (env.LUMI_MODEL_SMALL) process.env.LUMI_MODEL_SMALL = env.LUMI_MODEL_SMALL;
  if (env.LUMI_MODEL_MEDIUM)
    process.env.LUMI_MODEL_MEDIUM = env.LUMI_MODEL_MEDIUM;
  // Expose Supabase URL + anon key to the dev /api/chat so it can verify the
  // caller's session (in production Vercel provides these to the function).
  if (env.VITE_SUPABASE_URL)
    process.env.VITE_SUPABASE_URL = env.VITE_SUPABASE_URL;
  if (env.VITE_SUPABASE_ANON_KEY)
    process.env.VITE_SUPABASE_ANON_KEY = env.VITE_SUPABASE_ANON_KEY;

  return {
    plugins: [react(), tailwindcss(), devApiPlugin(), preloadFontsPlugin()],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
        "@app": path.resolve(__dirname, "./src/app"),
        "@features": path.resolve(__dirname, "./src/features"),
        "@shared": path.resolve(__dirname, "./src/shared"),
        "@ui": path.resolve(__dirname, "./src/ui"),
        "@data": path.resolve(__dirname, "./src/data"),
      },
    },
    base: "/",
    // Strip debug logging from production builds (kept in dev). console.error
    // and console.warn are preserved for real error reporting in production.
    esbuild: { pure: ["console.log", "console.debug", "console.info"] },
    build: {
      outDir: "dist",
      assetsDir: "assets",
      // No inline module-preload polyfill → the built index.html has ZERO
      // inline <script>, so we can ship a strict `script-src 'self'` CSP (see
      // vercel.json) without nonces/hashes. Modern browsers support
      // <link rel="modulepreload"> natively; older ones just skip the hint and
      // still load the app through the module scripts.
      modulePreload: { polyfill: false },
      // A couple of irreducible vendor chunks are lazy-loaded only when their
      // feature is used and legitimately exceed Vite's default 500 KB warning:
      // pdfjs-dist (~680 KB, on PDF read) and heic2any/libheif (~1.35 MB, only
      // when an iPhone HEIC needs converting in a browser that can't decode it
      // natively). Raise the limit just above them to keep the build log clean;
      // every eagerly-loaded chunk stays well under 500 KB.
      chunkSizeWarningLimit: 1400,
      rollupOptions: {
        output: {
          // Peel the heavy, self-contained vendor libraries out of the route
          // chunks: the chat view pulls in highlight.js + KaTeX + the markdown
          // pipeline. Splitting them into their own chunks lets them download
          // in parallel and stay cached across app deploys instead of bloating
          // a single feature chunk.
          // The same goes for what every page needs: the Supabase SDK is over
          // half of the startup code and React, the router and the query cache
          // most of the rest. In their own chunks they download alongside the
          // (small) app code, and a deploy that only changes app code leaves
          // them cached.
          // Anything unmatched keeps Vite's default React.lazy() chunking.
          manualChunks(id) {
            if (!id.includes("node_modules")) return;
            if (id.includes("/highlight.js/")) return "vendor-highlight";
            if (id.includes("/katex/")) return "vendor-katex";
            if (id.includes("/pdfjs-dist/")) return "vendor-pdf";
            if (
              /[/\\]node_modules[/\\](react-markdown|remark|rehype|micromark|mdast|hast|unist|unified|vfile|property-information|character-entities|decode-named-character-reference|comma-separated-tokens|space-separated-tokens|html-void-elements|web-namespaces|zwitch|longest-streak|markdown-table|trim-lines|trough|bail|devlop|estree-util|hastscript|parse-entities|stringify-entities|ccount|escape-string-regexp|is-plain-obj|character-reference)/.test(
                id
              )
            )
              return "vendor-markdown";
            if (
              id.includes("/framer-motion/") ||
              id.includes("/motion-dom/") ||
              id.includes("/motion-utils/")
            )
              return "vendor-motion";
            if (/[/\\]node_modules[/\\](@supabase|iceberg-js)[/\\]/.test(id))
              return "vendor-supabase";
            if (
              /[/\\]node_modules[/\\](react|react-dom|scheduler|react-router|react-router-dom|@remix-run|@tanstack)[/\\]/.test(
                id
              )
            )
              return "vendor-react";
          },
        },
      },
    },
    // host:true exposes on the LAN; allowedHosts:true lets a tunnel (cloudflared)
    // proxy in over HTTPS for real-device testing - Supabase rejects http:// LAN-IP
    // OAuth redirects, so the phone needs an https origin. Dev-only (server block).
    server: { port: 5173, host: true, allowedHosts: true },
  };
});
