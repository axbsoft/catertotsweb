import React from "react";
import ReactMarkdown from "react-markdown";
import { Link } from "react-router-dom";

// News posts are written in Markdown. react-markdown never renders raw HTML, so
// nothing typed into a post can inject markup or script into the page.
const components = {
  a: ({ href = "", children }) =>
    href.startsWith("/") && !href.startsWith("/docs/") && !href.startsWith("/api/")
      ? <Link to={href} className="font-semibold text-brand-green underline underline-offset-2 hover:text-brand-greenDark">{children}</Link>
      : <a href={href} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand-green underline underline-offset-2 hover:text-brand-greenDark">{children}</a>,
  h2: ({ children }) => <h2 className="mt-10 font-display text-2xl font-extrabold text-stone-900">{children}</h2>,
  h3: ({ children }) => <h3 className="mt-8 font-display text-xl font-bold text-stone-900">{children}</h3>,
  p: ({ children }) => <p className="mt-5 leading-relaxed text-stone-700">{children}</p>,
  ul: ({ children }) => <ul className="mt-5 list-disc space-y-2 pl-6 text-stone-700">{children}</ul>,
  ol: ({ children }) => <ol className="mt-5 list-decimal space-y-2 pl-6 text-stone-700">{children}</ol>,
  img: ({ src, alt }) => <img src={src} alt={alt || ""} loading="lazy" className="mt-6 w-full rounded-3xl" />,
  blockquote: ({ children }) => <blockquote className="mt-6 border-l-4 border-brand-lime pl-5 italic text-stone-600">{children}</blockquote>,
};

export default function Markdown({ children }) {
  return <ReactMarkdown components={components}>{children || ""}</ReactMarkdown>;
}
