// Password rules (unit tested). The server enforces the same minimum (supabase/config.toml
// and the hosted project's Auth settings); this just gives a friendly message first.

export const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 72; // Supabase (bcrypt) ignores anything past 72 bytes.

/** Returns a message for the first problem, or null if the password is OK. */
export function passwordProblem(password: string, confirmation: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (new TextEncoder().encode(password).length > MAX_PASSWORD_LENGTH) return 'That’s too long. Keep it under 72 characters.';
  if (password.trim().length === 0) return 'A password can’t be only spaces.';
  if (password !== confirmation) return 'The two passwords don’t match.';
  return null;
}
