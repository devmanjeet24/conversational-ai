import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { Button } from "../ui";
import { Section } from "./parts.jsx";

const num = (n) => Number(n || 0).toLocaleString("en-US");
// $0.0042 -> "$0.004", $1.2 -> "$1.20", nothing yet -> "$0.00"
export function money(v) {
  if (!v) return "$0.00";
  if (v < 0.001) return "< $0.001";
  return v < 1 ? `$${v.toFixed(3)}` : `$${v.toFixed(2)}`;
}
// 5400 seconds -> "about 2 hours"
export function waitText(sec) {
  if (sec < 90) return "about a minute";
  const min = Math.round(sec / 60);
  return min < 90 ? `about ${min} minutes` : `about ${Math.round(min / 60)} hours`;
}
const dayName = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

function LimitCard({ limit }) {
  if (!limit.limit) {
    return (
      <div className="us-card">
        <p className="us-card__title">Messages in the last 24 hours</p>
        <p className="us-big tnum">{num(limit.used)}</p>
        <p className="sp-hint">No daily limit is set on this server.</p>
      </div>
    );
  }
  const pct = Math.min(100, Math.round((limit.used / limit.limit) * 100));
  const level = limit.reached ? "reached" : pct >= 80 ? "warn" : "ok";
  return (
    <div className="us-card" data-level={level}>
      <p className="us-card__title" id="us-limit-l">Messages in the last 24 hours</p>
      <p className="us-big tnum">
        {num(limit.used)} <span className="us-of">of {num(limit.limit)}</span>
      </p>
      <div className="us-bar" role="progressbar" aria-labelledby="us-limit-l" aria-valuemin={0} aria-valuemax={limit.limit} aria-valuenow={Math.min(limit.used, limit.limit)}>
        <span style={{ width: `${pct}%` }} />
      </div>
      <p className="sp-hint" role="status">
        {limit.reached
          ? `Limit reached. The next message is free in ${waitText(limit.frees_in_seconds)}.`
          : pct >= 80
            ? `${num(limit.remaining)} left. Messages count for 24 hours after they are sent.`
            : `${num(limit.remaining)} left. Messages count for 24 hours after they are sent.`}
      </p>
    </div>
  );
}

function Chart({ days }) {
  const max = Math.max(1, ...days.map((d) => d.messages));
  return (
    <div className="us-chart">
      <p className="us-card__title" id="us-chart-l">Messages per day, last {days.length} days</p>
      <ul className="us-bars" aria-labelledby="us-chart-l">
        {days.map((d) => (
          <li key={d.date} className="us-col" title={`${dayName(d.date)}: ${d.messages} ${d.messages === 1 ? "message" : "messages"}`}>
            <span className="sr-only">{dayName(d.date)}: {d.messages} {d.messages === 1 ? "message" : "messages"}</span>
            <span className="us-col__n tnum" aria-hidden="true">{d.messages || ""}</span>
            <span className="us-col__bar" data-empty={d.messages === 0 || undefined} style={{ height: `${d.messages ? Math.max(6, (d.messages / max) * 100) : 0}%` }} aria-hidden="true" />
            <span className="us-col__d" aria-hidden="true">{new Date(`${d.date}T12:00:00`).toLocaleDateString(undefined, { weekday: "narrow" })}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Settings > Usage: where you stand against the daily limit, this month's totals and the last two weeks.
export default function UsageSection() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    setError("");
    api
      .usage()
      .then(setData)
      .catch((e) => setError(e.message || "Could not load usage."));
  }, []);
  useEffect(load, [load]);

  return (
    <Section title="Usage" description="What you have used. The message count is exact; tokens and cost are estimates.">
      {error && (
        <div className="us-error" role="alert">
          <p>{error}</p>
          <Button size="sm" onClick={load}>Try again</Button>
        </div>
      )}
      {!data && !error && <p className="sp-hint" role="status">Loading…</p>}
      {data && (
        <>
          <div className="us-grid">
            <LimitCard limit={data.limit} />
            <div className="us-card">
              <p className="us-card__title">{data.month_label}</p>
              <dl className="us-stats">
                <div><dt>Messages</dt><dd className="tnum">{num(data.month.messages)}</dd></div>
                <div><dt>Tokens</dt><dd className="tnum">{num(data.month.input_tokens + data.month.output_tokens)}</dd></div>
                <div><dt>Estimated cost</dt><dd className="tnum">{money(data.month.cost_usd)}</dd></div>
              </dl>
              <p className="sp-hint">{num(data.month.input_tokens)} in, {num(data.month.output_tokens)} out. Includes the background calls that build memory.</p>
            </div>
          </div>
          <Chart days={data.days} />
          <p className="sp-hint us-note">
            Tokens come from the AI provider when it reports them, otherwise they are counted here. Cost = tokens x the prices set on the server
            (Gemini {data.prices_per_million_tokens.gemini.model}: ${data.prices_per_million_tokens.gemini.input} in / ${data.prices_per_million_tokens.gemini.output} out,
            Groq {data.prices_per_million_tokens.groq.model}: ${data.prices_per_million_tokens.groq.input} in / ${data.prices_per_million_tokens.groq.output} out, per million tokens).
            Your provider's dashboard has the real bill.
          </p>
        </>
      )}
    </Section>
  );
}
