#!/usr/bin/env node
// Posts each newly published blog post to the blog's Bluesky account, as a
// link card with the post's social preview image. Run by
// .github/workflows/bluesky.yml; see README.md, "Posting to Bluesky".
//
// A post is new when its date has come and is today or one of the WINDOW_DAYS
// days before (whole days: posts are dated midnight UTC).
// Its page must also be live on the site: the daily deploy publishes a
// scheduled post on its date (.github/workflows/deploy.yml), so a post whose
// deploy hasn't run yet waits for the next run. The window stops the first run
// (or a run after a long gap) from posting the whole back catalogue.
//
// It never posts the same post twice: before posting, it reads the account's
// recent posts and skips any blog post one of them already links to. So it is
// safe to run as often as you like, and to post a post by hand first.
//
// Environment:
//   BLUESKY_APP_PASSWORD  an app password for it; without one, a dry run
//   BLUESKY_SERVICE       its PDS (default https://bsky.social)
//   BLOG_SITE, BLOG_BASE  where the blog is served, as for the build
//   WINDOW_DAYS           how many days before today a post may be dated and
//                         still be new (default 2)
//   DRY_RUN               any value but "" or "false": say what would be
//                         posted, and post nothing
//   POST_SLUG             post this post only (its file name without .md),
//                         whatever its date, unless it's already posted
import { readdir, readFile } from "node:fs/promises";
// The account's handle, shared with the site's links to it. Node 24 runs
// TypeScript with no types to strip, so it can import this file as it is.
import { BLUESKY_HANDLE } from "../src/lib/bluesky.ts";

const handle = BLUESKY_HANDLE;
const password = process.env.BLUESKY_APP_PASSWORD || "";
const service = process.env.BLUESKY_SERVICE || "https://bsky.social";
const site = process.env.BLOG_SITE || "https://bynk-lang.org";
const base = (process.env.BLOG_BASE || "/blog").replace(/\/?$/, "/");
const windowDays = Number(process.env.WINDOW_DAYS || 2);
const only = process.env.POST_SLUG || "";
const dryRun = !password || !["", "false"].includes(process.env.DRY_RUN ?? "");
const postsDir = new URL("../src/content/docs/posts/", import.meta.url);

// Bluesky's limit on a post's text, in graphemes.
const MAX_GRAPHEMES = 300;
const DAY = 24 * 60 * 60 * 1000;

function notice(message) {
  console.log(process.env.GITHUB_ACTIONS ? `::notice::${message}` : message);
}
function warn(message) {
  console.log(process.env.GITHUB_ACTIONS ? `::warning::${message}` : `warning: ${message}`);
}

// The few frontmatter fields this needs. Posts keep their frontmatter to
// single-line `key: value` pairs (docs/writing-a-post.md), so a full YAML
// parser isn't needed.
function frontmatter(source) {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const data = {};
  if (!match) return data;
  for (const line of match[1].split(/\r?\n/)) {
    const field = line.match(/^(\w+):\s*(.*?)\s*$/);
    if (!field) continue;
    let [, key, value] = field;
    if (value.startsWith('"')) {
      try {
        value = JSON.parse(value);
      } catch {
        value = value.slice(1, -1);
      }
    } else if (value.startsWith("'")) {
      value = value.slice(1, -1).replaceAll("''", "'");
    }
    data[key] = value;
  }
  return data;
}

