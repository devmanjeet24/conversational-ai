import { useEffect, useRef, useState } from "react";
import { Icon, IconButton, Switch } from "../ui";
import { motionOverride, setMotionOverride } from "../motion.js";
import { ThemeSegmented, useTheme } from "../theme";
import "./settings.css";

// Minimal settings dialog: today it only holds Appearance. Uses the native <dialog>, so focus is
// trapped, Esc closes it, and focus returns to the button that opened it.
export default function SettingsDialog({ open, onClose }) {
  const ref = useRef(null);
  const { preference, resolved } = useTheme();
  const [reduced, setReduced] = useState(motionOverride);
  const osReduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="ui-dialog settings"
      aria-labelledby="settings-title"
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="settings__head">
        <h2 id="settings-title" className="display settings__title">
          Settings
        </h2>
        <IconButton label="Close settings" onClick={onClose}>
          <Icon name="close" />
        </IconButton>
      </div>
      <section className="settings__section" aria-labelledby="settings-appearance">
        <h3 id="settings-appearance" className="label">
          Appearance
        </h3>
        <ThemeSegmented label="Theme" />
        <p className="settings__hint">
          {preference === "system" ? `System follows your device. Showing ${resolved} now.` : `Always ${resolved}, whatever your device uses.`}
        </p>
      </section>
      <section className="settings__section" aria-labelledby="settings-motion">
        <h3 id="settings-motion" className="label">
          Motion
        </h3>
        <div className="settings__row">
          <label htmlFor="reduce-motion">Reduce motion</label>
          <Switch
            id="reduce-motion"
            checked={reduced || osReduced}
            disabled={osReduced}
            onChange={(on) => {
              setMotionOverride(on);
              setReduced(on);
            }}
          />
        </div>
        <p className="settings__hint">
          {osReduced ? "Your device already asks for reduced motion, so it is always on." : "Removes movement and keeps short fades only. Saved on this device."}
        </p>
      </section>
    </dialog>
  );
}
