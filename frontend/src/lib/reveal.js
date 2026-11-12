// Scroll-in animation. Anything marked data-reveal (or a data-stagger group) starts
// out of sight and eases in the first time it is scrolled into view. The styles are
// in index.css; this only decides when.
//
//   <div data-reveal>            rises into place
//   <div data-reveal="left">     slides in from the left ("right", "pop" also exist)
//   <ul data-stagger>            its children arrive one after another
import { useEffect } from "react";

export function useScrollReveal() {
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return undefined;
    const root = document.documentElement;
    root.classList.add("reveal-on");
    const seen = new WeakSet();
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        e.target.setAttribute("data-revealed", "");
        io.unobserve(e.target);
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.01 });

    const scan = () => {
      document.querySelectorAll("[data-reveal], [data-stagger]").forEach((el) => {
        if (seen.has(el)) return;
        seen.add(el);
        if (el.hasAttribute("data-stagger")) Array.from(el.children).forEach((c, i) => c.style.setProperty("--i", i));
        io.observe(el);
      });
    };
    scan();
    // Pages and their content arrive after this runs (navigation, saved content
    // loading), so keep watching for new marked elements.
    let queued = 0;
    const mo = new MutationObserver(() => { cancelAnimationFrame(queued); queued = requestAnimationFrame(scan); });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { mo.disconnect(); io.disconnect(); cancelAnimationFrame(queued); root.classList.remove("reveal-on"); };
  }, []);
}
