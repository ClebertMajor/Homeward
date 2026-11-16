import { CANCEL_MS, HOLD_MS, SosTrigger, type TriggerPhase } from '../trigger';

function setup() {
  const sent = jest.fn();
  const phases: TriggerPhase['phase'][] = [];
  const trigger = new SosTrigger(sent, (s) => phases.push(s.phase));
  return { trigger, sent, phases };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('SOS trigger', () => {
  it('sends after a 2-second hold and the 5-second window', () => {
    const { trigger, sent, phases } = setup();
    trigger.press();
    jest.advanceTimersByTime(HOLD_MS);
    expect(trigger.current.phase).toBe('counting');
    jest.advanceTimersByTime(CANCEL_MS - 1);
    expect(sent).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(phases).toEqual(['holding', 'counting', 'sent']);
  });

  it('keeps counting down after the finger lifts (the hold already armed it)', () => {
    const { trigger, sent } = setup();
    trigger.press();
    jest.advanceTimersByTime(HOLD_MS);
    trigger.release();
    jest.advanceTimersByTime(CANCEL_MS);
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('sends nothing if released before 2 seconds', () => {
    const { trigger, sent } = setup();
    trigger.press();
    jest.advanceTimersByTime(HOLD_MS - 1);
    trigger.release();
    jest.advanceTimersByTime(60_000);
    expect(sent).not.toHaveBeenCalled();
    expect(trigger.current.phase).toBe('idle');
  });

  it('a cancelled SOS sends nothing, ever', () => {
    const { trigger, sent } = setup();
    trigger.press();
    jest.advanceTimersByTime(HOLD_MS + CANCEL_MS - 1);
    expect(trigger.cancel()).toBe(true);
    jest.advanceTimersByTime(60_000);
    expect(sent).not.toHaveBeenCalled();
    expect(trigger.current.phase).toBe('idle');
  });

  it('cancelling during the hold sends nothing', () => {
    const { trigger, sent } = setup();
    trigger.press();
    jest.advanceTimersByTime(1_000);
    trigger.cancel();
    jest.advanceTimersByTime(60_000);
    expect(sent).not.toHaveBeenCalled();
  });

  it('extra presses don’t restart or double-send', () => {
    const { trigger, sent } = setup();
    trigger.press();
    jest.advanceTimersByTime(1_500);
    trigger.press();
    jest.advanceTimersByTime(500);
    expect(trigger.current.phase).toBe('counting');
    trigger.press();
    jest.advanceTimersByTime(CANCEL_MS);
    trigger.press();
    jest.advanceTimersByTime(60_000);
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('cancel after sending does nothing (it’s already out)', () => {
    const { trigger, sent } = setup();
    trigger.armNow();
    jest.advanceTimersByTime(CANCEL_MS);
    expect(trigger.cancel()).toBe(false);
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('armNow (VoiceOver) still gives the full 5-second window', () => {
    const { trigger, sent } = setup();
    trigger.armNow();
    jest.advanceTimersByTime(CANCEL_MS - 1);
    expect(sent).not.toHaveBeenCalled();
    trigger.cancel();
    jest.advanceTimersByTime(60_000);
    expect(sent).not.toHaveBeenCalled();
  });

  it('dispose stops a pending send (leaving the screen mid-countdown)', () => {
    const { trigger, sent } = setup();
    trigger.armNow();
    trigger.dispose();
    jest.advanceTimersByTime(60_000);
    expect(sent).not.toHaveBeenCalled();
  });
});

describe('SOS trigger callback', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('uses the latest send callback, once', () => {
    const first = jest.fn();
    const latest = jest.fn();
    const trigger = new SosTrigger(first);
    trigger.armNow();
    trigger.setOnSend(latest);
    jest.advanceTimersByTime(CANCEL_MS);
    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);
  });
});
