import { useEffect } from "react";

// Scroll-linked behaviours shared by the sidebar, the memory panel and the message list.
// Native scrolling only: nothing here moves the scroll position or hijacks wheel / touch.

// ---- Sideways edge fades: sets data-fade-x="left | right | both | none" on a horizontal scroller (a wide table, a tab strip),
// so the reader can see there is more to scroll to. Only a direction that has more content gets a fade.
export function useEdgeFadeX(ref, deps = []) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    let raf = 0;
    const run = () => {
      raf = 0;
      const left = el.scrollLeft > 2;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
      el.dataset.fadeX = left && right ? "both" : left ? "left" : right ? "right" : "none";
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(run);
    };
    run();
    el.addEventListener("scroll", on, { passive: true });
    const ro = new ResizeObserver(on);
    ro.observe(el);
    [...el.children].forEach((c) => ro.observe(c));
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("scroll", on);
      ro.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, ...deps]);
}

// ---- Edge fades: sets data-fade="top | bottom | both | none" on the scroller, only for a direction that has more content.
export function useEdgeFade(ref, deps = []) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    let raf = 0;
    const run = () => {
      raf = 0;
      const up = el.scrollTop > 2;
      const down = el.scrollTop + el.clientHeight < el.scrollHeight - 2;
      el.dataset.fade = up && down ? "both" : up ? "top" : down ? "bottom" : "none";
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(run);
    };
    run();
    el.addEventListener("scroll", on, { passive: true });
    const ro = new ResizeObserver(on);
    ro.observe(el);
    [...el.children].forEach((c) => ro.observe(c));
    const mo = new MutationObserver(() => {
      [...el.children].forEach((c) => ro.observe(c));
      on();
    });
    mo.observe(el, { childList: true });
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("scroll", on);
      ro.disconnect();
      mo.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, ...deps]);
}

// ---- Sticky headers: sets data-stuck on any `selector` element that is pinned to the top of the scroller.
// (Compares the header's position with its own sticky offset, in one rAF per scroll. No layout writes.)
export function useStuck(ref, selector, deps = []) {
  useEffect(() => {
    const root = ref.current;
    if (!root) return undefined;
    let raf = 0;
    const run = () => {
      raf = 0;
      const rootTop = root.getBoundingClientRect().top;
      root.querySelectorAll(selector).forEach((el) => {
        const offset = parseFloat(getComputedStyle(el).top) || 0;
        const stuck = root.scrollTop > 0 && el.getBoundingClientRect().top <= rootTop + offset + 0.5;
        if (stuck) el.dataset.stuck = "";
        else delete el.dataset.stuck;
      });
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(run);
    };
    run();
    root.addEventListener("scroll", on, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      root.removeEventListener("scroll", on);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, selector, ...deps]);
}

// ---- Message rows reveal as they scroll into view.
// 1. Browsers with scroll-driven animations (Chrome / Edge 115+, Safari 26+): CSS only (animation-timeline: view()), data-reveal="css".
// 2. Others: an IntersectionObserver (threshold .15, rootMargin -40px) adds .is-visible once, then stops watching. data-reveal="io".
// 3. If neither can run, no data-reveal is set and every row simply stays visible (the hidden start state only exists under data-reveal).
export const supportsScrollTimeline = () =>
  typeof CSS !== "undefined" && !!CSS.supports && CSS.supports("animation-timeline: scroll()") && CSS.supports("animation-range: 0% 100%");

export function useRowReveal(scrollRef, contentRef, rowSelector = ".m-turn", deps = []) {
  useEffect(() => {
    const scroller = scrollRef.current;
    const content = contentRef.current;
    if (!scroller || !content) return undefined;
    if (supportsScrollTimeline()) {
      scroller.dataset.reveal = "css";
      return () => delete scroller.dataset.reveal;
    }
    if (typeof IntersectionObserver === "undefined") return undefined;
    let io;
    try {
      io = new IntersectionObserver(
        (entries) =>
          entries.forEach((e) => {
            if (!e.isIntersecting) return;
            e.target.classList.add("is-visible");
            io.unobserve(e.target);
          }),
        { root: scroller, threshold: 0.15, rootMargin: "-40px 0px -40px 0px" },
      );
    } catch {
      return undefined; // rows stay visible
    }
    scroller.dataset.reveal = "io";
    const watch = () => content.querySelectorAll(`${rowSelector}:not(.is-visible)`).forEach((el) => io.observe(el));
    watch();
    const mo = new MutationObserver(watch);
    mo.observe(content, { childList: true });
    return () => {
      io.disconnect();
      mo.disconnect();
      delete scroller.dataset.reveal;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollRef, contentRef, rowSelector, ...deps]);
}
