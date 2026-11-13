import { passwordProblem } from '../password';

describe('passwordProblem', () => {
  it('accepts 8+ characters that match', () => {
    expect(passwordProblem('tigers2026', 'tigers2026')).toBeNull();
  });

  it('needs at least 8 characters', () => {
    expect(passwordProblem('short', 'short')).toMatch(/at least 8/);
  });

  it('rejects only spaces', () => {
    expect(passwordProblem('        ', '        ')).toMatch(/only spaces/);
  });

  it('rejects more than 72 bytes', () => {
    const long = 'a'.repeat(73);
    expect(passwordProblem(long, long)).toMatch(/too long/);
  });

  it('needs the confirmation to match', () => {
    expect(passwordProblem('tigers2026', 'tigers2025')).toMatch(/don’t match/);
  });
});
