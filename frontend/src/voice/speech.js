import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

// Voice, with the browser's own tools (no server, no cost): speaking to type (SpeechRecognition) and reading a reply aloud
// (speechSynthesis). Where a browser has no support the buttons are simply not shown.
//
// Note for the privacy-minded: in Chrome, speech recognition sends the audio to Google's servers (that is the browser doing it, not
// this app). Reading aloud stays on the computer.

const Recognition = typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : undefined;
export const dictationSupported = () => !!(typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition));
export const readAloudSupported = () => typeof window !== "undefined" && "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance === "function";

// ---------- pure helpers (unit tested) ----------

// What was already typed, then what was said: one space between them, no doubled spaces
export function joinTranscript(base, said) {
  const s = (said || "").trim();
  if (!s) return base;
  if (!base || /\s$/.test(base)) return base + s;
  return `${base} ${s}`;
}

// Hindi (Devanagari) text is read with a Hindi voice, anything else with the browser's language
export function langFor(text, fallback = typeof navigator !== "undefined" ? navigator.language : "en-US") {
  return /[ऀ-ॿ]/.test(text || "") ? "hi-IN" : fallback || "en-US";
}

// Long text is spoken in pieces: Chrome stops a single long utterance after about fifteen seconds
export function chunkText(text, max = 180) {
  const out = [];
  for (const para of String(text || "").split(/\n+/)) {
    const sentences = para.split(/(?<=[.!?।])\s+/);
    let cur = "";
    const push = () => {
      if (cur.trim()) out.push(cur.trim());
      cur = "";
    };
    for (const s of sentences) {
      if (s.length > max) {
        push();
        let piece = "";
        for (const w of s.split(/\s+/)) {
          if (piece && (piece + " " + w).length > max) {
            out.push(piece);
            piece = w;
          } else piece = piece ? `${piece} ${w}` : w;
        }
        if (piece) out.push(piece);
      } else if (cur && (cur + " " + s).length > max) {
        push();
        cur = s;
      } else cur = cur ? `${cur} ${s}` : s;
    }
    push();
  }
  return out;
}

// The words of a rendered reply, without code (nobody wants a program read out): code becomes "code block"
export function speakableText(el) {
  if (!el) return "";
  const clone = el.cloneNode(true);
  clone.querySelectorAll("pre, .code").forEach((c) => c.replaceWith(document.createTextNode(" Code block. ")));
  clone.querySelectorAll("button, svg, [aria-hidden='true']").forEach((c) => c.remove());
  // innerText only separates paragraphs and list items when the element is laid out, so measure it off screen
  const holder = Object.assign(document.createElement("div"), { ariaHidden: "true" });
  holder.style.cssText = "position:fixed;left:-9999px;top:0;width:600px;";
  holder.appendChild(clone);
  document.body.appendChild(holder);
  const text = clone.innerText;
  holder.remove();
  return text.replace(/\s*\n\s*/g, "\n").trim();
}

// ---------- reading aloud: one reply at a time, shared by every button ----------
let speakingId = null;
const listeners = new Set();
const setSpeaking = (id) => {
  speakingId = id;
  listeners.forEach((l) => l());
};
const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function stopReading() {
  if (!readAloudSupported()) return;
  window.speechSynthesis.cancel();
  setSpeaking(null);
}

function startReading(id, text) {
  const pieces = chunkText(text);
  if (!pieces.length) return;
  window.speechSynthesis.cancel();
  setSpeaking(id);
  const lang = langFor(text);
  pieces.forEach((piece, i) => {
    const u = new window.SpeechSynthesisUtterance(piece);
    u.lang = lang;
    const last = i === pieces.length - 1;
    u.onend = () => last && speakingId === id && setSpeaking(null);
    u.onerror = () => speakingId === id && setSpeaking(null); // includes "canceled" when another reply starts or Stop is pressed
    window.speechSynthesis.speak(u);
  });
}

// For one reply's button: [isReading, toggle]. `getText` is read when the button is pressed.
export function useReadAloud(id, getText) {
  const current = useSyncExternalStore(subscribe, () => speakingId);
  const mine = current === id;
  useEffect(() => () => mine && stopReading(), [mine]); // the reply went away (chat switched): stop talking
  const toggle = useCallback(() => (mine ? stopReading() : startReading(id, getText())), [mine, id, getText]);
  return [mine, toggle];
}

// ---------- speaking to type ----------
const ERRORS = {
  "not-allowed": "The microphone is blocked. Allow it for this site in the browser's address bar, then try again.",
  "service-not-allowed": "The microphone is blocked. Allow it for this site in the browser's address bar, then try again.",
  "audio-capture": "No microphone was found.",
  network: "Voice typing needs an internet connection (the browser sends your voice to its speech service).",
  "language-not-supported": "Voice typing does not support your language in this browser.",
};

// onText(fn): called with the whole new text (what was there + what was said). Returns { listening, error, toggle, stop, abort }.
//   stop()   stop listening, keep what was heard      abort()   stop at once and drop anything still on its way (used when sending)
export function useDictation({ value, onText, lang }) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const rec = useRef(null);
  const base = useRef("");
  const ignore = useRef(false);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;
  const valueRef = useRef(value);
  valueRef.current = value;

  const finish = useCallback(() => {
    rec.current = null;
    setListening(false);
  }, []);

  const start = useCallback(() => {
    if (rec.current || !dictationSupported()) return;
    const R = window.SpeechRecognition || window.webkitSpeechRecognition;
    const r = new R();
    r.lang = lang || (typeof navigator !== "undefined" ? navigator.language : "en-US") || "en-US";
    r.continuous = true;
    r.interimResults = true;
    base.current = valueRef.current;
    ignore.current = false;
    setError("");
    r.onresult = (e) => {
      if (ignore.current) return;
      let said = "";
      for (let i = 0; i < e.results.length; i++) said += e.results[i][0].transcript;
      onTextRef.current(joinTranscript(base.current, said));
    };
    r.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return; // silence ends the session quietly
      setError(ERRORS[e.error] || "Voice typing stopped unexpectedly.");
    };
    r.onend = finish;
    rec.current = r;
    try {
      r.start();
      setListening(true);
    } catch {
      rec.current = null;
      setError("Voice typing could not start. Try again.");
    }
  }, [lang, finish]);

  const stop = useCallback(() => rec.current?.stop(), []);
  const abort = useCallback(() => {
    ignore.current = true;
    rec.current?.abort();
    finish();
  }, [finish]);
  const toggle = useCallback(() => (rec.current ? stop() : start()), [start, stop]);
  useEffect(() => () => rec.current?.abort(), []);
  return { listening, error, clearError: () => setError(""), toggle, stop, abort };
}
