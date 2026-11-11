import type { Api } from './api';
import { supabaseApi } from './supabase-api';

export type * from './api';
export { ApiError, toApiError } from './errors';

// Swap this for a fake in tests.
export const api: Api = supabaseApi;
