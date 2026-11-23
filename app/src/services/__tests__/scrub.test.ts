import { scrubText, scrubUrl, scrubValue } from '../scrub';

describe('scrubText', () => {
  it.each([
    ['at 30.412345, -91.180123', 'at [redacted], [redacted]'],
    ['call (225) 555-0123 now', 'call [redacted] now'],
    ['sent to +12255550123', 'sent to [redacted]'],
    ['225.555.0123', '[redacted]'],
    ['from sam@lsu.edu', 'from [redacted]'],
    ['open /track/abc123XYZ?x=1', 'open /track/[redacted]?x=1'],
  ])('redacts %s', (input, expected) => {
    expect(scrubText(input)).toBe(expected);
  });

  it('keeps ordinary text', () => {
    expect(scrubText('Network request failed after 2.5s')).toBe('Network request failed after 2.5s');
  });
});

describe('scrubUrl', () => {
  it('drops query strings and fragments', () => {
    expect(scrubUrl('https://x.supabase.co/rest/v1/profiles?id=eq.123&phone=eq.2255550123#a')).toBe(
      'https://x.supabase.co/rest/v1/profiles',
    );
  });
});

describe('scrubValue', () => {
  it('redacts sensitive keys at any depth and scrubs strings', () => {
    const input = {
      message: 'failed for 225-555-0123',
      data: { url: 'https://x.co/a?b=c', status_code: 500, coords: { latitude: 30.41, longitude: -91.18 } },
      list: [{ phone: '+12255550123' }, { body: 'help' }],
      level: 'error',
    };
    expect(scrubValue(input)).toEqual({
      message: 'failed for [redacted]',
      data: { url: 'https://x.co/a', status_code: 500, coords: '[redacted]' },
      list: [{ phone: '[redacted]' }, { body: '[redacted]' }],
      level: 'error',
    });
  });

  it('does not change the original', () => {
    const input = { phone: '1' };
    scrubValue(input);
    expect(input.phone).toBe('1');
  });

  it('stops at deep nesting', () => {
    type Nest = { next?: Nest };
    const root: Nest = {};
    let node = root;
    for (let i = 0; i < 20; i++) node = node.next = {};
    expect(JSON.stringify(scrubValue(root))).toContain('[redacted]');
  });
});
