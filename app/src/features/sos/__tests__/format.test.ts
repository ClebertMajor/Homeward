import type { SosAlert } from '@/services';

import { batteryLabel, directionsUrl, endedTitle, REPLIES, replyLine, sosAlarmFrom, sosIdFromData, telUrl } from '../format';

const base: SosAlert = {
  id: 's',
  sessionId: 'n',
  userId: 'u',
  displayName: 'Ana',
  status: 'resolved',
  location: null,
  batteryLevel: null,
  createdAt: '',
  resolvedAt: '',
  resolvedBy: 'u',
  responses: [],
  seenBy: [],
};

describe('SOS wording', () => {
  it('says who is calling whom', () => {
    expect(replyLine('Sam', 'calling', true)).toBe('Sam is calling you');
    expect(replyLine('Sam', 'calling', false)).toBe('Sam is calling them');
    expect(replyLine('Sam', 'on_my_way', false)).toBe('Sam is on the way');
    expect(replyLine('Sam', 'called_911', true)).toBe('Sam called 911');
    expect(replyLine('You', 'on_my_way', false)).toBe('You are on the way');
    expect(replyLine('You', 'calling', false)).toBe('You are calling them');
  });

  it('shows battery as a percentage', () => {
    expect(batteryLabel(0.346)).toBe('Battery 35%');
    expect(batteryLabel(null)).toBeNull();
  });

  it('words the ending for you and for others', () => {
    expect(endedTitle(base, false)).toBe('Ana is safe');
    expect(endedTitle(base, true)).toBe('Your SOS is resolved');
    expect(endedTitle({ ...base, status: 'false_alarm' }, false)).toBe('Ana’s SOS was a false alarm');
  });

  it('reads the SOS id from a notification', () => {
    expect(sosIdFromData({ sosId: 'abc', sessionId: 'n' })).toBe('abc');
    expect(sosIdFromData({ sessionId: 'n' })).toBeNull();
    expect(sosIdFromData(null)).toBeNull();
  });

  it('makes phone numbers tappable', () => {
    expect(telUrl('+1 225-578-3231')).toBe('tel:+12255783231');
    expect(telUrl('911')).toBe('tel:911');
  });

  it('offers On my way and Calling them, not Called 911', () => {
    expect(REPLIES).toEqual(['on_my_way', 'calling']);
  });

  it('sounds the in-app alarm for a new SOS or a repeat, nothing else', () => {
    expect(sosAlarmFrom({ title: 'SOS from Ana', body: 'Needs help', data: { kind: 'sos', sosId: 'x' } })).toEqual({
      sosId: 'x',
      title: 'SOS from Ana',
      body: 'Needs help',
    });
    expect(sosAlarmFrom({ title: 'SOS from Ana', data: { kind: 'sos_repeat', sosId: 'x' } })?.sosId).toBe('x');
    expect(sosAlarmFrom({ title: 'Sam is on the way', data: { kind: 'sos_response', sosId: 'x' } })).toBeNull();
    expect(sosAlarmFrom({ title: 'Ana is safe', data: { kind: 'sos_resolved', sosId: 'x' } })).toBeNull();
    expect(sosAlarmFrom({ title: 'SOS', data: { kind: 'sos' } })).toBeNull();
    expect(sosAlarmFrom({ title: 'Time to check in', data: null })).toBeNull();
  });

  it('links to Apple Maps directions', () => {
    expect(directionsUrl(30.4133, -91.18)).toBe('https://maps.apple.com/?daddr=30.413300,-91.180000');
  });
});
