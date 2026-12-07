/**
 * Looks for personal details and secrets in the repository's files, and for
 * secrets in the built game.
 *
 * The repository is public, and every merge is published. An email address, a
 * path that holds someone's user name, or a key to the server, the database
 * or an account must never be committed. This scan catches the common shapes
 * of those. It cannot know every private word, so it is a safety net and not
 * a promise.
 *
 * What to do when it stops a pull request is in "Secrets and personal
 * details" in docs/testing.md.
 */

export interface PrivacyFinding {
  readonly file: string;
  readonly line: number;
  readonly what: string;
  /** The matching text, shortened, so the report does not repeat a secret in full. */
  readonly sample: string;
}

/**
 * The files that may hold a key that is public by design.
 *
 * One kind of key is not a secret: the web key of a Firebase project. Every
 * browser that opens the game is sent it, and what guards the data is the
 * project's security rules and the key's restrictions in the Google Cloud
 * console, not the key. It has the same shape as Google keys that are secrets
 * (a Gemini or Maps key), so the scan cannot tell them apart. A web key is let
 * through in the files listed here and nowhere else, and in the built game
 * only the keys found in these files are let through.
 *
 * Add a file here in the pull request that adds the key, and say in that pull
 * request that the key is restricted to the game's addresses.
 */
export const PUBLIC_KEY_FILES: readonly string[] = ['apps/client/src/account/firebase-config.ts'];

interface Rule {
  readonly what: string;
  readonly pattern: RegExp;
  /** Matches that are fine. */
  readonly allowed?: RegExp;
  /** Matches that are fine, where a pattern cannot say it. */
  readonly fine?: (found: string) => boolean;
  /** A personal detail, not a secret. The built game is not searched for these. */
  readonly personal?: true;
  /** A key of a shape that `PUBLIC_KEY_FILES` may hold. */
  readonly publicByDesign?: true;
}

/**
 * A stand-in for a password, as a guide or an example writes one: a word such
 * as "password", a run of one sign, or a value filled in later (`${NAME}`,
 * `$NAME`, `<name>`, `%NAME%`).
 */
const STAND_IN =
  /^(?:pass(?:word)?|pw|secret|token|key|changeme|example|your[-_a-z]*|(.)\1{2,}|\$\{?[A-Za-z_][A-Za-z0-9_.]*\}?|<[^>]+>|%[A-Za-z_]+%|\[[^\]]+\])$/i;

/** An address of the shape scheme://name:password@host, up to the first sign of the host. */
const ADDRESS_WITH_PASSWORD = /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@'"`<>]+:[^\s/@'"`]+@[A-Za-z0-9.[-]/g;

/** The password in such an address. */
function passwordIn(address: string): string {
  const start = address.indexOf(':', address.indexOf('://') + 3) + 1;
  return address.slice(start, address.lastIndexOf('@'));
}

