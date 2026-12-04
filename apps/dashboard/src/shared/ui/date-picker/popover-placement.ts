import { useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react';

export interface PopoverPlacement {
  style: CSSProperties;
  /** True when there is room for the two-month layout. */
  wide: boolean;
}

const MARGIN = 12;
const GAP = 6;
const FULL_WIDTH = 760;
const MIN_HEIGHT = 280;

export interface Viewport {
  width: number;
  height: number;
}
export interface AnchorRect {
  left: number;
  top: number;
  bottom: number;
}

/** Pure placement: clamp horizontally, flip above when below lacks room, cap height to the space used. */
export function computePlacement(a: AnchorRect, vp: Viewport): PopoverPlacement {
  const width = Math.min(FULL_WIDTH, vp.width - MARGIN * 2);
  const left = Math.min(Math.max(a.left, MARGIN), vp.width - MARGIN - width);
  const below = vp.height - a.bottom - GAP - MARGIN;
  const above = a.top - GAP - MARGIN;
  const useBelow = below >= MIN_HEIGHT || below >= above;
  const maxHeight = Math.max(160, Math.floor(useBelow ? below : above));
  const style: CSSProperties = useBelow
    ? { left, width, maxHeight, top: a.bottom + GAP }
    : { left, width, maxHeight, bottom: vp.height - a.top + GAP };
  return { style, wide: width >= FULL_WIDTH };
}

/** Keeps a fixed-position popover inside the viewport while resizing/scrolling. */
export function usePopoverPlacement(anchor: RefObject<HTMLElement | null>): PopoverPlacement {
  const [placement, setPlacement] = useState<PopoverPlacement>({
    style: { visibility: 'hidden' },
    wide: true,
  });
  useLayoutEffect(() => {
    const update = (): void => {
      const el = anchor.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      setPlacement(
        computePlacement(
          { left: r.left, top: r.top, bottom: r.bottom },
          { width: document.documentElement.clientWidth, height: window.innerHeight },
        ),
      );
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [anchor]);
  return placement;
}
