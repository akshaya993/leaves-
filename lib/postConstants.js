// lib/postConstants.js
// -----------------------------------------------------------------------------
// SHARED BY THE BROWSER AND THE SERVER. This file must NEVER import anything -
// the same hard rule as the other *Constants.js files (the feed card runs in
// the browser, the routes run on the server, and both must agree on the
// reaction set and the limits).
// -----------------------------------------------------------------------------

// One reaction per person per post (the post_reactions PRIMARY KEY). Tapping
// the active one clears it; tapping another switches it.
export const REACTIONS = ["like", "celebrate", "heart"];

export const REACTION_OPTIONS = [
  { value: "like", emoji: "👍", label: "Like" },
  { value: "celebrate", emoji: "🎉", label: "Celebrate" },
  { value: "heart", emoji: "❤️", label: "Heart" },
];

export const DESCRIPTION_MAX = 2000;
export const COMMENT_MAX = 500;
export const IMAGE_MAX_BYTES = 8 * 1024 * 1024; // 8 MB before compression
export const FEED_PAGE = 10;                     // posts per fetch (keyset)
export const COMMENTS_PAGE = 50;

/**
 * "3h ago" / "2d ago" - the feed's relative timestamp. Tiny and shared so the
 * feed and the history grid can never drift on wording.
 */
export function relativeTime(isoString) {
  const then = new Date(isoString).getTime();
  if (Number.isNaN(then)) return "";
  const seconds = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(then).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}
