/**
 * - `ai_tell`: words and phrases that make Portuguese read as machine-written.
 * - `adapted_pattern`: blader/humanizer and stop-slop patterns adapted to Portuguese.
 * - `mystical_cliche`: generic esoteric filler any mystical store could have written.
 * - `institutional`: corporate positioning and sales hype the brand rejects.
 * - `promise_claim`: cure, health or material-result claims (ANVISA forbids therapeutic claims on cosmetics).
 */
export type BannedPhraseCategory =
  | 'ai_tell'
  | 'adapted_pattern'
  | 'mystical_cliche'
  | 'institutional'
  | 'promise_claim';

export interface BannedPhrase {
  phrase: string;
  category: BannedPhraseCategory;
  reason: string;
  source: string;
}
