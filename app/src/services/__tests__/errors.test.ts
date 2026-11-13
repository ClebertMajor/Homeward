import { ApiError, toApiError } from '../errors';

describe('toApiError', () => {
  it('maps server message keys to friendly copy', () => {
    const e = toApiError({ message: 'night_full' });
    expect(e).toBeInstanceOf(ApiError);
    expect(e.code).toBe('night_full');
    expect(e.message).toMatch(/full/i);
  });

  it('treats a wrong or expired code as bad_code', () => {
    expect(toApiError({ code: 'otp_expired', message: 'x' }).code).toBe('bad_code');
    expect(toApiError({ message: 'Token has expired or is invalid' }).code).toBe('bad_code');
  });

  it('treats rate limits as rate_limited', () => {
    expect(toApiError({ code: 'over_email_send_rate_limit', message: 'x' }).code).toBe('rate_limited');
    expect(toApiError({ status: 429, message: 'x' }).code).toBe('rate_limited');
  });

  it('only says "offline" when there was no response at all', () => {
    expect(toApiError({ name: 'AuthRetryableFetchError', message: 'Failed', status: 0 }).code).toBe('offline');
    expect(toApiError({ message: 'Network request failed' }).code).toBe('offline');
    // A 500 from the server is not the user's connection.
    expect(toApiError({ name: 'AuthRetryableFetchError', message: 'boom', status: 500 }).code).toBe('server');
  });

  it('recognizes email sending failures', () => {
    expect(toApiError({ message: 'Error sending confirmation email', status: 500 }).code).toBe('email_failed');
  });

  it('never leaks raw server text for unknown errors', () => {
    const e = toApiError({ message: 'duplicate key value violates unique constraint "x"' });
    expect(e.code).toBe('unknown');
    expect(e.message).not.toMatch(/duplicate key/);
  });

  it('handles non-objects and passes ApiErrors through', () => {
    expect(toApiError('oops').code).toBe('unknown');
    const original = new ApiError('group_full', 'full');
    expect(toApiError(original)).toBe(original);
  });
});
