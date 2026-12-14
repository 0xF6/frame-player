/** What of an element is in view, followed as the box around it scrolls. */
import { observedSize } from '$lib/dom';

/** The box that scrolls an element up and down, or the document's. */
export function scrollerOf(el: Element): HTMLElement {
  for (let box = el.parentElement; box; box = box.parentElement) {
    const y = getComputedStyle(box).overflowY;
    if (y === 'auto' || y === 'scroll') return box;
  }
  return document.documentElement;
}

export interface Seen {
  width: number;
  /** The stretch in view, from the element's own top. */
  from: number;
  to: number;
}

/** Calls `set` now and whenever the element's width, or what of it is in view, changes. */
export function watchView(el: HTMLElement, set: (seen: Seen) => void): () => void {
  const box = scrollerOf(el);
  let last: Seen = { width: -1, from: 0, to: 0 };
  const measure = () => {
    const mine = el.getBoundingClientRect();
    const view = box.getBoundingClientRect();
    const next = { width: mine.width, from: view.top - mine.top, to: view.bottom - mine.top };
    if (next.width === last.width && next.from === last.from && next.to === last.to) return;
    last = next;
    set(next);
  };
  let width = el.offsetWidth;
  const observer = new ResizeObserver((entries) => {
    // Its own height follows from what is set here; its width, the box's size and what stands over it do not.
    const own = entries.find((e) => e.target === el);
    const other = entries.some((e) => e.target !== el);
    const w = own ? observedSize(own).width : width;
    if (!other && w === width) return;
    width = w;
    measure();
  });
  observer.observe(el);
  observer.observe(box);
  const root = el.closest('.plugin-ui');
  if (root && root !== box) observer.observe(root);
  box.addEventListener('scroll', measure, { passive: true });
  measure();
  return () => {
    observer.disconnect();
    box.removeEventListener('scroll', measure);
  };
}
