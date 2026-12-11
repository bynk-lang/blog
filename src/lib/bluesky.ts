// The blog's Bluesky account: linked from the header (astro.config.mjs) and
// the end of each post (src/components/PostShare.astro), and the account
// scripts/post-to-bluesky.mjs signs in as. Change the handle here alone.
export const BLUESKY_HANDLE = "bynk-lang.bsky.social";
export const blueskyProfile = `https://bsky.app/profile/${BLUESKY_HANDLE}`;
