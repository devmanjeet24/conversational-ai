import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../ui";

// "Saved" with a check that fades in and out (visible for 1.2s). Autosaving controls call flash() after a successful save.
export function useSaved(ms = 1200) {
  const [on, setOn] = useState(false);
  const t = useRef(0);
  useEffect(() => () => clearTimeout(t.current), []);
  const flash = useCallback(() => {
    clearTimeout(t.current);
    setOn(true);
    t.current = setTimeout(() => setOn(false), ms);
  }, [ms]);
  return [on, flash];
}

export function Saved({ show }) {
  return (
    <span className="sp-saved" data-show={show || undefined} role="status" aria-live="polite">
      {show && (
        <>
          <Icon name="check" size={14} strokeWidth={2} />
          Saved
        </>
      )}
    </span>
  );
}

// One setting: label (and hint) on the left, the control on the right; stacked on phones. `id` links the label to the control.
export function Row({ id, label, hint, children, saved, stack }) {
  return (
    <div className="sp-row" data-stack={stack || undefined}>
      <div className="sp-row__label">
        <label htmlFor={id} id={id ? `${id}-l` : undefined}>{label}</label>
        {hint && <p className="sp-hint" id={id ? `${id}-h` : undefined}>{hint}</p>}
      </div>
      <div className="sp-row__control">
        {children}
        {saved !== undefined && <Saved show={saved} />}
      </div>
    </div>
  );
}

export function Section({ title, description, children, danger }) {
  return (
    <section className="sp-section" data-danger={danger || undefined}>
      <h3 className="sp-section__title">{title}</h3>
      {description && <p className="sp-hint">{description}</p>}
      <div className="sp-section__rows">{children}</div>
    </section>
  );
}

// - [value] +   with min / max / step. Holding the buttons is not needed: the steps are big.
export function Stepper({ id, value, min, max, step, onChange, format = (v) => v, label }) {
  const clampTo = (v) => Math.min(max, Math.max(min, v));
  return (
    <div className="sp-stepper" role="group" aria-label={label}>
      <button type="button" className="ui-sp-step" aria-label={`Decrease ${label}`} disabled={value <= min} onClick={() => onChange(clampTo(value - step))}>
        <Icon name="minus" />
      </button>
      <output id={id} className="sp-stepper__value tnum" aria-live="polite">{format(value)}</output>
      <button type="button" className="ui-sp-step" aria-label={`Increase ${label}`} disabled={value >= max} onClick={() => onChange(clampTo(value + step))}>
        <Icon name="plus" />
      </button>
    </div>
  );
}

// A radiogroup of choices with ONE ring that slides to the selected option (transform only; its size is measured, never animated).
// Arrow keys move the choice. `render(option)` draws the content of one option.
export function RingGroup({ label, options, value, onChange, render, className = "" }) {
  const grid = useRef(null);
  const ring = useRef(null);
  const [placed, setPlaced] = useState(false);
  const idx = Math.max(0, options.findIndex((o) => o.value === value));

  const place = useCallback(() => {
    const el = grid.current?.querySelectorAll("[role=radio]")[idx];
    const r = ring.current;
    if (!el || !r || !el.offsetWidth) return;
    r.style.width = `${el.offsetWidth}px`;
    r.style.height = `${el.offsetHeight}px`;
    r.style.transform = `translate(${el.offsetLeft}px, ${el.offsetTop}px)`;
  }, [idx]);
  useLayoutEffect(() => {
    place();
    setPlaced(true);
  });
  useEffect(() => {
    const ro = new ResizeObserver(place);
    ro.observe(grid.current);
    return () => ro.disconnect();
  }, [place]);

  const onKeyDown = (e) => {
    const dir = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!dir) return;
    e.preventDefault();
    const next = options[(idx + dir + options.length) % options.length];
    onChange(next.value, e.currentTarget);
    requestAnimationFrame(() => grid.current.querySelector(`[data-value="${next.value}"]`)?.focus());
  };

  return (
    <div className={["sp-ring", className].join(" ")} ref={grid} role="radiogroup" aria-label={label} onKeyDown={onKeyDown}>
      {options.map((o, i) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          data-value={o.value}
          aria-checked={i === idx}
          tabIndex={i === idx ? 0 : -1}
          className="ui-sp-opt"
          onClick={(e) => onChange(o.value, e.currentTarget)}
        >
          {render(o)}
        </button>
      ))}
      <span className="sp-ring__ring" ref={ring} data-ready={placed || undefined} aria-hidden="true" />
    </div>
  );
}
