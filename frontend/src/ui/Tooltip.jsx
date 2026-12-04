import { cloneElement, useEffect, useId, useRef, useState } from "react";

// Wraps ONE focusable child. Opens on hover (after a short delay) and on keyboard focus; Esc closes.
// side: top | bottom.  align: center (default) | start | end: use start / end for buttons at a screen edge.
export function Tooltip({ content, side = "top", align = "center", delay = 400, children }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const timer = useRef(null);

  const show = (wait) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(true), wait);
  };
  const hide = () => {
    clearTimeout(timer.current);
    setOpen(false);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const child = cloneElement(children, {
    "aria-describedby": id,
    onFocus: (e) => { children.props.onFocus?.(e); show(0); },
    onBlur: (e) => { children.props.onBlur?.(e); hide(); },
    onKeyDown: (e) => { children.props.onKeyDown?.(e); if (e.key === "Escape") hide(); },
  });

  return (
    <span className="ui-tooltip-wrap" onMouseEnter={() => show(delay)} onMouseLeave={hide}>
      {child}
      <span role="tooltip" id={id} className="ui-tooltip" data-side={side} data-align={align} data-open={open}>
        {content}
      </span>
    </span>
  );
}
