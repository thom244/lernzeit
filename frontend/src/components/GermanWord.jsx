import React from "react";
import { articleColor } from "@/lib/articleColors";

/**
 * Renders a German word with the article colored according to spec.
 * If the article is part of the word (e.g. "der Tisch"), colors only the article.
 * If no article present, returns plain text in inherited color.
 */
export function GermanWord({ word, article, baseWord, className = "", size = "md" }) {
  const art = (article || "").toLowerCase();
  const color = articleColor(art);

  let articlePart = "";
  let rest = word || "";
  if (art && rest.toLowerCase().startsWith(art + " ")) {
    articlePart = rest.slice(0, art.length);
    rest = rest.slice(art.length).replace(/^\s+/, "");
  } else if (art && baseWord) {
    articlePart = art;
    rest = baseWord;
  }

  const sizeCls = {
    sm: "text-sm",
    md: "text-base",
    lg: "text-xl",
    xl: "text-3xl sm:text-4xl",
  }[size];

  if (!articlePart) {
    return <span className={`${sizeCls} font-heading font-semibold ${className}`} style={color ? { color } : undefined}>{rest}</span>;
  }
  return (
    <span className={`${sizeCls} font-heading font-semibold ${className}`}>
      <span style={{ color }}>{articlePart}</span>
      <span> {rest}</span>
    </span>
  );
}

export function ArticleBadge({ article }) {
  const art = (article || "").toLowerCase();
  const color = articleColor(art);
  if (!color) return null;
  return (
    <span
      className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] uppercase tracking-[0.18em] font-bold text-white"
      style={{ backgroundColor: color }}
    >
      {art}
    </span>
  );
}
