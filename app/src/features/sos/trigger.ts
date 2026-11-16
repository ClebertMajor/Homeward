// The SOS trigger: hold 2 seconds to arm, then a 5-second window to cancel, then send.
//
// Nothing reaches the server until the cancel window is over, so a cancelled SOS sends
// nothing (see trigger.test.ts). Plain timers, no UI, so it can be tested with fake timers.

export const HOLD_MS = 2_000;
export const CANCEL_MS = 5_000;

export type TriggerPhase =
  | { phase: 'idle' }
  /** Finger down; arms at `armsAt` unless released. */
  | { phase: 'holding'; armsAt: number }
  /** Armed; sends at `sendsAt` unless cancelled. */
  | { phase: 'counting'; sendsAt: number }
  | { phase: 'sent' };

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

export class SosTrigger {
  private state: TriggerPhase = { phase: 'idle' };
  private timer: unknown = null;

  constructor(
    private onSend: () => void,
    private readonly onChange: (state: TriggerPhase) => void = () => undefined,
    private readonly timers: Timers = realTimers,
  ) {}

  /** Swap the send callback (the screen re-rendered); the countdown is unaffected. */
  setOnSend(onSend: () => void): void {
    this.onSend = onSend;
  }

  get current(): TriggerPhase {
    return this.state;
  }

  /** Finger down on the SOS button. */
  press(): void {
    if (this.state.phase !== 'idle') return;
    this.set({ phase: 'holding', armsAt: this.timers.now() + HOLD_MS });
    this.schedule(HOLD_MS, () => this.arm());
  }

  /** Finger up. Before 2 seconds, nothing happens; after, the countdown keeps going. */
  release(): void {
    if (this.state.phase !== 'holding') return;
    this.clear();
    this.set({ phase: 'idle' });
  }

  /** Skips the hold (e.g. VoiceOver's activate action): straight to the cancel window. */
  armNow(): void {
    if (this.state.phase !== 'idle' && this.state.phase !== 'holding') return;
    this.clear();
    this.arm();
  }

  /** Cancel during the hold or the countdown. Returns whether anything was cancelled. */
  cancel(): boolean {
    if (this.state.phase !== 'holding' && this.state.phase !== 'counting') return false;
    this.clear();
    this.set({ phase: 'idle' });
    return true;
  }

  /** Back to idle after a send (e.g. the screen is shown again). */
  reset(): void {
    this.clear();
    this.set({ phase: 'idle' });
  }

  dispose(): void {
    this.clear();
  }

  private arm(): void {
    this.set({ phase: 'counting', sendsAt: this.timers.now() + CANCEL_MS });
    this.schedule(CANCEL_MS, () => this.fire());
  }

  private fire(): void {
    if (this.state.phase !== 'counting') return;
    this.timer = null;
    this.set({ phase: 'sent' });
    this.onSend();
  }

  private schedule(ms: number, fn: () => void): void {
    this.clear();
    this.timer = this.timers.setTimeout(fn, ms);
  }

  private clear(): void {
    if (this.timer !== null) this.timers.clearTimeout(this.timer);
    this.timer = null;
  }

  private set(state: TriggerPhase): void {
    this.state = state;
    this.onChange(state);
  }
}
