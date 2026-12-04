import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Icon, IconButton } from "../ui";
import "./toast.css";

// toast({ message, action: { label, onClick }, duration = 5000, onClose(reason) }) -> id
//   reason: "timeout" | "dismiss" | "action"      The timer pauses while the toast is hovered or focused.
const ToastContext = createContext(null);
export const useToast = () => useContext(ToastContext);

const EXIT_MS = 160;

function ToastItem({ toast, onDone }) {
  const { message, action, duration } = toast;
  const [leaving, setLeaving] = useState(false);
  const left = useRef(duration);
  const startedAt = useRef(0);
  const timer = useRef(null);
  const closing = useRef(false);

  const close = (reason) => {
    if (closing.current) return;
    closing.current = true;
    clearTimeout(timer.current);
    setLeaving(true);
    setTimeout(() => onDone(toast.id, reason), EXIT_MS);
  };
  const closeRef = useRef(close);
  closeRef.current = close;

  const start = () => {
    clearTimeout(timer.current);
    startedAt.current = Date.now();
    timer.current = setTimeout(() => closeRef.current("timeout"), left.current);
  };
  const pause = () => {
    if (closing.current) return;
    clearTimeout(timer.current);
    left.current = Math.max(800, left.current - (Date.now() - startedAt.current));
  };

  useEffect(() => {
    start();
    return () => clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      className="toast"
      role="status"
      data-leaving={leaving || undefined}
      onPointerEnter={pause}
      onPointerLeave={() => !closing.current && start()}
      onFocus={pause}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && !closing.current && start()}
    >
      <span className="toast__msg">{message}</span>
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

  const toast = useCallback(({ message, action, duration = 5000, onClose }) => {
    const id = ++seq.current;
    if (onClose) handlers.current.set(id, onClose);
    setToasts((t) => [...t, { id, message, action, duration }]);
    return id;
  }, []);

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toasts" role="region" aria-label="Notifications">
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} onDone={onDone} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}
