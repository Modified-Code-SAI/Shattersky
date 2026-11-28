/**
 * The account in words that more than one part of the interface uses.
 */
import type { AccountModel } from '../account/account.ts';

/** Where the save is kept, in a few words, for the main menu. */
export function keepingInShort(model: AccountModel): string {
  if (model.keeping === 'account') return 'Saved to your account';
  if (model.keeping === 'saving') return 'Saving to your account';
  if (model.keeping === 'waiting') return 'Saved in this browser, account out of reach';
  return 'Saved in this browser';
}
