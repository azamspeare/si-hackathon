import type { Box } from "../shared/api.ts";
import type { Shift } from "./scene.ts";
import type { Texts } from "./texts.ts";

/** A frame around every product, and its name above it, so the name doesn't hide the product. The parent must have exactly the size of the picture. */
export const Boxes = ({ t, boxes, shift = { x: 0, y: 0 } }: { t: Texts; boxes: Box[]; shift?: Shift }) => (
  <ul className="boxes" style={{ transform: `translate(${percent(shift.x)}, ${percent(shift.y)})` }}>
    {boxes.map(({ name, at: [top, left, bottom, right] }) => (
      <li
        key={`${top} ${left} ${bottom} ${right}`}
        className={[name === null && "unlisted", top < 0.06 && "high", left + right > 1.2 && "right"].filter(Boolean).join(" ")}
        style={{ top: percent(top), left: percent(left), width: percent(right - left), height: percent(bottom - top) }}
      >
        <span>{name ?? t.notInList}</span>
      </li>
    ))}
  </ul>
);

const percent = (part: number) => `${part * 100}%`;
