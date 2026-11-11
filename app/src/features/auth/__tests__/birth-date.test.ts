import { formatBirthDateInput, parseBirthDate } from '../birth-date';

describe('parseBirthDate', () => {
  it('parses MM/DD/YYYY to ISO', () => {
    expect(parseBirthDate('04/12/2003')).toBe('2003-04-12');
    expect(parseBirthDate('4/2/2003')).toBe('2003-04-02');
  });

  it('accepts - and . separators and surrounding spaces', () => {
    expect(parseBirthDate(' 04-12-2003 ')).toBe('2003-04-12');
    expect(parseBirthDate('04.12.2003')).toBe('2003-04-12');
  });

  it('rejects impossible dates instead of rolling them over', () => {
    expect(parseBirthDate('02/31/2003')).toBeNull();
    expect(parseBirthDate('13/01/2003')).toBeNull();
    expect(parseBirthDate('00/10/2003')).toBeNull();
  });

  it('accepts Feb 29 only in leap years', () => {
    expect(parseBirthDate('02/29/2004')).toBe('2004-02-29');
    expect(parseBirthDate('02/29/2003')).toBeNull();
  });

  it('rejects future dates, very old dates, and junk', () => {
    const next = new Date();
    next.setFullYear(next.getFullYear() + 1);
    expect(parseBirthDate(`01/01/${next.getFullYear()}`)).toBeNull();
    expect(parseBirthDate('01/01/1899')).toBeNull();
    expect(parseBirthDate('')).toBeNull();
    expect(parseBirthDate('2003-04-12')).toBeNull();
    expect(parseBirthDate('April 12 2003')).toBeNull();
  });
});

describe('formatBirthDateInput', () => {
  it('inserts slashes as digits are typed', () => {
    expect(formatBirthDateInput('0')).toBe('0');
    expect(formatBirthDateInput('041')).toBe('04/1');
    expect(formatBirthDateInput('04122')).toBe('04/12/2');
    expect(formatBirthDateInput('04122003')).toBe('04/12/2003');
  });

  it('ignores non-digits and caps at 8 digits', () => {
    expect(formatBirthDateInput('04/12/2003')).toBe('04/12/2003');
    expect(formatBirthDateInput('041220039')).toBe('04/12/2003');
  });
});
