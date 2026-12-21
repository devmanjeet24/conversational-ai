import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Icon, IconButton } from "../ui";
import { prefersReducedMotion } from "../motion.js";
import "./toast.css";

// toast({ title | message, description, type: "success" | "error" | "warning" | "info", action: { label, onClick }, duration, onClose(reason) }) -> id
//   toast.success(title, opts) / toast.error(title, opts) / toast.info(title, opts) are shortcuts; toast.dismiss(id) closes one.
//   Auto-dismiss: 4s (6s when there is an action). Errors stay until dismissed. The timer pauses while the toast is hovered or
//   focused and while the tab is hidden. Newest 3 are visible, older ones sit 8px behind at scale .96. Swipe right to dismiss.
//   reason: "timeout" | "dismiss" | "action"
const ToastContext = createContext(null);
export const useToast = () => useContext(ToastContext);

const EXIT_MS = 160;
const MAX_VISIBLE = 3;
const ICONS = { success: "check", error: "alert", info: "info", warning: "alert" };

function ToastItem({ toast, depth, onDone }) {
  const { title, description, action, type } = toast;
  const duration = toast.duration === undefined ? (type === "error" ? null : type === "warning" ? 9000 : action ? 6000 : 4000) : toast.duration;
  const [leaving, setLeaving] = useState(null); // null | "fade" | "swipe"
  const [drag, setDrag] = useState(0);
  const root = useRef(null);
  const left = useRef(duration);
  const startedAt = useRef(0);
  const timer = useRef(null);
  const closing = useRef(false);
  const holds = useRef(new Set()); // "pointer" | "focus" | "hidden": the timer runs only while this is empty
  const gesture = useRef(null);

  const close = (reason, how = "fade") => {
    if (closing.current) return;
    closing.current = true;
    clearTimeout(timer.current);
    setLeaving(how);
    setTimeout(() => onDone(toast.id, reason), prefersReducedMotion() ? 0 : EXIT_MS);
  };
  const closeRef = useRef(close);
  closeRef.current = close;

  const run = () => {
    clearTimeout(timer.current);
    if (left.current == null || closing.current || holds.current.size) return;
    startedAt.current = Date.now();
    timer.current = setTimeout(() => closeRef.current("timeout"), left.current);
  };
  const hold = (why) => {
    if (left.current != null && !holds.current.size && !closing.current) {
      clearTimeout(timer.current);
      left.current = Math.max(800, left.current - (Date.now() - startedAt.current));
    }
    holds.current.add(why);
  };
  const release = (why) => {
    holds.current.delete(why);
    run();
  };

  useEffect(() => {
    const onExternal = (e) => e.detail === toast.id && closeRef.current("dismiss");
    window.addEventListener("toast:dismiss", onExternal);
    if (document.hidden) holds.current.add("hidden");
    run();
    const onVis = () => (document.hidden ? hold("hidden") : release("hidden"));
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("toast:dismiss", onExternal);
      document.removeEventListener("visibilitychange", onVis);
      clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Swipe right to dismiss: the toast follows the finger (transform only); past 80px or a quick flick it leaves, else it springs back
  const onPointerDown = (e) => {
    if (e.target.closest("button")) return;
    gesture.current = { x: e.clientX, t: Date.now(), id: e.pointerId };
    root.current?.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e) => {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    setDrag(Math.max(0, e.clientX - g.x));
  };
  const onPointerUp = (e) => {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    gesture.current = null;
    const dx = Math.max(0, e.clientX - g.x);
    const fast = dx / Math.max(1, Date.now() - g.t) > 0.6;
    if (dx > 80 || (fast && dx > 24)) close("dismiss", "swipe");
    else setDrag(0);
  };

  const style = {
    "--depth": depth,
    ...(drag ? { "--drag": `${drag}px` } : null),
  };
  return (
    <div
      ref={root}
      className="toast"
      role={type === "error" ? "alert" : "status"}
      aria-live={type === "error" ? "assertive" : "polite"}
      data-type={type}
      data-depth={depth}
      data-hidden={depth >= MAX_VISIBLE || undefined}
      data-leaving={leaving || undefined}
      data-dragging={(drag > 0 && !leaving) || undefined}
      style={style}
      onPointerEnter={() => hold("pointer")}
      onPointerLeave={() => release("pointer")}
      onFocus={() => hold("focus")}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && release("focus")}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <span className="toast__icon" aria-hidden="true">
        <Icon name={ICONS[type]} size={16} strokeWidth={2} />
      </span>
      <span className="toast__body">
        <span className="toast__title">{title}</span>
        {description && <span className="toast__desc">{description}</span>}
      </span>
      {action && (
        <button
          type="button"
          className="toast__action"
          onClick={() => {
            action.onClick?.();
            close("action");
          }}
        >
          {action.label}
        </button>
      )}
      <IconButton label="Dismiss notification" size="sm" onClick={() => close("dismiss")}>
        <Icon name="close" />
      </IconButton>
    </div>
  );
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const seq = useRef(0);
  const handlers = useRef(new Map());

  const onDone = useCallback((id, reason) => {
    setToasts((t) => t.filter((x) => x.id !== id));
    const cb = handlers.current.get(id);
    handlers.current.delete(id);
    cb?.(reason);
  }, []);

  const api = useMemo(() => {
    const toast = ({ title, message, description, type = "info", action, duration, onClose } = {}) => {
      const id = ++seq.current;
      if (onClose) handlers.current.set(id, onClose);
      setToasts((t) => [...t, { id, title: title ?? message, description, type, action, duration }]);
      return id;
    };
    const shortcut = (type) => (title, opts = {}) => toast({ ...opts, title, type });
    toast.success = shortcut("success");
    toast.error = shortcut("error");
    toast.info = shortcut("info");
    toast.warning = shortcut("warning");
    // Closing from outside plays the same exit: find the item through a custom event
    toast.dismiss = (id) => window.dispatchEvent(new CustomEvent("toast:dismiss", { detail: id }));
    return { toast };
  }, []);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toasts" role="region" aria-label="Notifications">
        {toasts.map((t, i) => (
          <ToastItem key={t.id} toast={t} depth={toasts.length - 1 - i} onDone={onDone} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}
