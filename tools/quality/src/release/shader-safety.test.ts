import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const renderRoot = path.join(repoRoot, 'apps/client/src/render');

function listTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...listTsFiles(full));
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) results.push(full);
  }
  return results;
}

describe('WebGL2 / ANGLE shader portability invariants', () => {
  it('never uses descending numeric smoothstep(hi, lo, x) edges in TSL shaders', () => {
    const violations: string[] = [];
    const regex = /smoothstep\(\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)\s*,/g;
    for (const file of listTsFiles(renderRoot)) {
      const content = fs.readFileSync(file, 'utf8');
      for (const match of content.matchAll(regex)) {
        const edge0 = Number(match[1]);
        const edge1 = Number(match[2]);
        if (edge0 >= edge1) {
          const rel = path.relative(renderRoot, file);
          violations.push(`${rel}: ${match[0]}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('guards every TSL pow(x, y) base against non-positive x via max(..., 1e-5)', () => {
    const violations: string[] = [];
    const stripComments = (src: string): string =>
      src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const regex = /(?<![.\w])pow\(/g;
    for (const file of listTsFiles(renderRoot)) {
      const content = stripComments(fs.readFileSync(file, 'utf8'));
      for (const match of content.matchAll(regex)) {
        const idx = (match.index ?? 0) + match[0].length;
        const tail = content.slice(idx, idx + 80).trimStart();
        if (!tail.startsWith('max(')) {
          const rel = path.relative(renderRoot, file);
          violations.push(`${rel}: pow(${tail.replace(/\s+/g, ' ')})`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
