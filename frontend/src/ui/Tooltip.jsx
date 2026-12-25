import { cloneElement, useEffect, useId, useRef, useState } from "react";

// Wraps ONE focusable child. Opens on hover (after a delay) and on keyboard focus; Esc closes.
// Skip-delay group: after any tooltip closed, one opened within SKIP_MS opens at once (moving along a toolbar).
// Empty `content` turns it off. Never shown on touch (CSS + the hover check below).
// side: top | bottom.  align: center (default) | start | end: use start / end for buttons at a screen edge.
const SKIP_MS = 300;
let lastClosed = -Infinity;
const canHover = () => typeof matchMedia !== "function" || matchMedia("(hover: hover)").matches;

export function Tooltip({ content, side = "top", align = "center", delay = 400, className = "", onHoverStart, wrapRole, children }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const timer = useRef(null);
  const openRef = useRef(false);
  const contentRef = useRef(content);
  contentRef.current = content;

  const setOpenNow = (v) => {
    openRef.current = v;
    setOpen(v);
  };
  const show = (wait) => {
    clearTimeout(timer.current);
    const w = performance.now() - lastClosed < SKIP_MS ? 0 : wait;
    timer.current = setTimeout(() => contentRef.current && setOpenNow(true), w);
  };
  const hide = () => {
    clearTimeout(timer.current);
    if (openRef.current) lastClosed = performance.now();
    setOpenNow(false);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!content && openRef.current) hide();
  }, [content]);

  const child = cloneElement(children, {
    "aria-describedby": content ? id : undefined,
    onFocus: (e) => { children.props.onFocus?.(e); if (e.target.matches?.(":focus-visible")) show(0); },
    onBlur: (e) => { children.props.onBlur?.(e); hide(); },
    onKeyDown: (e) => { children.props.onKeyDown?.(e); if (e.key === "Escape") hide(); },
    onClick: (e) => { children.props.onClick?.(e); hide(); },
  });

  return (
    <span
      role={wrapRole}
      className={["ui-tooltip-wrap", className].filter(Boolean).join(" ")}
      onMouseEnter={() => { onHoverStart?.(); if (canHover()) show(delay); }}
      onMouseLeave={hide}
    >
      {child}
      {content ? (
        <span role="tooltip" id={id} className="ui-tooltip" data-side={side} data-align={align} data-open={open}>
          {content}
        </span>
      ) : null}
    </span>
  );
}
