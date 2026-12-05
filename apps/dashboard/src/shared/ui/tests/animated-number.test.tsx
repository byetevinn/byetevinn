// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COUNT_MS, frameValue, useAnimatedNumber } from '../useAnimatedNumber.js';

describe('frameValue', () => {
  it('starts at the visual value, ends exactly at the target and never overshoots', () => {
    for (const [from, to] of [
      [0, 100],
      [100, 0],
      [-5, 7],
      [7, -5],
      [0, 0],
      [3, 3],
    ] as const) {
      expect(frameValue(from, to, 0)).toBe(from);
      expect(frameValue(from, to, COUNT_MS)).toBe(to);
      const lo = Math.min(from, to);
      const hi = Math.max(from, to);
      for (let t = 0; t <= COUNT_MS; t += 25) {
        const v = frameValue(from, to, t);
        expect(v).toBeGreaterThanOrEqual(lo);
        expect(v).toBeLessThanOrEqual(hi);
        expect(Number.isInteger(v)).toBe(true);
      }
    }
  });
  it('keeps decimals when the ends are not integers', () => {
    expect(frameValue(0.2, 0.8, 100)).not.toBe(Math.round(frameValue(0.2, 0.8, 100)));
  });
  it('stays inside the 250–450 ms band', () => {
    expect(COUNT_MS).toBeGreaterThanOrEqual(250);
    expect(COUNT_MS).toBeLessThanOrEqual(450);
  });
});

describe('useAnimatedNumber', () => {
  let frame: (t: number) => void;
  let now = 0;
  const cancel = vi.fn();
  const mockMotion = (reduce: boolean) =>
    vi.stubGlobal('matchMedia', () => ({
      matches: reduce,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));

  beforeEach(() => {
    now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => {
      frame = cb;
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', cancel);
    mockMotion(false);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    cancel.mockClear();
  });
  const advance = (ms: number) =>
    act(() => {
      now += ms;
      frame(now);
    });

  it('shows the first value at once, counts up and ends on the exact value', () => {
    const { result, rerender } = renderHook(({ v }) => useAnimatedNumber(v), {
      initialProps: { v: 10 as number | null },
    });
    expect(result.current).toBe(10);
    rerender({ v: 50 });
    advance(100);
    expect(result.current).toBeGreaterThan(10);
    expect(result.current).toBeLessThan(50);
    advance(COUNT_MS);
    expect(result.current).toBe(50);
  });

  it('counts down, through zero and negatives', () => {
    const { result, rerender } = renderHook(({ v }) => useAnimatedNumber(v), {
      initialProps: { v: 5 as number | null },
    });
    rerender({ v: -5 });
    advance(100);
    expect(result.current).toBeLessThan(5);
    expect(result.current).toBeGreaterThan(-5);
    advance(COUNT_MS);
    expect(result.current).toBe(-5);
    rerender({ v: 0 });
    advance(COUNT_MS * 2);
    expect(result.current).toBe(0);
  });

  it('an interruption restarts from the visual value, not from zero or the old target', () => {
    const { result, rerender } = renderHook(({ v }) => useAnimatedNumber(v), {
      initialProps: { v: 0 as number | null },
    });
    rerender({ v: 100 });
    advance(120);
    const mid = result.current!;
    expect(mid).toBeGreaterThan(0);
    rerender({ v: 0 });
    advance(1);
    expect(result.current!).toBeGreaterThan(mid - 15);
    expect(result.current!).toBeLessThanOrEqual(mid);
    advance(COUNT_MS);
    expect(result.current).toBe(0);
  });

  it('the same value does not animate; n/a is immediate and the next number does not count from it', () => {
    const { result, rerender } = renderHook(({ v }) => useAnimatedNumber(v), {
      initialProps: { v: 7 as number | null },
    });
    rerender({ v: 7 });
    expect(result.current).toBe(7);
    rerender({ v: null });
    expect(result.current).toBeNull();
    rerender({ v: 40 });
    expect(result.current).toBe(40);
  });

  it('reduced motion updates immediately', () => {
    mockMotion(true);
    const { result, rerender } = renderHook(({ v }) => useAnimatedNumber(v), {
      initialProps: { v: 1 as number | null },
    });
    rerender({ v: 99 });
    expect(result.current).toBe(99);
  });

  it('cancels the pending frame on unmount', () => {
    const { rerender, unmount } = renderHook(({ v }) => useAnimatedNumber(v), {
      initialProps: { v: 1 as number | null },
    });
    rerender({ v: 9 });
    unmount();
    expect(cancel).toHaveBeenCalled();
  });
});
