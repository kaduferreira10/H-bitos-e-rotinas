// Gera a saída no formato "Build Output API v3" da Vercel em .vercel/output:
//   static/                 → SPA (apps/web/dist)
//   functions/api.func/     → API Hono empacotada num único arquivo (Node 22, região gru1)
// Assim o front e a API ficam no MESMO domínio (cookies SameSite, sem CORS).
import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";

const OUT = ".vercel/output";
rmSync(OUT, { recursive: true, force: true });

execSync("pnpm --filter @app/db generate", { stdio: "inherit" });
execSync("pnpm --filter @app/web build", { stdio: "inherit" });
cpSync("apps/web/dist", `${OUT}/static`, { recursive: true });

const fn = `${OUT}/functions/api.func`;
mkdirSync(fn, { recursive: true });
await build({
  entryPoints: ["apps/api/src/vercel.ts"],
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  outfile: `${fn}/index.mjs`,
  sourcemap: false,
  legalComments: "none",
  // módulos nativos opcionais do driver "ws" (não necessários)
  external: ["bufferutil", "utf-8-validate"],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: "info",
});
writeFileSync(`${fn}/.vc-config.json`, JSON.stringify({
  runtime: "nodejs22.x", handler: "index.mjs", launcherType: "Nodejs", shouldAddHelpers: false,
  regions: ["gru1"], maxDuration: 15,
}, null, 2));

const securityHeaders = {
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://accounts.google.com",
};
writeFileSync(`${OUT}/config.json`, JSON.stringify({
  version: 3,
  routes: [
    { src: "/(.*)", headers: securityHeaders, continue: true },
    { src: "/assets/(.*)", headers: { "Cache-Control": "public, max-age=31536000, immutable" }, continue: true },
    { src: "/api/(.*)", dest: "/api" },
    { handle: "filesystem" },
    { src: "/(.*)", dest: "/index.html" },
  ],
}, null, 2));
console.log(`\nSaída pronta em ${OUT}`);
