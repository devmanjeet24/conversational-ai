import { useRef, useState } from "react";

const STEP = 16;

// A 6px invisible drag handle on a panel's inner edge. Becomes a 2px accent line on hover / drag / focus.
// `edge` is the side of the PANEL the handle sits on: "right" (sidebar) or "left" (memory).
export default function ResizeHandle({ edge, size, min, max, def, onChange, onReset, onDragChange, label }) {
  const start = useRef(null);
  const [dragging, setDragging] = useState(false);
  const grow = edge === "right" ? 1 : -1; // dragging right grows a left panel, dragging left grows a right one

  const down = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, size };
    setDragging(true);
    onDragChange?.(true);
  };
  const move = (e) => {
    if (!start.current) return;
    onChange(start.current.size + (e.clientX - start.current.x) * grow);
  };
  const up = (e) => {
    if (!start.current) return;
    start.current = null;
    setDragging(false);
    onDragChange?.(false);
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };
  const key = (e) => {
    const dir = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (dir) {
      e.preventDefault();
      onChange(size + dir * grow * STEP);
    } else if (e.key === "Home") {
      e.preventDefault();
      onChange(min);
    } else if (e.key === "End") {
      e.preventDefault();
      onChange(max);
    } else if (e.key === "Enter") {
      e.preventDefault();
      onReset();
    }
  };

  return (
    <div
      className="resize-handle"
      data-edge={edge}
      data-dragging={dragging || undefined}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(size)}
      aria-valuetext={`${Math.round(size)} pixels`}
      data-default={def}
      tabIndex={0}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={onReset}
      onKeyDown={key}
    />
  );
}
