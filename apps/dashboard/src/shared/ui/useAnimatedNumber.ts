import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from './useReducedMotion.js';

/** Short, smooth count transition (inside the 250–450 ms band). */
export const COUNT_MS = 350;

const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3);

/**
 * Value shown `elapsed` ms into a transition. Monotonic between `from` and `to` (no overshoot), integer
 * steps when both ends are integers, and exactly `to` once the duration is over.
 */
export function frameValue(from: number, to: number, elapsed: number, duration = COUNT_MS): number {
  if (elapsed >= duration || from === to) return to;
  if (elapsed <= 0) return from;
  const v = from + (to - from) * easeOutCubic(elapsed / duration);
  return Number.isInteger(from) && Number.isInteger(to) ? Math.round(v) : v;
}

/**
 * Counts from the value currently on screen to `target` (up or down, zero and negatives included).
 * `null` (n/a, suppressed, future) and reduced motion update immediately; an interrupted transition
 * restarts from the visual value, never from zero; the same target does nothing; frames are cancelled
 * on unmount. Only the component that uses it re-renders per frame.
 */
export function useAnimatedNumber(target: number | null, duration = COUNT_MS): number | null {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState<number | null>(target);
  const visual = useRef<number | null>(target);

  useEffect(() => {
    const from = visual.current;
    const set = (v: number | null) => {
      visual.current = v;
      setShown(v);
    };
    if (target === null || from === null || reduced || from === target) {
      set(target);
      return;
    }
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      set(frameValue(from, target, now - start, duration));
      if (now - start < duration) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, reduced, duration]);

  return shown;
}
