// Content staff can edit, with the site's built-in version as the fallback.
//
// Every page renders at once from what is bundled with the site, then swaps in the
// saved version if the API has one. So the site never shows a spinner or an empty
// page because the database is slow, unreachable or not set up yet.
import { useEffect, useState } from "react";
import { api } from "./api";
import { MENU_CATEGORIES, FAQS } from "./data";
import { EMERGENCY_DEFAULT, NOTICE_DEFAULT } from "./site";
import SEED_FAQS from "./seed/faqs.json";
import SEED_POSTS from "./seed/posts.json";

// The six short questions already on the site lead; the 18 from the previous site's
// FAQ page follow. Home and Contact preview the first six.
const BUILT_IN_FAQS = [
  ...FAQS.map((f, i) => ({ audience: i === 3 || i === 5 ? "school" : "parent", q: f.q, a: f.a })),
  ...SEED_FAQS,
];

export const BUILT_IN = {
  menu: { categories: MENU_CATEGORIES },
  faqs: { items: BUILT_IN_FAQS },
  emergency: EMERGENCY_DEFAULT,
  notice: NOTICE_DEFAULT,
};

// The last saved version each visitor's browser has seen, so a returning visitor
// gets the current menu and prices straight away instead of the built-in ones for a
// moment first. The server is still asked every time and its answer always wins.
const STORE = "ct_content_";
const remember = (key, value) => { try { value === null ? localStorage.removeItem(STORE + key) : localStorage.setItem(STORE + key, JSON.stringify(value)); } catch { /* storage unavailable */ } };
const recall = (key) => { try { const v = localStorage.getItem(STORE + key); return v ? JSON.parse(v) : null; } catch { return null; } };

export function useContent(key) {
  const [data, setData] = useState(() => recall(key) || BUILT_IN[key]);
  useEffect(() => {
    let live = true;
    api(`/content/${key}`)
      .then((r) => { remember(key, r.data); if (live) setData(r.data); })
      .catch((e) => {
        // 404 = nothing is saved for this section: show the built-in content and
        // forget any older copy. Any other failure (offline, no database) keeps
        // whatever the visitor already has.
        if (e.status === 404) { remember(key, null); if (live) setData(BUILT_IN[key]); }
      });
    return () => { live = false; };
  }, [key]);
  return data;
}

// News. Until staff take over the posts (by importing, adding or deleting one), the
// site shows the posts carried over from the previous website.
export const SEED_NEWS = SEED_POSTS;
const byDate = (a, b) => (a.date < b.date ? 1 : -1);

export function usePosts() {
  const [posts, setPosts] = useState(() => recall("posts") || [...SEED_POSTS].sort(byDate));
  useEffect(() => {
    let live = true;
    api("/posts")
      .then((r) => {
        const next = r.started ? r.posts : [...SEED_POSTS].sort(byDate);
        remember("posts", r.started ? r.posts : null);
        if (live) setPosts(next);
      })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  return posts;
}

export function usePost(slug) {
  const seed = SEED_POSTS.find((p) => p.slug === slug);
  const [state, setState] = useState({ post: seed || null, loading: !seed });
  useEffect(() => {
    let live = true;
    api(`/posts/${slug}`)
      .then((p) => live && setState({ post: p, loading: false }))
      .catch(async (e) => {
        if (!live) return;
        // Not in the database. Show the carried-over post only while staff have not
        // taken over the news — once they have, a missing post is really gone.
        let started = false;
        if (e.status === 404) { try { started = (await api("/posts")).started; } catch { /* keep seed */ } }
        if (live) setState({ post: started ? null : seed || null, loading: false });
      });
    return () => { live = false; };
  }, [slug]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}
