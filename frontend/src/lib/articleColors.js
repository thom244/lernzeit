export const ARTICLE_COLORS = {
  der: "#0062a3",
  die: "#c82936",
  das: "#407531",
};

export function articleColor(article) {
  return ARTICLE_COLORS[(article || "").toLowerCase()] || null;
}
