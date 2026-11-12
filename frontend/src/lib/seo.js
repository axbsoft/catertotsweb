// Per-page title and description. The site is a single HTML file, so without this
// every page showed the same title in the browser tab and in search results.
import { useEffect } from "react";

const SITE = "Cater Tots";
const setMeta = (selector, attr, value) => {
  let el = document.head.querySelector(selector);
  if (!el) {
    el = document.createElement("meta");
    const [, key, name] = selector.match(/\[(\w+)="([^"]+)"\]/);
    el.setAttribute(key, name);
    document.head.appendChild(el);
  }
  el.setAttribute(attr, value);
};

export function useSeo(title, description) {
  useEffect(() => {
    const full = title ? `${title} | ${SITE}` : `${SITE} | Great Meals for Growing Minds`;
    document.title = full;
    setMeta('meta[property="og:title"]', "content", full);
    if (description) {
      setMeta('meta[name="description"]', "content", description);
      setMeta('meta[property="og:description"]', "content", description);
    }
    let link = document.head.querySelector('link[rel="canonical"]');
    if (!link) { link = document.createElement("link"); link.rel = "canonical"; document.head.appendChild(link); }
    link.href = window.location.origin + window.location.pathname;
  }, [title, description]);
}
