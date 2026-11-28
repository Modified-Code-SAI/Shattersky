import { describe, expect, it } from 'vitest';
import { trustsWebGpu } from './gpu.ts';

const CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';
const EDGE = `${CHROME} Edg/142.0.0.0`;
const HEADLESS_CHROME =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/142.0.0.0 Safari/537.36';
const FIREFOX =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:145.0) Gecko/20100101 Firefox/145.0';
const SAFARI =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
const CHROME_ON_IPAD =
  'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/142.0.0.0 Mobile/15E148 Safari/604.1';

const FIREFOX_ON_IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/145.0 Mobile/15E148 Safari/605.1.15';

describe('which browsers draw with WebGPU', () => {
  it('trusts Chrome, Edge and the build server’s Chrome', () => {
    expect(trustsWebGpu(CHROME)).toBe(true);
    expect(trustsWebGpu(EDGE)).toBe(true);
    expect(trustsWebGpu(HEADLESS_CHROME)).toBe(true);
  });

  it('trusts Firefox', () => {
    expect(trustsWebGpu(FIREFOX)).toBe(true);
  });

  it('gives Safari WebGL 2', () => {
    expect(trustsWebGpu(SAFARI)).toBe(false);
  });

  it('knows that any browser on an iPad or iPhone is Safari underneath', () => {
    expect(trustsWebGpu(CHROME_ON_IPAD)).toBe(false);
    expect(trustsWebGpu(FIREFOX_ON_IPHONE)).toBe(false);
  });

  it('leaves a browser it cannot name to find out for itself', () => {
    expect(trustsWebGpu('')).toBe(true);
  });
});
