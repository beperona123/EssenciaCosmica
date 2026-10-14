import { findBannedPhrases } from './findBannedPhrases';
import { BANNED_PHRASES } from './bannedPhrases';
import type { BannedPhrase } from './brandVoice.types';

const entry = (phrase: string): BannedPhrase => ({
  phrase,
  category: 'mystical_cliche',
  reason: 'test',
  source: 'test',
});

describe('findBannedPhrases', () => {
  it('returns no matches for clean copy', () => {
    expect(findBannedPhrases('Seu pedido foi enviado.', [entry('jornada')])).toEqual([]);
  });

  it('reports the matched entry', () => {
    const list = [entry('jornada')];
    expect(findBannedPhrases('Sua jornada começa aqui.', list)).toEqual([list[0]]);
  });

  it('ignores case', () => {
    expect(findBannedPhrases('JORNADA', [entry('jornada')])).toHaveLength(1);
  });

  it('ignores accents on either side', () => {
    expect(findBannedPhrases('Nossos oraculos revelam', [entry('oráculos revelam')])).toHaveLength(1);
    expect(findBannedPhrases('Nossos ORÁCULOS revelam', [entry('oraculos revelam')])).toHaveLength(1);
  });

  it('matches on word boundaries only', () => {
    expect(findBannedPhrases('O portal está aberto.', [entry('portais')])).toEqual([]);
    expect(findBannedPhrases('Jornadas', [entry('jornada')])).toEqual([]);
  });

  it('treats punctuation and hyphens as boundaries', () => {
    expect(findBannedPhrases('— jornada, enfim.', [entry('jornada')])).toHaveLength(1);
    expect(findBannedPhrases('pós-jornada', [entry('jornada')])).toHaveLength(1);
  });

  it('matches multi-word phrases across any whitespace, including line breaks', () => {
    expect(findBannedPhrases('Que os 5 elementos\n  guiem os seus passos', [entry('que os 5 elementos guiem')])).toHaveLength(1);
  });

  it('does not match a multi-word phrase whose words are apart', () => {
    expect(findBannedPhrases('Os oráculos não revelam', [entry('oráculos revelam')])).toEqual([]);
  });

  it('reports each matching entry once, in list order', () => {
    const list = [entry('jornada'), entry('portais')];
    expect(findBannedPhrases('portais, jornada e outra jornada', list)).toEqual(list);
  });

  it('checks the shipped list by default', () => {
    expect(findBannedPhrases('Que os 5 elementos guiem os seus passos.').map(m => m.phrase)).toContain('que os 5 elementos guiem');
  });
});

describe('BANNED_PHRASES', () => {
  it('includes the four clichés the owner named', () => {
    const phrases = BANNED_PHRASES.map(p => p.phrase);
    expect(phrases).toEqual(expect.arrayContaining(['que os 5 elementos guiem', 'oráculos revelam', 'jornada', 'portais']));
  });

  it('has no duplicate phrases once case and accents are ignored', () => {
    const keys = BANNED_PHRASES.map(p => p.phrase.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase());
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('flags anxiety only as a treatment claim (home page copy uses the word legitimately)', () => {
    expect(findBannedPhrases('sem a ansiedade de ficar sem o seu produto favorito')).toEqual([]);
    expect(findBannedPhrases('Um blend para ansiedade.').map(m => m.phrase)).toEqual(['para ansiedade']);
  });

  it('gives every entry a reason and a source', () => {
    for (const p of BANNED_PHRASES) {
      expect(p.reason.trim()).not.toBe('');
      expect(p.source.trim()).not.toBe('');
    }
  });
});
