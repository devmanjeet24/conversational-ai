import { useCallback, useEffect, useRef, useState } from "react";

// Follow the stream only while the reader is within 80px of the bottom. Scrolling up (wheel, touch, keys, or the
// scroll position itself) stops following at once and `away` turns on, which shows the "New messages" pill.
// Heights are watched with a ResizeObserver, so growing code blocks, images and late layout all keep up.
const NEAR = 80;
const UP_KEYS = new Set(["PageUp", "ArrowUp", "Home"]);

export function useAutoscroll(scrollRef, contentRef) {
  const stick = useRef(true);
  const lastTop = useRef(0);
  const lastH = useRef(0);
  const [away, setAway] = useState(false);

  const distance = (el) => el.scrollHeight - el.scrollTop - el.clientHeight;

  const release = useCallback(() => {
    stick.current = false;
  }, []);

  const scrollToBottom = useCallback((behavior = "auto") => {
    const el = scrollRef.current;
    if (!el) return;
    stick.current = true;
    setAway(false);
    el.scrollTo({ top: el.scrollHeight, behavior });
  }, [scrollRef]);

  // Re-read the position after the app moved it (restoring a chat's saved scroll)
  const sync = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    lastTop.current = el.scrollTop;
    lastH.current = el.scrollHeight;
    stick.current = distance(el) <= NEAR;
    setAway(false);
  }, [scrollRef]);

  const onScroll = useCallback((e) => {
    const el = e.currentTarget;
    const top = el.scrollTop;
    if (top < lastTop.current - 1) stick.current = false; // moved up: the reader is in charge
    else if (distance(el) <= NEAR) {
      stick.current = true;
      setAway(false);
    }
    lastTop.current = top;
  }, []);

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
      else if (grew) setAway(true);
    });
    ro.observe(content);
    return () => {
      ro.disconnect();
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchstart", onTouch.start);
      el.removeEventListener("touchmove", onTouch.move);
      el.removeEventListener("keydown", onKey);
    };
  }, [scrollRef, contentRef, release]);

  return { onScroll, away, scrollToBottom, sync, stickRef: stick };
}
