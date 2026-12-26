// Vite plugin: stamps the revision and build time into index.html, and writes
// version.json so that what is deployed can be checked without opening the app.
//
// The stamp goes in the HTML rather than the JavaScript, so the hashed scripts
// keep their names, and stay cached, when only the revision has changed.

import { execFileSync } from 'node:child_process';
import type { Plugin } from 'vite';

export interface BuildInfo {
  /** Full commit hash, or "" if unknown. */
  commit: string;
  /** What to show: seven characters, plus "-dirty" for uncommitted changes, or "unknown". */
  label: string;
  /** ISO 8601 time of the build. */
  builtAt: string;
  /** The commit's page, or "" when it should not be linked. */
  url: string;
}

export type GitRunner = (args: string[]) => string | undefined;

const runGit: GitRunner = (args) => {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return undefined;
  }
};

export function resolveBuildInfo(
  env: Record<string, string | undefined>,
  git: GitRunner,
  now: Date,
  linkCommit: boolean,
): BuildInfo {
  const commit = env.GITHUB_SHA || git(['rev-parse', 'HEAD']) || '';
  const dirty = !env.GITHUB_SHA && Boolean(git(['status', '--porcelain']));
  const { GITHUB_SERVER_URL: server, GITHUB_REPOSITORY: repository } = env;
  return {
    commit,
    label: commit ? commit.slice(0, 7) + (dirty ? '-dirty' : '') : 'unknown',
    builtAt: now.toISOString(),
    url: linkCommit && commit && server && repository ? `${server}/${repository}/commit/${commit}` : '',
  };
}

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

export function stampHtml(info: BuildInfo): string {
  const time = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date(info.builtAt));
  const label = escape(info.label);
  const revision = info.url ? `<a href="${escape(info.url)}">${label}</a>` : label;
  return `Revision ${revision}, built <time datetime="${info.builtAt}">${time} UTC</time>`;
}

export const STAMP = '<!-- build-stamp -->';

/**
 * Replaces `<!-- build-stamp -->` in index.html.
 * Set `linkCommit` only for a public repository: anyone else would get a 404.
 */
export function buildInfo({ linkCommit = false } = {}): Plugin {
  const info = resolveBuildInfo(process.env, runGit, new Date(), linkCommit);
  return {
    name: 'kit:build-info',
    transformIndexHtml(html) {
      if (!html.includes(STAMP)) throw new Error(`index.html has no ${STAMP} to replace`);
      return html.replace(STAMP, () => stampHtml(info));
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({ commit: info.commit, builtAt: info.builtAt }) + '\n',
      });
    },
  };
}
