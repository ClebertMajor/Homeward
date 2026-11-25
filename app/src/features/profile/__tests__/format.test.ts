import { AVATAR_COLORS, AVATAR_TONES, bioCharsLeft, BIO_MAX, isAvatarColor, normalizeBio } from '../format';

describe('normalizeBio', () => {
  it('trims and collapses spaces', () => {
    expect(normalizeBio('  Tigerland   tonight  ')).toBe('Tigerland tonight');
  });

  it('treats blank as no bio', () => {
    expect(normalizeBio('')).toBeNull();
    expect(normalizeBio('   \n ')).toBeNull();
  });
});

describe('bioCharsLeft', () => {
  it('counts what will be saved', () => {
    expect(bioCharsLeft('')).toBe(BIO_MAX);
    expect(bioCharsLeft('  hi  ')).toBe(BIO_MAX - 2);
    expect(bioCharsLeft('x'.repeat(90))).toBe(-10);
  });
});

describe('avatar colors', () => {
  it('matches the server list and has a tone for each', () => {
    expect(AVATAR_COLORS).toEqual(['green', 'mint', 'purple', 'amber', 'rose', 'sky', 'tan']);
    for (const c of AVATAR_COLORS) expect(AVATAR_TONES[c]).toBeDefined();
  });

  it('rejects unknown colors', () => {
    expect(isAvatarColor('purple')).toBe(true);
    expect(isAvatarColor('neon')).toBe(false);
    expect(isAvatarColor(null)).toBe(false);
  });
});
