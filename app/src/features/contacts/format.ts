// Emergency contact helpers: US phone numbers and status wording.
import type { ContactStatus, EmergencyContact } from '@/services';

/**
 * "(225) 555-0123", "225.555.0123", "+1 225 555 0123" -> "+12255550123".
 * Null if it isn't a valid US number (area code and exchange can't start with 0 or 1).
 */
export function normalizeUsPhone(input: string): string | null {
  let digits = input.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(digits)) return null;
  return `+1${digits}`;
}

/** "+12255550123" -> "(225) 555-0123". */
export function displayPhone(e164: string): string {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164;
}

export function statusLabel(status: ContactStatus): string {
  switch (status) {
    case 'confirmed':
      return 'Confirmed';
    case 'pending':
      return 'Waiting for YES';
    case 'opted_out':
      return 'Opted out';
  }
}

/** One line under a contact's name. */
export function statusDetail(contact: EmergencyContact): string {
  switch (contact.status) {
    case 'confirmed':
      return 'Gets a text with your location if you send an SOS.';
    case 'pending':
      return 'They need to reply YES before they get anything.';
    case 'opted_out':
      return 'They replied STOP, so they won’t get texts. They can text START to opt back in.';
  }
}

/** A short label for a text in the demo inbox. */
export function messageLabel(kind: string, direction: 'outbound' | 'inbound'): string {
  if (direction === 'inbound') return 'They replied';
  switch (kind) {
    case 'consent':
      return 'Consent request';
    case 'confirmed':
      return 'Confirmed';
    case 'opted_out':
      return 'Opted out';
    case 'opted_in':
      return 'Opted back in';
    case 'help':
      return 'Help';
    case 'sos':
      return 'SOS';
    case 'sos_resolved':
      return 'SOS follow-up';
    case 'check_in_missed':
      return 'Missed check-in';
    default:
      return 'Text';
  }
}
