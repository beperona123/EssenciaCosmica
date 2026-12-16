/**
 * - `ai_tell`: palavras e expressões que deixam o português com cara de texto gerado por IA.
 * - `adapted_pattern`: padrões de humanizer/stop-slop adaptados para português.
 * - `mystical_cliche`: clichês esotéricos genéricos evitados pela marca.
 * - `institutional`: jargão corporativo e exagero comercial rejeitados pela marca.
 * - `promise_claim`: promessas de cura, saúde ou ganho material (ANVISA proíbe alegação terapêutica em cosméticos).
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
