/**
 * The Warden's own window: their name, whether they are signed in, where
 * their stronghold is kept, and their record.
 */
import type { AccountModel } from '../account/account.ts';
import { RECORD_KEYS, type WardenRecord } from '../account/record.ts';
import { cleanName, NAME_MAX } from '../account/save.ts';
import type { UiActions } from './actions.ts';
import { amount } from './format.ts';
import { Modal } from './Menus.tsx';

const RECORD_LABELS: Record<keyof WardenRecord, string> = {
  matches: 'Matches played',
  won: 'Matches won',
  raids: 'Raids flown',
  sigils: 'Sigils earned',
  destroyed: 'Buildings brought down',
  cleanDefenses: 'Raids turned away',
};

/** Where the save is kept, as a sentence. */
function keepingInWords(model: AccountModel): string {
  if (!model.online) {
    return 'Your name, your stronghold and your record are saved in this browser. Signing in, to have them on every computer you play on, arrives with online play.';
  }
  if (model.keeping === 'account') {
    return 'Your name, your stronghold and your record are saved to your account. Sign in on any computer and they are there.';
  }
  if (model.keeping === 'saving') return 'Saving to your account.';
  if (model.keeping === 'waiting') {
    return 'Saved in this browser. Your account could not be reached, so it does not have your latest changes yet.';
  }
  return 'Your name, your stronghold and your record are saved in this browser only. Sign in to have them on every computer you play on.';
}

export function AccountPanel({ model, actions }: { model: AccountModel; actions: UiActions }) {
  const signedIn = model.signedIn;
  return (
    <Modal title="Your Warden" testid="account">
      <div class="account">
        <label class="field name">
          <span>Name</span>
          <input
            // The window is drawn again many times a second, so the field keeps what is
            // typed in it by itself. A new name from the game makes a new field.
            key={model.name}
            type="text"
            defaultValue={model.name}
            maxLength={NAME_MAX}
            autocomplete="off"
            spellcheck={false}
            // The name is taken when the field is left, and Enter leaves it.
            onBlur={(event) => {
              actions.renameWarden(event.currentTarget.value);
              // A name that was refused goes back to the one the game holds.
              event.currentTarget.value = cleanName(event.currentTarget.value) ?? model.name;
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
            }}
            data-testid="account-name"
          />
        </label>

        {signedIn ? (
          <p data-testid="account-who">
            Signed in{model.signedInAs === null ? '' : ` as ${model.signedInAs}`}.
          </p>
        ) : null}
        <p class="dim" data-testid="account-keeping" data-keeping={model.keeping}>
          {keepingInWords(model)}
        </p>
        <p class="notice" role="status" data-testid="account-notice">
          {model.notice}
        </p>

        {model.hasSetAside ? (
          <button
            type="button"
            onClick={() => actions.bringBackBlueprint()}
            data-testid="account-bring-back"
          >
            Bring back the stronghold this browser held
          </button>
        ) : null}

        <h3>Your record</h3>
        <dl class="record" data-testid="account-record">
          {RECORD_KEYS.map((key) => (
            <div key={key}>
              <dt>{RECORD_LABELS[key]}</dt>
              <dd data-testid={`record-${key}`}>{amount(model.record[key])}</dd>
            </div>
          ))}
        </dl>
        <p class="dim small">Matches you play to the end are counted here.</p>

        <div class="row">
          {model.online && model.keeping === 'waiting' ? (
            <button
              type="button"
              onClick={() => actions.retryAccount()}
              data-testid="account-retry"
            >
              Try again
            </button>
          ) : null}
          {model.online && !signedIn ? (
            <button
              type="button"
              class="primary"
              disabled={model.busy}
              onClick={() => actions.signIn()}
              data-testid="account-sign-in"
            >
              {model.busy ? 'Signing in' : 'Sign in with Google'}
            </button>
          ) : null}
          {signedIn ? (
            <button
              type="button"
              disabled={model.busy}
              onClick={() => actions.signOut()}
              data-testid="account-sign-out"
            >
              Sign out
            </button>
          ) : null}
          <button
            type="button"
            class={model.online && !signedIn ? undefined : 'primary'}
            onClick={() => actions.closePanel()}
            data-testid="close-panel"
          >
            Done
          </button>
        </div>
      </div>
    </Modal>
  );
}
