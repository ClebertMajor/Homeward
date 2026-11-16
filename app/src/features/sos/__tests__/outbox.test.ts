import type { SosSend } from '@/services';
import { ApiError } from '@/services/errors';

import { SosOutbox, type KeyValueStorage, type OutboxEvent } from '../outbox';

function memoryStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  };
}

function sos(id = 'sos-1'): SosSend {
  return {
    id,
    sessionId: 'night-1',
    fix: { latitude: 30.41, longitude: -91.18, accuracyM: 10, recordedAt: new Date() },
    batteryLevel: 0.4,
    triggeredAt: new Date(),
  };
}

const offline = () => Promise.reject(new Error('Network request failed'));

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

/** Lets queued promise callbacks run between fake-timer steps. */
async function tick(ms = 0) {
  await jest.advanceTimersByTimeAsync(ms);
}

describe('SOS outbox', () => {
  it('sends once and forgets it', async () => {
    const send = jest.fn((s: SosSend) => Promise.resolve(s.id));
    const storage = memoryStorage();
    const box = new SosOutbox({ send }, storage);
    const events: OutboxEvent[] = [];
    box.subscribe((e) => events.push(e));

    await box.add(sos());
    expect(send).toHaveBeenCalledTimes(1);
    expect(events).toEqual([{ type: 'sent', localId: 'sos-1', sosId: 'sos-1' }]);
    expect(box.pending()).toHaveLength(0);
  });

  it('retries with the same id until it gets through (no signal)', async () => {
    const send = jest.fn<Promise<string>, [SosSend]>().mockImplementationOnce(offline).mockImplementationOnce(offline);
    send.mockImplementation((s) => Promise.resolve(s.id));
    const box = new SosOutbox({ send }, memoryStorage());

    await box.add(sos('abc'));
    expect(box.pending()).toHaveLength(1);
    await tick(2_000);
    await tick(4_000);
    expect(send).toHaveBeenCalledTimes(3);
    expect(send.mock.calls.map(([s]) => s.id)).toEqual(['abc', 'abc', 'abc']);
    expect(box.pending()).toHaveLength(0);
    await tick(60_000);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('survives the app closing: a new outbox sends what was saved', async () => {
    const storage = memoryStorage();
    const first = new SosOutbox({ send: jest.fn(offline) }, storage);
    await first.add(sos('saved'));
    first.dispose();

    const send = jest.fn((s: SosSend) => Promise.resolve(s.id));
    const second = new SosOutbox({ send }, storage);
    await second.flush();
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ id: 'saved' }));
    expect(send.mock.calls[0]?.[0].fix?.recordedAt).toBeInstanceOf(Date);
    expect(second.pending()).toHaveLength(0);
  });

  it('stops on answers that won’t change (e.g. the night ended)', async () => {
    const send = jest.fn(() => Promise.reject(new ApiError('not_in_night', 'x')));
    const box = new SosOutbox({ send }, memoryStorage());
    const events: OutboxEvent[] = [];
    box.subscribe((e) => events.push(e));

    await box.add(sos());
    await tick(60_000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(events[0]).toMatchObject({ type: 'failed', code: 'not_in_night' });
    expect(box.pending()).toHaveLength(0);
  });

  it('still sends if the phone’s storage is broken', async () => {
    const send = jest.fn((s: SosSend) => Promise.resolve(s.id));
    const broken: KeyValueStorage = {
      getItem: () => {
        throw new Error('disk');
      },
      setItem: () => {
        throw new Error('disk');
      },
    };
    const box = new SosOutbox({ send }, broken);
    await box.add(sos());
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('an SOS added while another is sending still goes out', async () => {
    let release: (v: string) => void = () => undefined;
    const send = jest
      .fn<Promise<string>, [SosSend]>()
      .mockImplementationOnce(() => new Promise((r) => (release = r)))
      .mockImplementation((s) => Promise.resolve(s.id));
    const box = new SosOutbox({ send }, memoryStorage());

    const first = box.add(sos('one'));
    await tick();
    await box.add(sos('two'));
    release('one');
    await first;
    await tick();
    expect(send.mock.calls.map(([s]) => s.id)).toContain('two');
    expect(box.pending()).toHaveLength(0);
  });
});
