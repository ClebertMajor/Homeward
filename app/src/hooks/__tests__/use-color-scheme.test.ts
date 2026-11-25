import { schemeForTime, skyProgress } from '../use-color-scheme';

const at = (h: number, m = 0) => new Date(2026, 10, 24, h, m);

describe('schemeForTime', () => {
  it('is light during the day', () => {
    expect(schemeForTime(at(7))).toBe('light');
    expect(schemeForTime(at(12, 30))).toBe('light');
    expect(schemeForTime(at(18, 59))).toBe('light');
  });

  it('is dark at night', () => {
    expect(schemeForTime(at(19))).toBe('dark');
    expect(schemeForTime(at(23, 45))).toBe('dark');
    expect(schemeForTime(at(0))).toBe('dark');
    expect(schemeForTime(at(6, 59))).toBe('dark');
  });
});

describe('skyProgress', () => {
  it('runs 0 → 1 across the day', () => {
    expect(skyProgress(at(7))).toBe(0);
    expect(skyProgress(at(13))).toBeCloseTo(0.5);
    expect(skyProgress(at(18, 59))).toBeGreaterThan(0.99);
  });

  it('runs 0 → 1 across the night, through midnight', () => {
    expect(skyProgress(at(19))).toBe(0);
    expect(skyProgress(at(1))).toBeCloseTo(0.5);
    expect(skyProgress(at(6, 59))).toBeGreaterThan(0.99);
  });
});
