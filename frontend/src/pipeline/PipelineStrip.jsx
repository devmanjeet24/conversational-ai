import { useMemo, useState } from "react";
import { Icon } from "../ui";
import { STATE_WORD, detailLine, stepStates } from "./steps.js";

// "How I answered": the six steps of one reply (message, context, lookup, reason, stream, remember), lit up as the server finishes each.
// Press a finished step to read what it did. One line below always says what is happening or what happened last.
export default function PipelineStrip({ stages, live, tool = null }) {
  const steps = useMemo(() => stepStates(stages), [stages]);
  const [picked, setPicked] = useState(null);
  const line = detailLine(steps, picked, live ? tool : null);

  return (
    <div className="pipe" role="group" aria-label="How this answer was made" data-live={live || undefined}>
      <ol className="pipe__steps">
        {steps.map((s, i) => {
          const finished = s.state === "done" || s.state === "failed";
          return (
            <li key={s.name} className="pipe__item" data-state={s.state}>
              <button
                type="button"
                className="pipe__step"
                aria-current={s.state === "active" ? "step" : undefined}
                aria-pressed={finished ? picked === s.name : undefined}
                aria-disabled={finished ? undefined : true}
                aria-label={`Step ${i + 1} of ${steps.length}, ${s.label}: ${STATE_WORD[s.state]}${s.detail ? `. ${s.detail}` : ""}`}
                onClick={() => finished && setPicked((p) => (p === s.name ? null : s.name))}
              >
                <span className="pipe__dot">
                  <Icon name={s.state === "failed" ? "alert" : s.icon} />
                </span>
                <span className="pipe__label" aria-hidden="true">{s.label}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <p className="pipe__line" aria-live="polite">{line}</p>
    </div>
  );
}
