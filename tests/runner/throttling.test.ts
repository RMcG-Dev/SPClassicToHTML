import { ProviderError, type ISharePointProvider, type ScanProgressEvent } from '../../src/contracts';
import { MockProvider } from '../../src/engine/providers/mock/MockProvider';
import { CancellationSource, CancelledError } from '../../src/engine/runner/cancellation';
import { ThrottlingProvider, MAX_BACKOFF_MS } from '../../src/engine/runner/ThrottlingProvider';
import { clampConcurrency } from '../../src/engine/runner/settings';
import { createContractTenant, T } from '../contract/support/contractTenant';
import { FakeClock, flush } from './support/fakes';

function wrap(
  inner: ISharePointProvider,
  extra?: Partial<ConstructorParameters<typeof ThrottlingProvider>[1]>
): {
  p: ThrottlingProvider;
  clock: FakeClock;
  events: ScanProgressEvent[];
} {
  const clock = new FakeClock();
  const events: ScanProgressEvent[] = [];
  const p = new ThrottlingProvider(
    inner,
    Object.assign(
      {
        clock,
        concurrency: 4,
        maxRetries: 5,
        baseBackoffMs: 100,
        random: () => 0.5,
        onEvent: (e: ScanProgressEvent) => events.push(e)
      },
      extra || {}
    )
  );
  return { p, clock, events };
}

describe('ThrottlingProvider retries', () => {
  it('honours Retry-After on throttling, emits events and counts per site', async () => {
    const inner = new MockProvider(createContractTenant(), {
      faults: { throttle: [{ method: 'getWeb', count: 2, retryAfterMs: 3000 }] }
    });
    const { p, clock, events } = wrap(inner);
    const web = await p.getWeb(T.classic);
    expect(web.url).toBe(T.classic);
    expect(clock.sleeps).toEqual([3000, 3000]);
    expect(events).toEqual([
      { type: 'throttled', url: T.classic, retryAfterMs: 3000, attempt: 1 },
      { type: 'throttled', url: T.classic, retryAfterMs: 3000, attempt: 2 }
    ]);
    expect(p.throttledCountFor(T.classic)).toBe(2);
    expect(p.throttledCountFor(T.publishing)).toBe(0);
    expect(p.throttledTotal).toBe(2);
  });

  it('uses exponential backoff with injectable jitter when there is no Retry-After', async () => {
    const inner = new MockProvider(createContractTenant(), {
      faults: { transient: [{ method: 'getLists', count: 3 }] }
    });
    const { p, clock, events } = wrap(inner);
    await p.getLists(T.classic);
    // base 100: 100*2^(n-1) + floor(0.5*100)
    expect(clock.sleeps).toEqual([150, 250, 450]);
    expect(events).toEqual([]);
    expect(p.throttledTotal).toBe(0);
  });

  it('caps backoff at the maximum', () => {
    const { p } = wrap(new MockProvider(createContractTenant()), { baseBackoffMs: 10000 });
    expect(p.backoffMs(10)).toBe(MAX_BACKOFF_MS);
  });

  it('gives up after maxRetries and rethrows the last error', async () => {
    const inner = new MockProvider(createContractTenant(), {
      faults: { throttle: [{ method: 'getSite', count: 99 }] }
    });
    const { p, clock } = wrap(inner, { maxRetries: 3 });
    await expect(p.getSite(T.classic)).rejects.toMatchObject({ kind: 'throttled' });
    expect(clock.sleeps.length).toBe(3);
  });

  it('does not retry errors that are not throttling or transient', async () => {
    const { p, clock } = wrap(new MockProvider(createContractTenant()));
    await expect(p.getWeb(T.secret)).rejects.toMatchObject({ kind: 'access-denied' });
    expect(clock.sleeps).toEqual([]);
  });
});

describe('ThrottlingProvider concurrency', () => {
  function slowProvider(): { inner: ISharePointProvider; maxActive: () => number; release: () => void } {
    const base = new MockProvider(createContractTenant());
    let active = 0;
    let max = 0;
    const gates: Array<() => void> = [];
    const inner = Object.create(base) as ISharePointProvider;
    inner.getWeb = (url: string) => {
      active++;
      max = Math.max(max, active);
      return new Promise<void>((resolve) => gates.push(resolve)).then(() => {
        active--;
        return base.getWeb(url);
      });
    };
    return {
      inner,
      maxActive: () => max,
      release: () => gates.splice(0).forEach((g) => g())
    };
  }

  it.each([
    [3, 3],
    [0, 1],
    [100, 16]
  ])('never runs more than the clamped cap (requested %s -> %s)', async (requested, cap) => {
    const s = slowProvider();
    const { p } = wrap(s.inner, { concurrency: requested });
    const all = Promise.all(Array.from({ length: 40 }, () => p.getWeb(T.classic)));
    for (let i = 0; i < 50; i++) {
      await flush();
      s.release();
    }
    await all;
    expect(s.maxActive()).toBe(cap);
  });

  it('clampConcurrency keeps 1..16 and defaults NaN to 4', () => {
    expect([
      clampConcurrency(-5),
      clampConcurrency(1),
      clampConcurrency(8.7),
      clampConcurrency(99),
      clampConcurrency(NaN)
    ]).toEqual([1, 1, 8, 16, 4]);
  });
});

describe('ThrottlingProvider cancellation', () => {
  it('refuses new calls after cancellation', async () => {
    const cancel = new CancellationSource();
    const { p } = wrap(new MockProvider(createContractTenant()), { signal: cancel.signal });
    cancel.cancel();
    await expect(p.getWeb(T.classic)).rejects.toBeInstanceOf(CancelledError);
  });

  it('stops retrying when cancelled during a backoff wait', async () => {
    const cancel = new CancellationSource();
    const inner = new MockProvider(createContractTenant(), {
      faults: { throttle: [{ count: 99, retryAfterMs: 1000 }] }
    });
    const { p, clock } = wrap(inner, { signal: cancel.signal });
    clock.onSleep = () => cancel.cancel();
    await expect(p.getWeb(T.classic)).rejects.toBeInstanceOf(CancelledError);
    expect(clock.sleeps).toEqual([1000]);
  });

  it('passes provider errors through unchanged', async () => {
    const inner = new MockProvider(createContractTenant());
    const { p } = wrap(inner);
    const e = await p.getWeb('https://contoso.sharepoint.com/sites/none').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ProviderError);
  });
});
