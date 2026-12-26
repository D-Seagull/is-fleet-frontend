import { cn } from "@/lib/utils";
import { CATEGORY_COLOR, type Category } from "@/lib/road-places";

/** Lucide's "factory": drawn on the map's canvas too, so it is a plain path. */
const FACTORY =
  "M3 19a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5a.5.5 0 0 0-.769-.422l-4.462 2.844A.5.5 0 0 1 15 10.5v-2a.5.5 0 0 0-.769-.422L9.77 10.922A.5.5 0 0 1 9 10.5V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2zM8 16h.01M12 16h.01M16 16h.01";

/** What the sign says besides its colour: "P€" costs money, "P?" nobody knows. */
const LETTERS: Record<Exclude<Category, "industrial">, string> = { free: "P", paid: "P€", unknown: "P?" };

/** The sign of a place in lists and buttons, the same as on the map. */
export function PlaceIcon({ category, className }: { category: Category; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex size-5 shrink-0 items-center justify-center rounded-[6px] text-[10px] leading-none font-bold tracking-tight text-white",
        className,
      )}
      style={{ backgroundColor: CATEGORY_COLOR[category] }}
    >
      {category === "industrial" ? (
        <svg
          viewBox="0 0 24 24"
          className="size-3"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={FACTORY} />
        </svg>
      ) : (
        LETTERS[category]
      )}
    </span>
  );
}

/** The sign's own units; its tip, the place itself, is at the bottom middle. */
export const SIGN = { width: 40, height: 44 };

/**
 * A parking sign with a tip, for the map. Confirmed ones carry a tick.
 * `scale` = canvas pixels per unit.
 */
export function drawSign(category: Category, confirmed: boolean, scale: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = SIGN.width * scale;
  canvas.height = SIGN.height * scale;
  const c = canvas.getContext("2d");
  if (!c) return canvas;
  c.scale(scale, scale);
  c.lineJoin = "round";
  c.lineCap = "round";

  const body = new Path2D();
  body.roundRect(6, 6, 28, 28, 8);
  const tip = new Path2D("M14 32L20 41L26 32Z");
  c.save();
  c.shadowColor = "rgba(15, 23, 42, 0.35)";
  c.shadowBlur = 3 * scale;
  c.shadowOffsetY = scale;
  c.fillStyle = "#ffffff";
  c.fill(tip);
  c.fill(body);
  c.restore();
  c.fillStyle = "#ffffff";
  c.fill(tip);
  c.fillStyle = CATEGORY_COLOR[category];
  c.fill(new Path2D("M16 31L20 38L24 31Z"));
  const inner = new Path2D();
  inner.roundRect(8, 8, 24, 24, 6);
  c.fill(inner);

  c.fillStyle = "#ffffff";
  c.strokeStyle = "#ffffff";
  if (category === "industrial") {
    c.save();
    c.translate(12, 11.5);
    c.scale(16 / 24, 16 / 24);
    c.lineWidth = 2.6;
    c.stroke(new Path2D(FACTORY));
    c.restore();
  } else {
    const text = LETTERS[category];
    c.font = `bold ${text.length > 1 ? 14 : 18}px Arial, sans-serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(text, 20, 21);
  }

  if (confirmed) {
    c.beginPath();
    c.arc(32, 8, 7, 0, 2 * Math.PI);
    c.fill();
    c.beginPath();
    c.arc(32, 8, 5.5, 0, 2 * Math.PI);
    c.fillStyle = "#f59e0b";
    c.fill();
    c.lineWidth = 1.8;
    c.stroke(new Path2D("M29.4 8.2L31.3 10L34.6 6.3"));
  }
  return canvas;
}
