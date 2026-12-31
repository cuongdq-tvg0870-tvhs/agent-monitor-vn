/**
 * @file ResizeHandle.tsx
 * @description Draggable divider between two columns; arrow keys, Home and End work too.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { useRef } from "react";

const STEP = 16;

interface Props {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  /** Double click: back to the automatic width. */
  onReset: () => void;
}

export function ResizeHandle({ label, value, min, max, onChange, onReset }: Props) {
  const drag = useRef<{ x: number; value: number } | null>(null);
  const set = (next: number) => onChange(Math.max(min, Math.min(max, next)));

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        drag.current = { x: e.clientX, value };
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (drag.current) set(drag.current.value + e.clientX - drag.current.x);
      }}
      onPointerUp={() => (drag.current = null)}
      onLostPointerCapture={() => (drag.current = null)}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") set(value - STEP);
        else if (e.key === "ArrowRight") set(value + STEP);
        else if (e.key === "Home") set(min);
        else if (e.key === "End") set(max);
        else return;
        e.preventDefault();
      }}
      className="group/resize relative w-[9px] shrink-0 cursor-col-resize touch-none select-none outline-none"
    >
      <span
        aria-hidden="true"
        className="absolute inset-y-0 right-0 w-px bg-border/70 transition-colors group-hover/resize:bg-accent group-focus-visible/resize:w-0.5 group-focus-visible/resize:bg-accent group-active/resize:bg-accent"
      />
    </div>
  );
}
