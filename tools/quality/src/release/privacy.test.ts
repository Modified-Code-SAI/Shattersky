import { describe, expect, it } from 'vitest';
import { isScanned, publicKeysIn, scanText, secretFile } from './privacy.ts';

// The examples are put together from pieces, so that this file does not itself
// hold anything the scan would report.
const at = '@';
const address = `someone.real${at}mailbox.net`;
const windowsPath = ['C:', 'Users', 'somebody', 'Documents'].join('\\');
const homePath = ['', 'home', 'somebody', 'work'].join('/');
const keyHeader = `-----BEGIN ${'PRIVATE'} KEY-----`;
const token = `ghp_${'a1B2c3D4e5'.repeat(4)}`;
const googleKey = `AI${'za'}Sy${'A1b2C3d4E5f'.repeat(3)}`;
const otherGoogleKey = `AI${'za'}Sy${'Z9y8X7w6V5u'.repeat(3)}`;
const clientSecret = `GOC${'SPX'}-${'aB3dE6gH9j'.repeat(3)}`;
const accessToken = `ya${'29'}.${'A0ARrdaM_x'.repeat(4)}`;
const refreshToken = `1/${'/0'}${'gAbCdEfGh1'.repeat(5)}`;
const hubToken = `h${'f'}_${'aBcDeFgHiJ'.repeat(4)}`;
const npmToken = `np${'m'}_${'a1B2c3'.repeat(6)}`;
const webhook = `https://discord.com/api/${'webhooks'}/123456789012345678/${'aB3_'.repeat(17)}`;
/** A database address with a name and a password written into it. */
const withPassword = (password: string): string =>
  `postgres:/${'/'}game:${password}${at}db.internal.net:5432/shattersky`;

