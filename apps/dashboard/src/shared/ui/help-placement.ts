export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export interface Viewport {
  width: number;
  height: number;
}
export interface Placed {
  left: number;
  top: number;
  maxWidth: number;
  /** True when the box was flipped above the anchor. */
  above: boolean;
}

const MARGIN = 8;
const GAP = 6;

/** Pure: keeps a `size` box fully inside the viewport, preferring below the anchor and flipping above. */
export function placeHelp(
  anchor: Box,
  size: { width: number; height: number },
  vp: Viewport,
): Placed {
  const maxWidth = Math.max(160, vp.width - MARGIN * 2);
  const width = Math.min(size.width, maxWidth);
  const left = Math.min(
    Math.max(anchor.left + (anchor.right - anchor.left) / 2 - width / 2, MARGIN),
    vp.width - MARGIN - width,
  );
  const fitsBelow = anchor.bottom + GAP + size.height <= vp.height - MARGIN;
  const fitsAbove = anchor.top - GAP - size.height >= MARGIN;
  const above = !fitsBelow && fitsAbove;
  const rawTop = above ? anchor.top - GAP - size.height : anchor.bottom + GAP;
  const top = Math.min(
    Math.max(rawTop, MARGIN),
    Math.max(MARGIN, vp.height - MARGIN - size.height),
  );
  return { left, top, maxWidth, above };
}
