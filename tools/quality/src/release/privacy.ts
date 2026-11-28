/**
 * Looks for personal details and secrets in the repository's files.
 *
 * The repository is public, and every merge is published. An email address, a
 * path that holds someone's user name, or a private key must never be
 * committed. This scan catches the common shapes of those. It cannot know
 * every private word, so it is a safety net and not a promise.
 */

export interface PrivacyFinding {
  readonly file: string;
  readonly line: number;
  readonly what: string;
  /** The matching text, shortened, so the report does not repeat a secret in full. */
  readonly sample: string;
}

interface Rule {
  readonly what: string;
  readonly pattern: RegExp;
  /** Matches that are fine. */
  readonly allowed?: RegExp;
}

const RULES: readonly Rule[] = [
  {
    what: 'an email address',
    pattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g,
    // Addresses that belong to no person: examples, GitHub's and Anthropic's
    // no-reply addresses, and the "git@" of a repository address.
    allowed:
      /@(?:[A-Za-z0-9-]+\.)*example\.(?:com|org|net)$|noreply|no-reply|^git@|@[0-9.]+$|\.(?:png|jpg|svg|glb|ktx2|webp)$/i,
  },
  {
    what: "a path inside someone's user folder",
    pattern: /(?:[A-Za-z]:[\\/]+Users[\\/]+|\/Users\/|\/home\/)[A-Za-z0-9._-]+/g,
    // Build servers and containers, not people.
    allowed: /[\\/](?:runner|user|node|root|ubuntu|username|you|name|me|public|default)$/i,
  },
  { what: 'a private key', pattern: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/g },
  { what: 'a service account key', pattern: /"private_key"\s*:\s*"[^"]{20,}/g },
  {
    what: 'a GitHub token',
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/g,
  },
  {
    what: 'an API key',
    pattern: /\b(?:sk-ant-[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9]{32,}|AKIA[0-9A-Z]{16})\b/g,
  },
];

function shorten(text: string): string {
  return text.length <= 12 ? `${text.slice(0, 4)}…` : `${text.slice(0, 8)}…${text.slice(-3)}`;
}

/** Scans the text of one file. */
export function scanText(file: string, text: string): PrivacyFinding[] {
  const findings: PrivacyFinding[] = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    for (const rule of RULES) {
      for (const match of line.matchAll(rule.pattern)) {
        const found = match[0];
        if (rule.allowed?.test(found) === true) continue;
        findings.push({ file, line: i + 1, what: rule.what, sample: shorten(found) });
      }
    }
  });
  return findings;
}

/** Files the scan skips: other people's lock data, and files that are not text. */
export function isScanned(file: string): boolean {
  if (file === 'pnpm-lock.yaml') return false;
  return !/\.(?:glb|gltf|bin|ktx2|png|jpe?g|webp|avif|gif|ogg|mp3|wav|flac|woff2?|ttf|otf|hdr|exr|mp4|webm|zip|pdf)$/i.test(
    file,
  );
}
