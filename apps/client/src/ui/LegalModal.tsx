/**
 * Privacy Policy, Terms of Service, and Account Data Controls modal.
 */
import { Modal } from './Menus.tsx';

export function LegalModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Privacy & Terms" testid="legal" wide onClose={onClose}>
      <div class="scroll legal-copy">
        <h3>Privacy Policy</h3>
        <p>
          Shattersky is built to keep your data minimal. When you play without signing in, your
          Warden name, blueprints, campaign stars, mastery progress, replays, and settings stay
          exclusively in your browser&apos;s local storage.
        </p>
        <p>
          When you sign in with Google, Firebase Authentication verifies your account ID and Cloud
          Firestore stores your Warden save, server-authoritative match standings, and any Community
          Stronghold you explicitly choose to publish. We never sell personal data, run third-party
          ad trackers, or store your email address in public game documents.
        </p>
        <h3>Your Data Rights</h3>
        <p>
          You can export a copy of your local save or delete your account save and published
          Community Stronghold at any time from the <strong>Account</strong> window on the main
          menu.
        </p>
        <h3>Terms of Play</h3>
        <ul>
          <li>Play fair: tampering with match messages, clients, or rankings is not allowed.</li>
          <li>
            Keep public Warden names and Stronghold titles welcoming and free of harassment or hate
            speech.
          </li>
          <li>
            Shattersky is provided as-is during active development; balance numbers and online
            seasons may evolve over time.
          </li>
        </ul>
        <div class="row">
          <button type="button" class="primary" onClick={onClose} data-testid="legal-close">
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}