const RULES: readonly Rule[] = [
  {
    what: 'an email address',
    personal: true,
    pattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g,
    // Addresses that belong to no person: examples, GitHub's and Anthropic's
    // no-reply addresses, and the "git@" of a repository address.
    allowed:
      /@(?:[A-Za-z0-9-]+\.)*example\.(?:com|org|net)$|noreply|no-reply|^git@|@[0-9.]+$|\.(?:png|jpg|svg|glb|ktx2|webp)$/i,
  },
  {
    what: "a path inside someone's user folder",
    personal: true,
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
  {
    // Firebase, Gemini, Maps and every other Google API share this shape.
    what: 'a Google API key',
    publicByDesign: true,
    pattern: /\bAIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])/g,
  },
  {
    // What a Google sign-in client proves itself to Google with. The client
    // id beside it is public; this is not.
    what: 'a Google sign-in client secret',
    pattern: /\bGOCSPX-[A-Za-z0-9_-]{20,}|"client_secret"\s*:\s*"[^"]{16,}/g,
    fine: (found) => STAND_IN.test(found.slice(found.lastIndexOf('"') + 1)),
  },
  {
    // An access token, or the refresh token that makes new ones.
    what: 'a Google sign-in token',
    pattern: /\bya29\.[A-Za-z0-9_-]{30,}|(?<![A-Za-z0-9/])1\/\/0[A-Za-z0-9_-]{40,}/g,
  },
  { what: 'a Hugging Face token', pattern: /\bhf_[A-Za-z0-9]{30,}\b/g },
  {
    what: 'an npm token',
    // In `.npmrc` the token may be read from the environment instead, as `${NAME}`.
    pattern: /\bnpm_[A-Za-z0-9]{36}\b|_authToken\s*=\s*(?!\$\{)[^\s"']{8,}/g,
  },
  {
    // Whoever holds one of these addresses can post to the channel.
    what: 'a chat webhook or token',
    pattern:
      /https:\/\/(?:discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{20,}|hooks\.slack\.com\/services\/[A-Za-z0-9/]{20,})|\bxox[abeprs]-[A-Za-z0-9-]{20,}/g,
  },
  {
    // A database or a service address with the password written into it:
    // scheme://name:password@host.
    what: 'a password inside an address',
    pattern: ADDRESS_WITH_PASSWORD,
    fine: (address) => STAND_IN.test(passwordIn(address)),
  },
];

function isAllowed(rule: Rule, found: string): boolean {
  return rule.allowed?.test(found) === true || rule.fine?.(found) === true;
}

function shorten(text: string): string {
  return text.length <= 12 ? `${text.slice(0, 4)}…` : `${text.slice(0, 8)}…${text.slice(-3)}`;
}

export interface ScanOptions {
  /**
   * Look for secrets only, and leave personal details be. For the built
   * game: a library packed into it may name its author.
   */
  readonly secretsOnly?: boolean;
  /** Keys that are public by design and may be here. See `publicKeysIn`. */
  readonly publicKeys?: ReadonlySet<string>;
}

/** Scans the text of one file. */
export function scanText(file: string, text: string, options: ScanOptions = {}): PrivacyFinding[] {
  const findings: PrivacyFinding[] = [];
  const mayHoldPublicKeys = PUBLIC_KEY_FILES.includes(file);
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    // "name:password@host" reads as an email address from the colon on. It is
    // reported once, as what it is.
    const addresses = [...line.matchAll(ADDRESS_WITH_PASSWORD)].map((match) => ({
      from: match.index,
      to: match.index + match[0].length,
    }));
    for (const rule of RULES) {
      if (rule.personal === true && options.secretsOnly === true) continue;
      for (const match of line.matchAll(rule.pattern)) {
        const found = match[0];
        if (isAllowed(rule, found)) continue;
        if (
          rule.personal === true &&
          addresses.some((span) => match.index >= span.from && match.index < span.to)
        ) {
          continue;
        }
        if (rule.publicByDesign === true) {
          if (mayHoldPublicKeys || options.publicKeys?.has(found) === true) continue;
        }
        findings.push({ file, line: i + 1, what: rule.what, sample: shorten(found) });
      }
    }
  });
  return findings;
}

/**
 * The keys that are public by design in the text of one of `PUBLIC_KEY_FILES`.
 * The built game may hold these, and no other key of their shape.
 */
export function publicKeysIn(text: string): string[] {
  const keys: string[] = [];
  for (const rule of RULES) {
    if (rule.publicByDesign !== true) continue;
    for (const match of text.matchAll(rule.pattern)) keys.push(match[0]);
  }
  return keys;
}

/** Files the scan skips: other people's lock data, and files that are not text. */
export function isScanned(file: string): boolean {
  if (file === 'package-lock.json' || file === 'pnpm-lock.yaml' || file === 'bun.lock') {
    return false;
  }
  return !/\.(?:glb|gltf|bin|ktx2|png|jpe?g|webp|avif|gif|ogg|mp3|wav|flac|woff2?|ttf|otf|hdr|exr|mp4|webm|zip|pdf)$/i.test(
    file,
  );
}

/**
 * What kind of secret a file holds, going by its name alone, or `null` for a
 * name that says nothing. These files should not be in the repository
 * whatever is in them today: they are where keys are kept.
 */
export function secretFile(file: string): string | null {
  const name = file.slice(file.lastIndexOf('/') + 1);
  if (/^\.env(?:\..+)?$/i.test(name) && !/\.(?:example|sample|template)$/i.test(name)) {
    return 'a settings file that is kept out of the repository because it holds secrets';
  }
  if (
    /\.(?:pem|key|p12|pfx|jks|keystore)$/i.test(name) ||
    /^id_(?:rsa|dsa|ecdsa|ed25519)$/.test(name)
  ) {
    return 'a key file';
  }
  if (
    /service[-_]?account.*\.json$/i.test(name) ||
    /-firebase-adminsdk-.*\.json$/i.test(name) ||
    /^firebase[-_]applet[-_]config\.(?:json|xml)$/i.test(name) ||
    /^client_secret.*\.json$/i.test(name) ||
    /^(?:credentials|application_default_credentials)\.json$/i.test(name)
  ) {
    return 'a file of account credentials';
  }
  return null;
}
