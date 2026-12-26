import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

/** Autoscroll: this close to the board's top / bottom edge (px), this fast (px per frame). */
const SCROLL_EDGE = 56;
const SCROLL_STEP = 12;

/**
 * Drag a board card with pointer events — not the HTML5
 * drag and drop, which browsers won't start from a button, WebViews handle
 * their own way, and which never fires from a touchpad "tap-drag" in some
 * setups. A copy of the card follows the pointer; `targetAt` says what the
 * element under it means for the dragged card. Near the top / bottom edge
 * the board (`data-board-scroll`) scrolls by itself.
 *
 * Mouse and pen only: on touch the board scrolls instead.
 */
export function useBoardDrag<T, C extends string>({
  targetAt,
  onDrop,
  ghostWidth,
}: {
  /** Where `item` would land on the element under the pointer; null = nowhere. */
  targetAt: (item: T, under: Element, y: number, x: number) => C | null;
  onDrop: (item: T, target: C) => void;
  /** Cap the copy's width (a long bar), keeping it next to the pointer. */
  ghostWidth?: number;
}) {
  const [dragged, setDragged] = useState<T | null>(null);
  const [over, setOver] = useState<C | null>(null);
  // Latest callbacks for the window listeners.
  const handlers = useRef({ targetAt, onDrop });
  useEffect(() => {
    handlers.current = { targetAt, onDrop };
  }, [targetAt, onDrop]);
  const cleanup = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanup.current?.(), []);

  const onPointerDown = useCallback((item: T, e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || e.pointerType === "touch") return;
    // Buttons inside the card (new task, day plan) stay plain buttons.
    if ((e.target as HTMLElement).closest("[data-no-drag]")) return;
    cleanup.current?.();

    const card = e.currentTarget;
    const startX = e.clientX;
    const startY = e.clientY;
    let ghost: HTMLElement | null = null;
    let offsetX = 0;
    let offsetY = 0;
    let current: C | null = null;
    let x = startX;
    let y = startY;
    let frame = 0;
    const scroller = card.closest<HTMLElement>("[data-board-scroll]");

    const find = (): C | null => {
      // Through an open tooltip: it must not hide the place under it.
      const under = document
        .elementsFromPoint(x, y)
        .find((el) => !el.closest("[data-radix-popper-content-wrapper]"));
      return under ? handlers.current.targetAt(item, under, y, x) : null;
    };
    const refresh = () => {
      const next = find();
      if (next === current) return;
      current = next;
      setOver(next);
    };
    const autoscroll = () => {
      frame = requestAnimationFrame(autoscroll);
      if (!scroller) return;
      const { top, bottom } = scroller.getBoundingClientRect();
      const step =
        y >= top && y < top + SCROLL_EDGE ? -SCROLL_STEP : y > bottom - SCROLL_EDGE ? SCROLL_STEP : 0;
      if (!step) return;
      const before = scroller.scrollTop;
      scroller.scrollTop += step;
      if (scroller.scrollTop !== before) refresh();
    };

    const begin = () => {
      const rect = card.getBoundingClientRect();
      const width = Math.min(rect.width, ghostWidth ?? Infinity);
      offsetX = width < rect.width ? 16 : startX - rect.left;
      offsetY = startY - rect.top;
      ghost = card.cloneNode(true) as HTMLElement;
      Object.assign(ghost.style, {
        position: "fixed",
        left: "0px",
        top: "0px",
        width: `${width}px`,
        pointerEvents: "none",
        zIndex: "60",
        opacity: "0.92",
        transform: `translate(${startX - offsetX}px, ${rect.top}px) rotate(2deg)`,
        boxShadow: "0 12px 28px rgba(0,0,0,0.18)",
      });
      // Sticky parts would slide inside the small copy.
      ghost.querySelectorAll<HTMLElement>(".sticky").forEach((el) => (el.style.position = "static"));
      if (ghostWidth) ghost.style.backdropFilter = "blur(8px)";
      document.body.appendChild(ghost);
      document.body.style.userSelect = "none";
      document.body.style.cursor = "grabbing";
      frame = requestAnimationFrame(autoscroll);
      setDragged(item);
    };

    const move = (ev: PointerEvent) => {
      if (!ghost) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
        begin();
      }
      x = ev.clientX;
      y = ev.clientY;
      // Over the managers the copy shrinks below the pointer: it would hide the names.
      const small = !!document.elementFromPoint(x, y)?.closest("[data-board-strip]");
      ghost!.style.transformOrigin = small ? "0 0" : "";
      ghost!.style.transform = small
        ? `translate(${x + 12}px, ${y + 20}px) scale(0.5)`
        : `translate(${x - offsetX}px, ${y - offsetY}px) rotate(2deg)`;
      refresh();
    };

    const end = (ev: PointerEvent | null) => {
      const wasDragging = !!ghost;
      if (ev) {
        x = ev.clientX;
        y = ev.clientY;
      }
      const target = ev && wasDragging ? find() : null;
      finish();
      if (!wasDragging) return;
      // The click that follows the drop must not open the card.
      const swallow = (c: MouseEvent) => {
        c.stopPropagation();
        c.preventDefault();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
      if (target) handlers.current.onDrop(item, target);
    };

    const up = (ev: PointerEvent) => end(ev);
    const key = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") end(null);
    };

    const finish = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key);
      cancelAnimationFrame(frame);
      ghost?.remove();
      ghost = null;
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      setDragged(null);
      setOver(null);
      cleanup.current = null;
    };
    const cancel = () => finish();

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key);
    cleanup.current = finish;
  }, [ghostWidth]);

  return { dragged, over, onPointerDown };
}
