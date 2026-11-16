// SOS outbox: an SOS is saved on the phone first, then sent, and retried with the same id
// until the server has it (no signal, server hiccup, app restarted). The server ignores
// repeats of the same id, so nobody is told twice.
//
// Saved in localStorage (expo-sqlite, already used for the sign-in session) so a queued SOS
// survives the app being closed; it's sent again on the next launch.
import type { SosApi, SosSend } from '@/services';
import { toApiError } from '@/services/errors';

const KEY = 'homeward.sos.outbox';
/** Retry delays while the app is open: 2s, 4s, 8s, 15s, then every 30s. */
const BACKOFF_MS = [2_000, 4_000, 8_000, 15_000, 30_000];
/** The server's answer won't change for these; stop retrying. */
const PERMANENT = new Set(['not_in_night', 'not_allowed', 'invalid_sos', 'not_authenticated']);
/** Older than this, it's not useful to send any more (the server refuses past a day). */
const MAX_AGE_MS = 6 * 60 * 60_000;

type Stored = {
  id: string;
  sessionId: string;
  triggeredAt: string;
  fix: { latitude: number; longitude: number; accuracyM: number; recordedAt: string } | null;
  batteryLevel: number | null;
};

export type KeyValueStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export type OutboxEvent =
  | { type: 'sent'; localId: string; sosId: string }
  | { type: 'failed'; localId: string; code: string; message: string };

type Timers = {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
  now: () => number;
};

const realTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  now: () => Date.now(),
};

function toStored(s: SosSend): Stored {
  return {
    id: s.id,
    sessionId: s.sessionId,
    triggeredAt: s.triggeredAt.toISOString(),
    fix: s.fix ? { ...s.fix, recordedAt: s.fix.recordedAt.toISOString() } : null,
    batteryLevel: s.batteryLevel,
  };
}

function fromStored(s: Stored): SosSend {
  return {
    id: s.id,
    sessionId: s.sessionId,
    triggeredAt: new Date(s.triggeredAt),
    fix: s.fix ? { ...s.fix, recordedAt: new Date(s.fix.recordedAt) } : null,
    batteryLevel: s.batteryLevel,
  };
}

function isStored(v: unknown): v is Stored {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return typeof o.id === 'string' && typeof o.sessionId === 'string' && typeof o.triggeredAt === 'string';
}

export class SosOutbox {
  private attempt = 0;
  private timer: unknown = null;
  private flushing = false;
  /** Something was added mid-flush: go again right after. */
  private rerun = false;
  private listeners = new Set<(e: OutboxEvent) => void>();
  /** The queue itself. Storage is only a copy so it survives the app closing. */
  private items: Stored[];

  constructor(
    private readonly api: Pick<SosApi, 'send'>,
    private readonly storage: KeyValueStorage,
    private readonly timers: Timers = realTimers,
  ) {
    this.items = this.load();
  }

  subscribe(listener: (e: OutboxEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** SOS alerts still waiting to reach the server. */
  pending(): SosSend[] {
    return this.read().map(fromStored);
  }

  /** Saves the SOS, then sends it. Resolves once the first attempt is done. */
  async add(sos: SosSend): Promise<void> {
    this.write([...this.read().filter((s) => s.id !== sos.id), toStored(sos)]);
    this.attempt = 0;
    await this.flush();
  }

  /** Sends everything waiting. Safe to call any time (app start, back online). */
  async flush(): Promise<void> {
    if (this.flushing) {
      this.rerun = true;
      return;
    }
    this.flushing = true;
    this.rerun = false;
    this.clearTimer();
    let retry = false;
    try {
      for (const stored of this.read()) {
        if (this.timers.now() - new Date(stored.triggeredAt).getTime() > MAX_AGE_MS) {
          this.remove(stored.id);
          this.emit({ type: 'failed', localId: stored.id, code: 'too_old', message: 'This SOS is too old to send.' });
          continue;
        }
        try {
          const sosId = await this.api.send(fromStored(stored));
          this.remove(stored.id);
          this.emit({ type: 'sent', localId: stored.id, sosId });
        } catch (e) {
          const err = toApiError(e);
          if (PERMANENT.has(err.code)) {
            this.remove(stored.id);
            this.emit({ type: 'failed', localId: stored.id, code: err.code, message: err.message });
          } else {
            retry = true; // no signal or a server hiccup: keep it and try again
          }
        }
      }
    } finally {
      this.flushing = false;
    }
    if (this.rerun) {
      await this.flush();
      return;
    }
    if (retry) {
      const delay = BACKOFF_MS[Math.min(this.attempt, BACKOFF_MS.length - 1)] ?? 30_000;
      this.attempt += 1;
      this.timer = this.timers.setTimeout(() => void this.flush(), delay);
    } else {
      this.attempt = 0;
    }
  }

  dispose(): void {
    this.clearTimer();
  }

  private read(): Stored[] {
    return [...this.items];
  }

  private load(): Stored[] {
    try {
      const raw = this.storage.getItem(KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter(isStored) : [];
    } catch {
      return [];
    }
  }

  private write(items: Stored[]): void {
    this.items = items;
    try {
      this.storage.setItem(KEY, JSON.stringify(items));
    } catch {
      // Storage failing must never stop an SOS: the queue in memory is still sent.
    }
  }

  private remove(id: string): void {
    this.write(this.read().filter((s) => s.id !== id));
  }

  private emit(e: OutboxEvent): void {
    for (const l of this.listeners) l(e);
  }

  private clearTimer(): void {
    if (this.timer !== null) this.timers.clearTimeout(this.timer);
    this.timer = null;
  }
}