describe('the privacy scan', () => {
  it('finds an email address and says which line', () => {
    const findings = scanText('notes.md', `first line\nwrite to ${address} for help\n`);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ file: 'notes.md', line: 2, what: 'an email address' });
    // The report does not repeat the address in full.
    expect(findings[0]?.sample).not.toContain('mailbox');
  });

  it('finds user folders, private keys and tokens', () => {
    const text = [`open ${windowsPath}`, `cd ${homePath}`, keyHeader, `token: ${token}`].join('\n');
    expect(scanText('a.txt', text).map((found) => found.what)).toEqual([
      "a path inside someone's user folder",
      "a path inside someone's user folder",
      'a private key',
      'a GitHub token',
    ]);
  });

  it('lets through addresses and paths that belong to no person', () => {
    const fine = [
      `Co-Authored-By: Claude <noreply${at}anthropic.com>`,
      `someone${at}example.com`,
      `12345+name${at}users.noreply.github.com`,
      `git${at}github.com:owner/repo.git`,
      '"packageManager": "pnpm@10.28.0"',
      "import { test } from '@playwright/test';",
      'path: /home/runner/work/repo',
      'cd /home/user/project',
      'an icon at 2x: logo@2x.png',
    ].join('\n');
    expect(scanText('a.txt', fine)).toEqual([]);
  });

  it('finds the keys and tokens of the services the game uses', () => {
    const text = [
      `apiKey: "${googleKey}",`,
      `secret = ${clientSecret}`,
      `"client${'_'}secret": "${'a1B2'.repeat(6)}"`,
      `Authorization: Bearer ${accessToken}`,
      `refresh_token=${refreshToken}`,
      `HF_TOKEN=${hubToken}`,
      `token ${npmToken}`,
      `//registry.npmjs.org/:_authToken=${'abcdef0123456789'}`,
      `post to ${webhook}`,
    ].join('\n');
    expect(scanText('a.txt', text).map((found) => `${found.line} ${found.what}`)).toEqual([
      '1 a Google API key',
      '2 a Google sign-in client secret',
      '3 a Google sign-in client secret',
      '4 a Google sign-in token',
      '5 a Google sign-in token',
      '6 a Hugging Face token',
      '7 an npm token',
      '8 an npm token',
      '9 a chat webhook or token',
    ]);
  });

  it('finds a password written into an address, once', () => {
    const findings = scanText('server.ts', `const db = '${withPassword('s3cr3tPassw0rd99')}';`);
    // From the colon on it also reads as an email address. It is not reported as one.
    expect(findings.map((found) => found.what)).toEqual(['a password inside an address']);
    expect(findings[0]?.sample).not.toContain('s3cr3t');
  });

  it('lets through what stands in for a secret', () => {
    const fine = [
      withPassword('password'),
      withPassword('<password>'),
      withPassword('${DB_PASSWORD}'),
      withPassword('$DB_PASSWORD'),
      withPassword('xxxxxxxx'),
      'https://x-access-token:${{ secrets.GITHUB_TOKEN }}@github.com/owner/repo',
      'git+ssh://git@github.com:owner/repo.git',
      'wss://play.example.com:8080/match?seat=1',
      '//registry.npmjs.org/:_authToken=${NPM_TOKEN}',
      '"client_secret": "your-client-secret-here"',
      'a scale of 1//0.5 and a key named AIzaNotLongEnough',
      'ya29 and hf_short and npm_short and GOCSPX-short',
    ].join('\n');
    expect(scanText('a.txt', fine)).toEqual([]);
  });

  it('leaves personal details be in the built game, and still finds secrets there', () => {
    const packed = `/* by ${address} */ const k="${clientSecret}";`;
    expect(scanText('dist/app.js', packed).map((found) => found.what)).toEqual([
      'an email address',
      'a Google sign-in client secret',
    ]);
    expect(
      scanText('dist/app.js', packed, { secretsOnly: true }).map((found) => found.what),
    ).toEqual(['a Google sign-in client secret']);
  });

  it('lets a key that is public by design through only where it is named', () => {
    const config = `export const firebaseConfig = { apiKey: "${googleKey}" };`;
    // No file is named in `PUBLIC_KEY_FILES` here, so the key is a finding.
    expect(scanText('apps/client/src/firebase.ts', config)).toHaveLength(1);
    // The built game may hold the keys read from the named files, and no other.
    const publicKeys = new Set(publicKeysIn(config));
    expect([...publicKeys]).toEqual([googleKey]);
    const bundle = `a("${googleKey}");b("${otherGoogleKey}");`;
    const findings = scanText('dist/app.js', bundle, { secretsOnly: true, publicKeys });
    expect(findings).toHaveLength(1);
    expect(findings[0]?.sample.startsWith(otherGoogleKey.slice(0, 8))).toBe(true);
    // A client secret is never public, whatever set it is in.
    expect(
      scanText('dist/app.js', clientSecret, { publicKeys: new Set([clientSecret]) }),
    ).toHaveLength(1);
  });

  it('knows by its name a file that is where keys are kept', () => {
    for (const file of [
      '.env',
      '.env.local',
      'apps/server/.env.production',
      'apps/server/deploy/server.pem',
      'apps/server/tls.key',
      'tools/id_ed25519',
      'apps/server/serviceAccount.json',
      'apps/server/service-account-key.json',
      'shattersky-firebase-adminsdk-ab12c-0123456789.json',
      'firebase-applet-config.json',
      'firebase_applet_config.xml',
      'client_secret_1234.apps.googleusercontent.com.json',
      'apps/server/credentials.json',
    ]) {
      expect(secretFile(file), file).not.toBeNull();
    }
    for (const file of [
      '.env.example',
      'apps/server/.env.template',
      'firebase.json',
      '.firebaserc',
      'firestore.rules',
      'apps/client/src/input/keyboard.ts',
      'apps/client/src/game/keys.ts',
      'apps/server/src/accounts.ts',
      'apps/server/src/environment.ts',
      'tsconfig.json',
      'package.json',
    ]) {
      expect(secretFile(file), file).toBeNull();
    }
  });

  it('skips lock files and files that are not text', () => {
    expect(isScanned('package-lock.json')).toBe(false);
    expect(isScanned('pnpm-lock.yaml')).toBe(false);
    expect(isScanned('bun.lock')).toBe(false);
    expect(isScanned('apps/client/public/models/units/kindling.glb')).toBe(false);
    expect(isScanned('docs/licences.md')).toBe(true);
    expect(isScanned('apps/client/public/favicon.svg')).toBe(true);
  });
});
