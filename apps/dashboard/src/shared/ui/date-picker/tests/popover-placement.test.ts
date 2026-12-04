import { describe, expect, it } from 'vitest';
import { computePlacement } from '../popover-placement.js';

const vp = (width: number, height: number) => ({ width, height });

describe('computePlacement', () => {
  it('clamps to the right edge and keeps 12px margin', () => {
    const p = computePlacement({ left: 1300, top: 100, bottom: 136 }, vp(1440, 900));
    const { left, width } = p.style as { left: number; width: number };
    expect(left + width).toBeLessThanOrEqual(1440 - 12);
    expect(left).toBeGreaterThanOrEqual(12);
    expect(p.wide).toBe(true);
  });

  it('flips above when the trigger is near the bottom', () => {
    const p = computePlacement({ left: 100, top: 800, bottom: 836 }, vp(1440, 900));
    expect(p.style).toHaveProperty('bottom');
    expect(p.style).not.toHaveProperty('top');
    expect((p.style as { maxHeight: number }).maxHeight).toBeLessThanOrEqual(800);
  });

  it('opens below with capped height when there is room', () => {
    const p = computePlacement({ left: 100, top: 100, bottom: 136 }, vp(1440, 900));
    expect(p.style).toHaveProperty('top', 142);
    expect((p.style as { maxHeight: number }).maxHeight).toBe(900 - 136 - 6 - 12);
  });

  it('uses one month and full-width inset on narrow viewports', () => {
    const p = computePlacement({ left: 300, top: 100, bottom: 136 }, vp(360, 640));
    expect(p.wide).toBe(false);
    expect(p.style).toMatchObject({ left: 12, width: 336 });
  });
});
