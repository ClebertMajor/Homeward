import {
  canManageInvites,
  displayInviteCode,
  expiresLabel,
  memberActions,
  memberCountLabel,
  normalizeInviteCode,
  spokenInviteCode,
} from '../format';

describe('invite codes', () => {
  it('normalizes what people type or paste', () => {
    expect(normalizeInviteCode(' abcd efgh ')).toBe('ABCDEFGH');
    expect(normalizeInviteCode('ABCD-EFGH')).toBe('ABCDEFGH');
  });

  it('displays 8-char codes in two halves', () => {
    expect(displayInviteCode('ABCDEFGH')).toBe('ABCD EFGH');
    expect(displayInviteCode('ABC')).toBe('ABC');
  });

  it('round-trips: a shared (displayed) code joins correctly', () => {
    expect(normalizeInviteCode(displayInviteCode('K7MPQ2XZ'))).toBe('K7MPQ2XZ');
  });

  it('spells codes out for VoiceOver', () => {
    expect(spokenInviteCode('AB2')).toBe('A B 2');
  });
});

describe('expiresLabel', () => {
  const now = new Date('2026-11-11T12:00:00Z');
  const at = (hours: number) => new Date(now.getTime() + hours * 3_600_000).toISOString();

  it('describes time left', () => {
    expect(expiresLabel(at(-1), now)).toBe('Expired');
    expect(expiresLabel(at(5), now)).toBe('Expires today');
    expect(expiresLabel(at(30), now)).toBe('Expires tomorrow');
    expect(expiresLabel(at(24 * 7 - 1), now)).toBe('Expires in 6 days');
  });
});

describe('memberActions (mirrors server rules)', () => {
  it('nobody can act on themselves', () => {
    expect(memberActions('owner', 'owner', true)).toEqual({ canChangeRole: false, canRemove: false });
  });

  it('owner can change roles and remove anyone else', () => {
    expect(memberActions('owner', 'admin', false)).toEqual({ canChangeRole: true, canRemove: true });
    expect(memberActions('owner', 'member', false)).toEqual({ canChangeRole: true, canRemove: true });
  });

  it('admin can remove regular members only, and never change roles', () => {
    expect(memberActions('admin', 'member', false)).toEqual({ canChangeRole: false, canRemove: true });
    expect(memberActions('admin', 'admin', false)).toEqual({ canChangeRole: false, canRemove: false });
    expect(memberActions('admin', 'owner', false)).toEqual({ canChangeRole: false, canRemove: false });
  });

  it('members can do nothing to others', () => {
    expect(memberActions('member', 'member', false)).toEqual({ canChangeRole: false, canRemove: false });
  });

  it('only owners and admins manage invites', () => {
    expect([canManageInvites('owner'), canManageInvites('admin'), canManageInvites('member')]).toEqual([true, true, false]);
  });
});

describe('memberCountLabel', () => {
  it('pluralizes', () => {
    expect(memberCountLabel(1)).toBe('1 person');
    expect(memberCountLabel(4)).toBe('4 people');
  });
});
