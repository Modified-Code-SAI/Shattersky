/**
 * The engine check page.
 *
 * Chrome, Firefox and Safari each run JavaScript with an engine of their own.
 * The simulation has to give exactly the same results in all three, or players
 * on different browsers would drift apart. This page puts the simulation and
 * the soak in a browser with nothing else, built the same way as the game, so
 * the tests in `browser/engines.spec.ts` can run them there and compare.
 */
import { runDemoReference } from '@shattersky/sim';
import { runSoak, type SoakOptions, type SoakReport } from '../src/soak/soak.ts';

declare global {
  interface Window {
    shatterskyReference?: () => number;
    shatterskySoak?: (options: SoakOptions) => SoakReport;
  }
}

window.shatterskyReference = runDemoReference;
window.shatterskySoak = runSoak;

const status = document.querySelector('#status');
if (status !== null) status.textContent = 'Ready';
