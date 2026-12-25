import { useState } from "react";
import { Segmented, Switch } from "../ui";
import { useTheme } from "../theme";
import { motionOverride, setMotionOverride } from "../motion.js";
import { ACCENTS, TEXT_MAX, TEXT_MIN, setPrefs, usePrefs } from "../prefs.js";
import { RingGroup, Row, Section } from "./parts.jsx";

const THEME_LABEL = { light: "Light", system: "System", dark: "Dark" };
const THEME_OPTIONS = ["light", "system", "dark"].map((value) => ({ value, label: THEME_LABEL[value] }));

// A tiny app drawn with that theme's own tokens (a nested data-theme re-scopes them): sidebar strip, title bar, two message lines, accent dot.
function MiniUi({ theme }) {
  return (
    <span className="sp-mini" data-theme={theme} aria-hidden="true">
      <span className="sp-mini__side" />
      <span className="sp-mini__main">
        <span className="sp-mini__bar" />
        <span className="sp-mini__line" />
        <span className="sp-mini__line sp-mini__line--short" />
        <span className="sp-mini__dot" />
      </span>
    </span>
  );
}

function ThemeThumb({ value }) {
  return (
    <span className="sp-thumb">
      {value === "system" ? (
        <span className="sp-thumb__split">
          <span className="sp-thumb__half"><MiniUi theme="light" /></span>
          <span className="sp-thumb__half sp-thumb__half--r"><MiniUi theme="dark" /></span>
        </span>
      ) : (
        <MiniUi theme={value} />
      )}
      <span className="sp-thumb__label">{THEME_LABEL[value]}</span>
    </span>
  );
}

export default function AppearanceSection() {
  const { preference, setPreference } = useTheme();
  const prefs = usePrefs();
  const [reduced, setReduced] = useState(motionOverride);
  const osReduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  return (
    <Section title="Appearance">
      <Row label="Theme" hint="System follows your device." stack>
        <RingGroup
          className="sp-ring--theme"
          label="Theme"
          options={THEME_OPTIONS}
          value={preference}
          onChange={(v, el) => setPreference(v, el)}
          render={(o) => <ThemeThumb value={o.value} />}
        />
      </Row>
      <Row label="Accent colour" hint="Used for the main button, links and the active marker.">
        <div className="sp-swatches" role="radiogroup" aria-label="Accent colour">
          {ACCENTS.map((a) => (
            <button
              key={a.id}
              type="button"
              role="radio"
              aria-checked={prefs.accent === a.id}
              aria-label={a.label}
              title={a.label}
              className="ui-sp-swatch"
              data-accent={a.id}
              onClick={() => setPrefs({ accent: a.id })}
            />
          ))}
        </div>
      </Row>
      <Row id="sp-size" label="Text size" hint={`Interface text, ${TEXT_MIN} to ${TEXT_MAX}px.`} stack>
        <div className="sp-size">
          <input
            id="sp-size"
            type="range"
            className="ui-sp-range"
            min={TEXT_MIN}
            max={TEXT_MAX}
            step="1"
            value={prefs.textSize}
            aria-valuetext={`${prefs.textSize} pixels`}
            onChange={(e) => setPrefs({ textSize: Number(e.target.value) })}
          />
          <output className="tnum" htmlFor="sp-size">{prefs.textSize}px</output>
        </div>
        <p className="sp-sample" aria-label="Sample text">The quick brown fox jumps over the lazy dog.</p>
      </Row>
      <Row label="Message density" hint="How much space sits between messages.">
        <Segmented
          label="Message density"
          size="sm"
          options={[{ value: "comfortable", label: "Comfortable" }, { value: "compact", label: "Compact" }]}
          value={prefs.density}
          onChange={(density) => setPrefs({ density })}
        />
      </Row>
      <Row id="show-steps" label="Show how I answer" hint="A row of six steps above each new reply: message, context, lookup, reason, stream, remember. Saved on this device.">
        <Switch id="show-steps" label="Show how I answer" checked={prefs.showSteps} onChange={(showSteps) => setPrefs({ showSteps })} />
      </Row>
      <Row id="reduce-motion" label="Reduce motion" hint={osReduced ? "Your device already asks for reduced motion, so it is always on." : "Removes movement and keeps short fades. Saved on this device."}>
        <Switch
          id="reduce-motion"
          label="Reduce motion"
          checked={reduced || osReduced}
          disabled={osReduced}
          onChange={(on) => {
            setMotionOverride(on);
            setReduced(on);
          }}
        />
      </Row>
    </Section>
  );
}
