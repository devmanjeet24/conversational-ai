import { useCallback, useEffect, useRef, useState } from "react";
import { scrollBehavior } from "../motion.js";

// Follow the stream only while the reader is within 80px of the bottom. Scrolling up (wheel, touch, keys, or the
// scroll position itself) stops following at once and `away` turns on, which shows the "New messages" pill.
// Heights are watched with a ResizeObserver, so growing code blocks, images and late layout all keep up.
// The browser's own scroll anchoring is off (overflow-anchor: none in messages.css); while the reader is NOT following the
// stream the hook anchors by hand: the first visible turn keeps its distance from the top when something above it resizes.
// `far` (more than 240px above the bottom) drives the "Jump to latest" pill.
const NEAR = 80;
const FAR = 240;
const UP_KEYS = new Set(["PageUp", "ArrowUp", "Home"]);

export function useAutoscroll(scrollRef, contentRef) {
  const stick = useRef(true);
  const lastTop = useRef(0);
  const lastH = useRef(0);
  const [away, setAway] = useState(false);
  const [far, setFar] = useState(false);
  const anchor = useRef(null); // { el, off }: first turn that reaches into the viewport, and its distance from the scroller's top
  const anchorRaf = useRef(0);

  const distance = (el) => el.scrollHeight - el.scrollTop - el.clientHeight;

  const scrollToBottom = useCallback((behavior = "auto") => {
    const el = scrollRef.current;
    if (!el) return;
    stick.current = true;
    setAway(false);
    el.scrollTo({ top: el.scrollHeight, behavior: scrollBehavior(behavior) });
  }, [scrollRef]);

  // Remember which turn sits at the top of the viewport (binary search: a handful of rect reads, not one per turn)
  const markAnchor = useCallback(() => {
    anchorRaf.current = 0;
    const el = scrollRef.current;
    const kids = contentRef.current?.children;
    if (!el || !kids || !kids.length) return;
    const top = el.getBoundingClientRect().top;
    let lo = 0;
    let hi = kids.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (kids[mid].getBoundingClientRect().bottom > top + 1) hi = mid;
      else lo = mid + 1;
    }
    anchor.current = { el: kids[lo], off: kids[lo].getBoundingClientRect().top - top };
  }, [scrollRef, contentRef]);

  // The reader takes over: anchor on what they are looking at right now
  const release = useCallback(() => {
    stick.current = false;
    markAnchor();
  }, [markAnchor]);

  // Re-read the position after the app moved it (restoring a chat's saved scroll)
  const sync = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    lastTop.current = el.scrollTop;
    lastH.current = el.scrollHeight;
    stick.current = distance(el) <= NEAR;
    setAway(false);
    setFar(distance(el) > FAR);
    markAnchor();
  }, [scrollRef, markAnchor]);

  const onScroll = useCallback((e) => {
    const el = e.currentTarget;
    const top = el.scrollTop;
    if (top < lastTop.current - 1) stick.current = false; // moved up: the reader is in charge
    else if (distance(el) <= NEAR) {
      stick.current = true;
      setAway(false);
    }
    lastTop.current = top;
    setFar(distance(el) > FAR);
    if (!anchorRaf.current) anchorRaf.current = requestAnimationFrame(markAnchor);
  }, [markAnchor]);

  useEffect(() => {
    const el = scrollRef.current;
    const content = contentRef.current;
    if (!el || !content) return undefined;
    const onWheel = (e) => e.deltaY < 0 && release();
    const onTouch = (() => {
      let y = 0;
      return {
        start: (e) => { y = e.touches[0].clientY; },
        move: (e) => { if (e.touches[0].clientY > y + 2) release(); y = e.touches[0].clientY; }, // finger moves down = content scrolls up
      };
    })();
    const onKey = (e) => UP_KEYS.has(e.key) && release();
    el.addEventListener("wheel", onWheel, { passive: true });
    el.addEventListener("touchstart", onTouch.start, { passive: true });
    el.addEventListener("touchmove", onTouch.move, { passive: true });
    el.addEventListener("keydown", onKey);
    const ro = new ResizeObserver(() => {
      const grew = el.scrollHeight > lastH.current;
      lastH.current = el.scrollHeight;
      if (stick.current) el.scrollTop = el.scrollHeight;
      else {
        if (grew) setAway(true);
        const a = anchor.current;
        if (a?.el.isConnected) {
          const delta = a.el.getBoundingClientRect().top - el.getBoundingClientRect().top - a.off;
          if (Math.abs(delta) > 0.5) el.scrollTop += delta; // something above the anchor changed size: keep the reader's place
        }
      }
      setFar(distance(el) > FAR);
    });
    ro.observe(content);
    return () => {
      cancelAnimationFrame(anchorRaf.current);
      ro.disconnect();
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchstart", onTouch.start);
      el.removeEventListener("touchmove", onTouch.move);
      el.removeEventListener("keydown", onKey);
    };
  }, [scrollRef, contentRef, release]);

  return { onScroll, away, far, scrollToBottom, sync, stickRef: stick };
}
