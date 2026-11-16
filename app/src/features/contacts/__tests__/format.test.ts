import { toTrackingInfo } from '@/services/supabase-api';

import { displayPhone, normalizeUsPhone } from '../format';

jest.mock('@/services/supabase', () => ({ supabase: {} }));

describe('US phone numbers', () => {
  it('accepts the usual ways people type them', () => {
    expect(normalizeUsPhone('(225) 555-0123')).toBe('+12255550123');
    expect(normalizeUsPhone('225.555.0123')).toBe('+12255550123');
    expect(normalizeUsPhone('+1 225 555 0123')).toBe('+12255550123');
    expect(normalizeUsPhone('12255550123')).toBe('+12255550123');
  });

  it('rejects numbers that can’t be US mobile numbers', () => {
    expect(normalizeUsPhone('555-0123')).toBeNull();
    expect(normalizeUsPhone('(125) 555-0123')).toBeNull();
    expect(normalizeUsPhone('(225) 155-0123')).toBeNull();
    expect(normalizeUsPhone('+44 20 7946 0958')).toBeNull();
    expect(normalizeUsPhone('')).toBeNull();
  });

  it('displays them the US way', () => {
    expect(displayPhone('+12255550123')).toBe('(225) 555-0123');
  });
});

describe('tracking link data', () => {
  it('reads a live SOS', () => {
    const info = toTrackingInfo({
      name: 'Clay',
      status: 'active',
      sentAt: '2026-11-18T04:02:00Z',
      resolvedAt: null,
      location: { latitude: 30.41, longitude: -91.18, accuracyM: 12, recordedAt: '2026-11-18T04:03:00Z' },
      batteryLevel: 0.4,
      responses: [{ name: 'Ana', response: 'on_my_way', at: '2026-11-18T04:04:00Z' }],
    });
    expect(info?.location?.latitude).toBe(30.41);
    expect(info?.responses).toEqual([{ name: 'Ana', response: 'on_my_way', at: '2026-11-18T04:04:00Z' }]);
  });

  it('treats unknown or odd data as no link', () => {
    expect(toTrackingInfo(null)).toBeNull();
    expect(toTrackingInfo('nope')).toBeNull();
    expect(toTrackingInfo({ name: 3 })).toBeNull();
  });

  it('drops bad parts instead of trusting them', () => {
    const info = toTrackingInfo({
      name: 'Clay',
      status: 'weird',
      sentAt: '2026-11-18T04:02:00Z',
      location: { latitude: '30' },
      responses: [{ name: 'Ana', response: 'hack', at: 'x' }, 'junk'],
    });
    expect(info?.status).toBe('closed');
    expect(info?.location).toBeNull();
    expect(info?.responses).toEqual([]);
  });
});
