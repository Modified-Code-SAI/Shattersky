import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const uiRoot = path.join(repoRoot, 'apps/client/src/ui');

const OS_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u26A0\u26A1\u2600\u2604]/u;

describe('UI craft invariants (Zero-Emoji Law & Sunlit Sky-Atlas)', () => {
  it('contains zero OS emojis across all UI tsx components', () => {
    const offenders: string[] = [];
    for (const entry of fs.readdirSync(uiRoot, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.tsx')) continue;
      const content = fs.readFileSync(path.join(uiRoot, entry.name), 'utf8');
      if (OS_EMOJI_RE.test(content)) offenders.push(entry.name);
    }
    expect(offenders).toEqual([]);
  });

  it('keeps sky-atlas.css free of pure #000000 and #ffffff literals', () => {
    const raw = fs.readFileSync(path.join(uiRoot, 'sky-atlas.css'), 'utf8');
    const css = raw.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).not.toMatch(/#(?:000000|ffffff|000|fff)\b/i);
  });
});
