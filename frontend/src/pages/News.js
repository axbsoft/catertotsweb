import React, { Suspense, lazy } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, CalendarDays } from "lucide-react";
import { PageHero } from "../components/Shared";
import NotFound from "./NotFound";
import { usePosts, usePost } from "../lib/content";
import { mediaUrl } from "../lib/api";
import { useSeo } from "../lib/seo";

// Only a post needs the Markdown renderer, so visitors to other pages never download it.
const Markdown = lazy(() => import("../components/Markdown"));

const fmt = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }) : "");

export function NewsList() {
  useSeo("News & Announcements", "Updates for Cater Tots families and schools, plus ideas for healthy school lunches.");
  const posts = usePosts();
  return (
    <div data-testid="page-news">
      <PageHero eyebrow="News" title="News & announcements" subtitle="Updates for our families and schools, and ideas for healthier lunches." testId="news-hero" />
      <section className="container-x pb-8">
        {posts.length === 0 ? (
          <p className="py-16 text-center text-stone-500">No news just yet — check back soon.</p>
        ) : (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3" data-stagger>
            {posts.map((p) => (
              <Link key={p.slug} to={`/news/${p.slug}`} data-testid="news-card"
                className="group card flex flex-col overflow-hidden shadow-sm transition-transform duration-150 hover:-translate-y-1 hover:shadow-soft">
                {p.cover
                  ? <img src={mediaUrl(p.cover)} alt="" loading="lazy" className="h-48 w-full object-cover" />
                  : <div className="grid h-48 place-items-center bg-brand-limeLight/40"><img src="/mascot/menu.webp" alt="" className="h-36 w-auto" onError={(e) => { e.currentTarget.style.display = "none"; }} /></div>}
                <div className="flex flex-1 flex-col p-6">
                  <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-brand-green"><CalendarDays className="h-3.5 w-3.5" /> {fmt(p.date)}</p>
                  <h2 className="mt-2 font-display text-xl font-bold leading-snug text-stone-900 group-hover:text-brand-greenDark">{p.title}</h2>
                  {p.excerpt && <p className="mt-2 flex-1 text-sm leading-relaxed text-stone-600">{p.excerpt}</p>}
                  <span className="mt-4 inline-flex items-center gap-1 text-sm font-bold text-brand-green">Read more <ArrowRight className="h-4 w-4" /></span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function NewsPost() {
  const { slug } = useParams();
  const { post, loading } = usePost(slug);
  useSeo(post ? post.title : "News", post ? post.excerpt : undefined);
  if (loading) return <div className="container-x py-32 text-center text-stone-400">Loading…</div>;
  if (!post) return <NotFound />;
  return (
    <article className="container-x max-w-3xl py-14" data-testid="page-news-post">
      <Link to="/news" className="inline-flex items-center gap-1.5 text-sm font-bold text-brand-green hover:text-brand-greenDark"><ArrowLeft className="h-4 w-4" /> All news</Link>
      <p className="mt-8 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-brand-green"><CalendarDays className="h-3.5 w-3.5" /> {fmt(post.date)}</p>
      <h1 className="mt-3 font-display text-4xl font-black leading-tight tracking-tight text-stone-900 sm:text-5xl">{post.title}</h1>
      {post.cover && <img src={mediaUrl(post.cover)} alt="" className="mt-8 max-h-[28rem] w-full rounded-4xl object-cover" />}
      <div className="mt-4"><Suspense fallback={null}><Markdown>{post.body}</Markdown></Suspense></div>
    </article>
  );
}
