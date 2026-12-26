import { execFileSync } from "node:child_process";
import { defineConfig } from "vitest/config";
import { csp } from "./kit/build/csp.ts";

function git(...args: string[]): string | null {
  try {
    return execFileSync("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

/** The commit being built. GitHub Actions supplies the repository's address. */
function revision() {
  const hash = git("rev-parse", "HEAD");
  const { GITHUB_SERVER_URL: server, GITHUB_REPOSITORY: repository } = process.env;
  return {
    hash: hash ?? "unknown",
    dirty: Boolean(git("status", "--porcelain")),
    url: hash && server && repository ? `${server}/${repository}/commit/${hash}` : null,
  };
}

export default defineConfig({
  // Relative URLs work at any GitHub Pages path, whatever the repository is called.
  base: "./",
  // Only the app's own code runs, and it can send only to itself and the relay: never the image.
  plugins: [csp({ "connect-src": ["https://sync.dcs2002.org"] })],
  define: { __REVISION__: JSON.stringify(revision()) },
  // Three.js is one large file, loaded only when the room is opened.
  build: {
    chunkSizeWarningLimit: 1500,
    // Fonts stay as files: the policy refuses one written into the stylesheet.
    assetsInlineLimit: (file) => (file.endsWith(".woff2") ? false : undefined),
  },
  test: { include: ["tests/**/*.test.ts"] },
});