async function posts() {
  const files = (await readdir(postsDir)).filter((f) => /\.mdx?$/.test(f));
  const list = [];
  for (const file of files) {
    const data = frontmatter(await readFile(new URL(file, postsDir), "utf8"));
    if (!data.date || data.draft === "true") continue;
    const slug = file.replace(/\.mdx?$/, "");
    list.push({
      slug,
      title: data.title,
      // Plain text: Bluesky shows Markdown's backticks and asterisks as they are.
      summary: (data.excerpt || data.description || "").replace(/`|\*\*?/g, ""),
      date: new Date(data.date),
      url: new URL(`${base}posts/${slug}/`, site).href,
    });
  }
  return list.sort((a, b) => a.date - b.date);
}

// The text of a post: its title and summary, cut to fit Bluesky's limit.
// The link card carries the address.
function text(post) {
  const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });
  const length = (s) => [...segmenter.segment(s)].length;
  const full = post.summary ? `${post.title}\n\n${post.summary}` : post.title;
  if (length(full) <= MAX_GRAPHEMES) return full;
  const graphemes = [...segmenter.segment(full)].map((s) => s.segment);
  const cut = graphemes.slice(0, MAX_GRAPHEMES - 1).join("");
  return `${cut.replace(/\s+\S*$/, "")}…`;
}

async function xrpc(method, { token, params, body, contentType } = {}) {
  const url = new URL(`/xrpc/${method}`, service);
  if (params) for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = contentType ?? "application/json";
  const response = await fetch(url, {
    method: body === undefined ? "GET" : "POST",
    headers,
    body: body === undefined || contentType ? body : JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`${method} failed: ${response.status} ${await response.text()}`);
  }
  return response.json();
}

// Every blog address the account's recent posts link to, in their card or
// their text. Read from the public AppView, so a dry run needs no password.
async function alreadyPosted() {
  const linked = new Set();
  let cursor;
  for (let page = 0; page < 4; page++) {
    const url = new URL("https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed");
    url.searchParams.set("actor", handle);
    url.searchParams.set("filter", "posts_no_replies");
    url.searchParams.set("limit", "100");
    if (cursor) url.searchParams.set("cursor", cursor);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`getAuthorFeed failed: ${response.status} ${await response.text()}`);
    const feed = await response.json();
    for (const { post } of feed.feed) {
      const record = post.record ?? {};
      const uri = record.embed?.external?.uri ?? record.embed?.media?.external?.uri;
      if (uri) linked.add(normalise(uri));
      for (const facet of record.facets ?? []) {
        for (const feature of facet.features ?? []) if (feature.uri) linked.add(normalise(feature.uri));
      }
      for (const found of (record.text ?? "").matchAll(/https?:\/\/\S+/g)) linked.add(normalise(found[0]));
    }
    cursor = feed.cursor;
    if (!cursor) break;
  }
  return linked;
}

// An address without its query, fragment or trailing slash, so a link to the
// same post with tracking parameters still counts.
function normalise(uri) {
  try {
    const url = new URL(uri);
    return `${url.host}${url.pathname.replace(/\/$/, "")}`.toLowerCase();
  } catch {
    return uri;
  }
}

// The live page, or undefined if it isn't up yet. A just-deployed page can
// take a moment to reach the edge, so this tries a few times.
async function livePage(url) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const response = await fetch(url, { redirect: "follow" });
    if (response.ok) return response.text();
    if (attempt < 4) await new Promise((r) => setTimeout(r, 15_000 * attempt));
  }
  return undefined;
}

function meta(html, property) {
  for (const tag of html.match(/<meta\b[^>]*>/g) ?? []) {
    const name = tag.match(/\b(?:property|name)=["']([^"']+)["']/)?.[1];
    if (name === property) return tag.match(/\bcontent=["']([^"']*)["']/)?.[1];
  }
  return undefined;
}

function decode(s) {
  return s
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

async function main() {
  const now = Date.now();
  const all = await posts();
  const candidates = only
    ? all.filter((p) => p.slug === only)
    : all.filter((p) => p.date.getTime() <= now && now - p.date.getTime() < (windowDays + 1) * DAY);
  if (only && candidates.length === 0) throw new Error(`No published post called ${only}.`);
  if (candidates.length === 0) {
    console.log(`No posts dated today or in the ${windowDays} days before: nothing to post.`);
    return;
  }

  let posted;
  try {
    posted = await alreadyPosted();
  } catch (error) {
    // Without the account's feed there's no telling what's been posted, so a
    // real run stops rather than risk posting twice.
    if (!dryRun) throw error;
    warn(`Couldn't read @${handle}'s posts (${error.message}); a real run would stop here.`);
    posted = new Set();
  }

  let session;
  for (const post of candidates) {
    if (posted.has(normalise(post.url))) {
      console.log(`Already posted: ${post.url}`);
      continue;
    }
    const html = await livePage(post.url);
    if (!html) {
      // Run by hand for one post, say so loudly rather than finish green.
      if (only) throw new Error(`${post.url} isn't live, so nothing was posted.`);
      warn(`${post.url} isn't live yet, so it waits for the next run.`);
      continue;
    }
    const image = meta(html, "og:image");
    const description = decode(meta(html, "og:description") ?? meta(html, "description") ?? post.summary);
    const body = text(post);

    if (dryRun) {
      notice(`Would post ${post.url}${image ? ` with card image ${image}` : ""}:\n${body}`);
      continue;
    }

    session ??= await xrpc("com.atproto.server.createSession", {
      body: { identifier: handle, password },
    });
    const token = session.accessJwt;

    let thumb;
    if (image) {
      const response = await fetch(image);
      if (response.ok) {
        const bytes = await response.arrayBuffer();
        // Bluesky refuses a card image over 1,000,000 bytes, and with it the
        // whole post, so a larger one is left off instead.
        if (bytes.byteLength > 1_000_000) {
          warn(`The card image ${image} is over Bluesky's 1 MB limit; posting without it.`);
        } else {
          const blob = await xrpc("com.atproto.repo.uploadBlob", {
            token,
            body: bytes,
            contentType: response.headers.get("content-type") ?? "image/png",
          });
          thumb = blob.blob;
        }
      } else {
        warn(`Couldn't fetch the card image ${image} (${response.status}); posting without it.`);
      }
    }

    const record = {
      $type: "app.bsky.feed.post",
      text: body,
      langs: ["en"],
      createdAt: new Date().toISOString(),
      embed: {
        $type: "app.bsky.embed.external",
        external: { uri: post.url, title: post.title, description, ...(thumb ? { thumb } : {}) },
      },
    };
    const created = await xrpc("com.atproto.repo.createRecord", {
      token,
      body: { repo: session.did, collection: "app.bsky.feed.post", record },
    });
    const rkey = created.uri.split("/").pop();
    notice(`Posted ${post.url}: https://bsky.app/profile/${handle}/post/${rkey}`);
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
