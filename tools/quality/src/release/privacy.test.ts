import { describe, expect, it } from 'vitest';
import { isScanned, scanText } from './privacy.ts';

// The examples are put together from pieces, so that this file does not itself
// hold anything the scan would report.
const at = '@';
const address = `someone.real${at}mailbox.net`;
const windowsPath = ['C:', 'Users', 'somebody', 'Documents'].join('\\');
const homePath = ['', 'home', 'somebody', 'work'].join('/');
const keyHeader = `-----BEGIN ${'PRIVATE'} KEY-----`;
const token = `ghp_${'a1B2c3D4e5'.repeat(4)}`;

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

  it('skips lock files and files that are not text', () => {
    expect(isScanned('pnpm-lock.yaml')).toBe(false);
    expect(isScanned('apps/client/public/models/units/kindling.glb')).toBe(false);
    expect(isScanned('docs/licences.md')).toBe(true);
    expect(isScanned('apps/client/public/favicon.svg')).toBe(true);
  });
});
