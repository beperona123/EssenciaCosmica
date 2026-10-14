import { BANNED_PHRASES } from './bannedPhrases';
import type { BannedPhrase } from './brandVoice.types';

const foldText = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const toPattern = (phrase: string): RegExp => {
  const words = foldText(phrase).trim().split(/\s+/).map(escapeRegExp);
  return new RegExp(`(?<![\\p{L}\\p{N}])${words.join('\\s+')}(?![\\p{L}\\p{N}])`, 'u');
};

const patternCache = new Map<string, RegExp>();

const patternFor = (phrase: string): RegExp => {
  let pattern = patternCache.get(phrase);
  if (!pattern) {
    pattern = toPattern(phrase);
    patternCache.set(phrase, pattern);
  }
  return pattern;
};

/**
 * Returns the entries of `list` that occur in `text`, in list order, each at most once.
 * Case and accents are ignored on both sides; a phrase matches only as whole words, and the
 * words of a multi-word phrase may be separated by any whitespace.
 */
export function findBannedPhrases(text: string, list: readonly BannedPhrase[] = BANNED_PHRASES): BannedPhrase[] {
  const folded = foldText(text);
  return list.filter(entry => patternFor(entry.phrase).test(folded));
}
