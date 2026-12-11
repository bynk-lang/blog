// The blog's Bluesky account: linked from the header (astro.config.mjs) and
// the end of each post (src/components/PostShare.astro). The workflow that
// posts new posts there (.github/workflows/bluesky.yml) signs in as it too.
export const BLUESKY_HANDLE = "bynk-lang.bsky.social";
export const blueskyProfile = `https://bsky.app/profile/${BLUESKY_HANDLE}`;
