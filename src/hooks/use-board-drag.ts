import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

/**
 * Drag a board card to another column with pointer events — not the HTML5
 * drag and drop, which browsers won't start from a button, WebViews handle
 * their own way, and which never fires from a touchpad "tap-drag" in some
 * setups. A copy of the card follows the pointer; targets are found under
 * the pointer: another card (`data-board-truck` → "truck:<id>") before the
 * column it sits in (`data-board-column`).
 *
 * Mouse and pen only: on touch the board scrolls instead.
 */
export function useBoardDrag<T, C extends string>({
  canDrop,
  onDrop,
}: {
  /** Whether `item` may land in column `col` (others don't light up). */
  canDrop: (item: T, col: C) => boolean;
  onDrop: (item: T, col: C) => void;
}) {
  const [dragged, setDragged] = useState<T | null>(null);
  const [overCol, setOverCol] = useState<C | null>(null);
  // Latest callbacks for the window listeners.
  const handlers = useRef({ canDrop, onDrop });
  useEffect(() => {
    handlers.current = { canDrop, onDrop };
  }, [canDrop, onDrop]);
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
    let over: C | null = null;

    const columnAt = (x: number, y: number): C | null => {
      const under = document.elementFromPoint(x, y);
      const cardId = under?.closest<HTMLElement>("[data-board-truck]")?.dataset.boardTruck;
      const onCard = cardId ? (`truck:${cardId}` as C) : null;
      if (onCard && handlers.current.canDrop(item, onCard)) return onCard;
      const el = under?.closest<HTMLElement>("[data-board-column]");
      const col = (el?.dataset.boardColumn ?? null) as C | null;
      return col && handlers.current.canDrop(item, col) ? col : null;
    };

    const begin = () => {
      const rect = card.getBoundingClientRect();
      offsetX = startX - rect.left;
      offsetY = startY - rect.top;
      ghost = card.cloneNode(true) as HTMLElement;
      Object.assign(ghost.style, {
        position: "fixed",
        left: "0px",
        top: "0px",
        width: `${rect.width}px`,
        pointerEvents: "none",
        zIndex: "60",
        opacity: "0.92",
        transform: `translate(${rect.left}px, ${rect.top}px) rotate(2deg)`,
        boxShadow: "0 12px 28px rgba(0,0,0,0.18)",
      });
      document.body.appendChild(ghost);
      document.body.style.userSelect = "none";
      document.body.style.cursor = "grabbing";
      setDragged(item);
    };

    const move = (ev: PointerEvent) => {
      if (!ghost) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
        begin();
      }
      ghost!.style.transform = `translate(${ev.clientX - offsetX}px, ${ev.clientY - offsetY}px) rotate(2deg)`;
      const col = columnAt(ev.clientX, ev.clientY);
      if (col !== over) {
        over = col;
        setOverCol(col);
      }
    };

    const end = (ev: PointerEvent | null) => {
      const wasDragging = !!ghost;
      const target = ev ? columnAt(ev.clientX, ev.clientY) : null;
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
      ghost?.remove();
      ghost = null;
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      setDragged(null);
      setOverCol(null);
      cleanup.current = null;
    };
    const cancel = () => finish();

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key);
    cleanup.current = finish;
  }, []);

  return { dragged, overCol, onPointerDown };
}
