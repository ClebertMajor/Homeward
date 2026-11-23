// Privacy scrubbing for crash reports (CLAUDE.md: no precise location in logs/analytics).
// Pure functions so they can be unit tested without the Sentry SDK.

const REDACTED = '[redacted]';

/** Keys whose values never leave the phone, wherever they appear in an event. */
const SENSITIVE_KEY =
  /^(lat|lng|lon|latitude|longitude|coords?|coordinates|location|accuracy|altitude|heading|speed|phone|phone_number|e164|email|password|token|access_token|refresh_token|birth_date|address|body)$/i;

const PATTERNS: [RegExp, string][] = [
  // SOS tracking links: /track/<token>
  [/\/track\/[^\s/?#"']+/gi, `/track/${REDACTED}`],
  // Emails
  [/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, REDACTED],
  // Phone numbers: +12255550123, (225) 555-0123, 225-555-0123, 225.555.0123
  [/(?:\+?\b1[\s.-]?(?:\(\d{3}\)|\d{3})|\(\d{3}\)|\b\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/g, REDACTED],
  // Coordinates: decimal numbers with 4+ decimal places (about 10 m precision or better)
  [/-?\b\d{1,3}\.\d{4,}\b/g, REDACTED],
];

/** Redacts emails, phone numbers, coordinates and tracking tokens inside free text. */
export function scrubText(text: string): string {
  return PATTERNS.reduce((out, [re, sub]) => out.replace(re, sub), text);
}

/** Drops the query string and fragment (PostgREST filters carry ids and values). */
export function scrubUrl(url: string): string {
  return scrubText(url.split(/[?#]/)[0] ?? url);
}

/**
 * Deep-copies a value, redacting sensitive keys and scrubbing every string.
 * Depth-limited so a cyclic or huge object can't hang the app while it's crashing.
 */
export function scrubValue<T>(value: T, depth = 0): T {
  if (typeof value === 'string') return scrubText(value) as T;
  if (value === null || typeof value !== 'object') return value;
  if (depth > 8) return REDACTED as T;
  if (Array.isArray(value)) return value.map((v) => scrubValue(v, depth + 1)) as T;
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY.test(key) && v !== null && v !== undefined) out[key] = REDACTED;
    else if ((key === 'url' || key === 'to' || key === 'from') && typeof v === 'string') out[key] = scrubUrl(v);
    else out[key] = scrubValue(v, depth + 1);
  }
  return out as T;
}
