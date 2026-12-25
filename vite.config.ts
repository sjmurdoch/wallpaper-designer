import { execFileSync } from "node:child_process";
import { defineConfig } from "vitest/config";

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
  define: { __REVISION__: JSON.stringify(revision()) },
  // Three.js is one large file, loaded only when the room is opened.
  build: { chunkSizeWarningLimit: 1500 },
  test: { include: ["tests/**/*.test.ts"] },
});
