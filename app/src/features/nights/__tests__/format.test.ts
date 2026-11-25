import {
  codeHint,
  displayInviteCode,
  isManager,
  nightActions,
  normalizeInviteCode,
  peopleCountLabel,
  personActions,
  roleLabel,
  shareMessage,
  spokenInviteCode,
} from '../format';

describe('invite codes', () => {
  it('normalizes what people type', () => {
    expect(normalizeInviteCode(' abcd-efgh ')).toBe('ABCDEFGH');
    expect(normalizeInviteCode('ab cd ef gh')).toBe('ABCDEFGH');
  });

  it('displays and speaks codes clearly', () => {
    expect(displayInviteCode('ABCDEFGH')).toBe('ABCD EFGH');
    expect(displayInviteCode('ABC')).toBe('ABC');
    expect(spokenInviteCode('AB2')).toBe('A B 2');
  });

  it('builds a share message with the code', () => {
    expect(shareMessage('Homeward', 'Friday', 'ABCDEFGH')).toContain('ABCD EFGH');
    expect(shareMessage('Homeward', 'Friday', 'ABCDEFGH')).toContain('Friday');
  });
});

describe('roles', () => {
  it('labels roles', () => {
    expect(roleLabel('host')).toBe('Host');
    expect(roleLabel('cohost')).toBe('Co-host');
    expect(roleLabel('member')).toBe('Member');
  });

  it('treats hosts and co-hosts as managers', () => {
    expect(isManager('host')).toBe(true);
    expect(isManager('cohost')).toBe(true);
    expect(isManager('member')).toBe(false);
    expect(isManager(null)).toBe(false);
  });

  it('explains what your code does', () => {
    expect(codeHint('host')).toMatch(/right away/);
    expect(codeHint('member')).toMatch(/host approves/);
  });

  it('counts people', () => {
    expect(peopleCountLabel(1)).toBe('1 person');
    expect(peopleCountLabel(3)).toBe('3 people');
  });
});

describe('nightActions (mirrors server rules)', () => {
  it('lets anyone in a planned night start it, invite, or bow out', () => {
    expect(nightActions('scheduled', 'member')).toMatchObject({ canStart: true, canInvite: true, canLeave: true });
    expect(nightActions('scheduled', null)).toMatchObject({ canStart: false, canInvite: false, canLeave: false });
  });

  it('only lets managers end, cancel, and review', () => {
    expect(nightActions('active', 'member')).toMatchObject({ canEnd: false, canReview: false });
    expect(nightActions('active', 'cohost')).toMatchObject({ canEnd: true, canReview: true });
    expect(nightActions('scheduled', 'host')).toMatchObject({ canCancel: true, canEnd: false });
    expect(nightActions('active', 'host').canCancel).toBe(false);
  });

  it('allows nothing once a night is over', () => {
    expect(nightActions('ended', 'host')).toEqual({
      canStart: false,
      canLeave: false,
      canInvite: false,
      canReview: false,
      canEnd: false,
      canCancel: false,
    });
  });
});

describe('personActions (mirrors server rules)', () => {
  it('lets the host promote, demote, and remove anyone else', () => {
    expect(personActions('host', 'member', false)).toEqual({ canMakeCohost: true, canMakeMember: false, canRemove: true });
    expect(personActions('host', 'cohost', false)).toEqual({ canMakeCohost: false, canMakeMember: true, canRemove: true });
  });

  it('lets co-hosts remove members only', () => {
    expect(personActions('cohost', 'member', false).canRemove).toBe(true);
    expect(personActions('cohost', 'cohost', false).canRemove).toBe(false);
    expect(personActions('cohost', 'host', false).canRemove).toBe(false);
    expect(personActions('cohost', 'member', false).canMakeCohost).toBe(false);
  });

  it('gives members and yourself no powers over people', () => {
    expect(personActions('member', 'member', false).canRemove).toBe(false);
    expect(personActions('host', 'host', true).canRemove).toBe(false);
  });
});
