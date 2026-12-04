import { useEffect, type RefObject } from 'react';

/** Keeps `scroll-padding-top` equal to the real sticky header height (+ breathing room). */
export function useHeaderScrollPadding(ref: RefObject<HTMLElement | null>, gap = 8): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    const apply = (): void => {
      root.style.scrollPaddingTop = `${Math.ceil(el.getBoundingClientRect().height) + gap}px`;
    };
    apply();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty('scroll-padding-top');
    };
  }, [ref, gap]);
}
