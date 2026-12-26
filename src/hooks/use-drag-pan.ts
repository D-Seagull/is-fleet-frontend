import { useCallback, useEffect, useRef } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

/** Moves shorter than this stay a click (px). */
const THRESHOLD = 6;
/** Pulled this far past the edge = asks for more content (px). */
const PULL = 40;

/**
 * Scroll a container sideways by holding the left mouse button and dragging.
 * A plain click still reaches what's under it; the one that ends a drag does
 * not. While dragging, the container carries `data-panning`.
 *
 * Put the returned handler on the scrolling container itself.
 * Mouse only: touch and pen already scroll natively.
 */
export function useDragPan(
  /** Dragged past an end (or there is nothing to scroll yet). */
  onPull: (side: "before" | "after") => void,
) {
  const pull = useRef(onPull);
  useEffect(() => {
    pull.current = onPull;
  }, [onPull]);
  const cleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanup.current?.(), []);

  return useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const el = e.currentTarget;
      if (e.button !== 0 || e.pointerType !== "mouse") return;
      // The scrollbars belong to the container too: leave them alone.
      const rect = el.getBoundingClientRect();
      if (e.clientX >= rect.left + el.clientWidth || e.clientY >= rect.top + el.clientHeight) return;
      cleanup.current?.();

      const startX = e.clientX;
      let lastX = startX;
      let past = 0;
      let panning = false;

      const move = (ev: PointerEvent) => {
        // Released outside the window: no pointerup came.
        if (!(ev.buttons & 1)) return finish();
        if (!panning) {
          if (Math.abs(ev.clientX - startX) < THRESHOLD) return;
          panning = true;
          el.dataset.panning = "";
          document.body.style.userSelect = "none";
          window.getSelection()?.removeAllRanges();
        }
        // Step by step, not from the start: content added on the left while
        // dragging shifts scrollLeft.
        const dx = lastX - ev.clientX;
        lastX = ev.clientX;
        const before = el.scrollLeft;
        el.scrollLeft += dx;
        const rest = dx - (el.scrollLeft - before);
        // scrollLeft is rounded: under a pixel is not a pull.
        if (Math.abs(rest) < 1) {
          past = 0;
          return;
        }
        past += rest;
        if (Math.abs(past) >= PULL) {
          pull.current(past < 0 ? "before" : "after");
          past = 0;
        }
      };

      const up = () => {
        const wasPanning = panning;
        finish();
        if (!wasPanning) return;
        const swallow = (c: MouseEvent) => {
          c.stopPropagation();
          c.preventDefault();
        };
        window.addEventListener("click", swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
      };

      const finish = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", finish);
        if (panning) {
          delete el.dataset.panning;
          document.body.style.userSelect = "";
        }
        cleanup.current = null;
      };

      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", finish);
      cleanup.current = finish;
    },
    [],
  );
}
