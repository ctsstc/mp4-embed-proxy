import { DEFAULT_VIDEO_TYPE, videoTypeFromExtension } from "./proxy.ts";
import { OEMBED_PATH, ROUTES } from "./routes.ts";
import { resolveSource, type Rejection } from "./source.ts";

export const SITE_NAME = "mp4-embed-proxy";
const FALLBACK_TITLE = "Video";
const THEME_COLOR = "#0b0d10";

const PAGE_PARAMS = {
  title: "title",
  poster: "poster",
  width: "w",
  height: "h",
  autoplay: "autoplay",
} as const;
const AUTOPLAY_ON = "1";
const POSTER_PROTOCOL = "https:";
const DEFAULT_POSTER = { path: "/poster.jpg", width: 1280, height: 720 };
const DEFAULT_SIZE: Size = { width: 1280, height: 720 };
const MAX_DIMENSION = 8192;

interface Size {
  width: number;
  height: number;
}

interface Poster {
  url: string;
  size?: Size;
}

export interface VideoPage {
  title: string;
  videoUrl: string;
  videoType: string;
  watchUrl: string;
  embedUrl: string;
  oembedUrl: string;
  sourceUrl: string;
  poster: Poster;
  size: Size;
  autoplay: boolean;
}

export type VideoPageResult = { ok: true; page: VideoPage } | Rejection;

function readDimension(raw: string | null): number | null {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 && value <= MAX_DIMENSION ? value : null;
}

function readSize(params: URLSearchParams): Size | null {
  const width = readDimension(params.get(PAGE_PARAMS.width));
  const height = readDimension(params.get(PAGE_PARAMS.height));
  return width && height ? { width, height } : null;
}

function readPoster(params: URLSearchParams): Poster | null {
  const raw = params.get(PAGE_PARAMS.poster);
  if (!raw || !URL.canParse(raw)) return null;
  const url = new URL(raw);
  return url.protocol === POSTER_PROTOCOL ? { url: url.href } : null;
}

function fileName(source: URL): string {
  const lastSegment = source.pathname.split("/").filter(Boolean).pop();
  if (!lastSegment) return FALLBACK_TITLE;
  try {
    return decodeURIComponent(lastSegment);
  } catch {
    return lastSegment;
  }
}

// The page's own parameters share the query string with the source video's,
// so they are removed before the rest is sent upstream.
function upstreamSearch(params: URLSearchParams): string {
  const remaining = new URLSearchParams(params);
  for (const name of Object.values(PAGE_PARAMS)) remaining.delete(name);
  const query = remaining.toString();
  return query ? `?${query}` : "";
}

export function resolveVideoPage(
  pageUrl: URL,
  hostAndPath: string,
  allowedHosts: string[],
): VideoPageResult {
  const params = pageUrl.searchParams;
  const source = resolveSource(hostAndPath, upstreamSearch(params), allowedHosts);
  if (!source.ok) return source;

  const { origin } = pageUrl;
  const target = `${source.url.host}${source.url.pathname}`;
  const watchUrl = `${origin}/${ROUTES.watch}/${target}${pageUrl.search}`;

  return {
    ok: true,
    page: {
      title: params.get(PAGE_PARAMS.title)?.trim() || fileName(source.url),
      videoUrl: `${origin}/${ROUTES.video}/${target}${source.url.search}`,
      videoType: videoTypeFromExtension(source.url.pathname) ?? DEFAULT_VIDEO_TYPE,
      watchUrl,
      embedUrl: `${origin}/${ROUTES.embed}/${target}${pageUrl.search}`,
      oembedUrl: `${origin}${OEMBED_PATH}?url=${encodeURIComponent(watchUrl)}`,
      sourceUrl: source.url.href,
      poster: readPoster(params) ?? {
        url: `${origin}${DEFAULT_POSTER.path}`,
        size: { width: DEFAULT_POSTER.width, height: DEFAULT_POSTER.height },
      },
      size: readSize(params) ?? DEFAULT_SIZE,
      autoplay: params.get(PAGE_PARAMS.autoplay) === AUTOPLAY_ON,
    },
  };
}

export function autoplayUrl(pageUrl: string): string {
  const url = new URL(pageUrl);
  url.searchParams.set(PAGE_PARAMS.autoplay, AUTOPLAY_ON);
  return url.href;
}

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
// Matches each of & < > " '
const HTML_SPECIAL_CHARACTER = /[&<>"']/g;

function escapeHtml(text: string): string {
  return text.replace(HTML_SPECIAL_CHARACTER, (character) => HTML_ESCAPES[character]);
}

function metaTag(attribute: "property" | "name", key: string, content: string | number): string {
  return `<meta ${attribute}="${key}" content="${escapeHtml(String(content))}">`;
}

function previewTags(page: VideoPage): string {
  const { poster, size } = page;
  const tags = [
    metaTag("property", "og:type", "video.other"),
    metaTag("property", "og:site_name", SITE_NAME),
    metaTag("property", "og:title", page.title),
    metaTag("property", "og:url", page.watchUrl),
    metaTag("property", "og:image", poster.url),
    ...(poster.size
      ? [
          metaTag("property", "og:image:width", poster.size.width),
          metaTag("property", "og:image:height", poster.size.height),
        ]
      : []),
    metaTag("property", "og:video", page.videoUrl),
    metaTag("property", "og:video:secure_url", page.videoUrl),
    metaTag("property", "og:video:type", page.videoType),
    metaTag("property", "og:video:width", size.width),
    metaTag("property", "og:video:height", size.height),
    metaTag("name", "twitter:card", "player"),
    metaTag("name", "twitter:title", page.title),
    metaTag("name", "twitter:image", poster.url),
    metaTag("name", "twitter:player", page.embedUrl),
    metaTag("name", "twitter:player:width", size.width),
    metaTag("name", "twitter:player:height", size.height),
    metaTag("name", "twitter:player:stream", page.videoUrl),
    metaTag("name", "twitter:player:stream:content_type", page.videoType),
    metaTag("name", "theme-color", THEME_COLOR),
    `<link rel="alternate" type="application/json+oembed" href="${escapeHtml(page.oembedUrl)}" title="${escapeHtml(page.title)}">`,
  ];
  return tags.join("\n");
}

function videoElement(page: VideoPage): string {
  const autoplay = page.autoplay ? " autoplay" : "";
  return `<video controls playsinline${autoplay} preload="metadata" poster="${escapeHtml(page.poster.url)}">
<source src="${escapeHtml(page.videoUrl)}" type="${escapeHtml(page.videoType)}">
</video>`;
}

export function watchPage(page: VideoPage): string {
  const { width, height } = page.size;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(page.title)}</title>
${previewTags(page)}
<style>
  :root { color-scheme: dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: ${THEME_COLOR}; color: #e6e9ee; font: 15px/1.5 system-ui, sans-serif; }
  main { width: min(100% - 32px, 1100px); padding: 24px 0; }
  video { display: block; width: 100%; max-height: 80vh; aspect-ratio: ${width} / ${height}; background: #000; border-radius: 8px; }
  h1 { margin: 16px 0 4px; font-size: 18px; font-weight: 600; overflow-wrap: anywhere; }
  p { margin: 0; color: #9aa3b0; }
  a { color: #8ab4ff; }
</style>
</head>
<body>
<main>
${videoElement(page)}
<h1>${escapeHtml(page.title)}</h1>
<p><a href="${escapeHtml(page.sourceUrl)}" rel="noreferrer">Original file</a> · <a href="/">Make a link for another video</a></p>
</main>
</body>
</html>`;
}

export function embedPage(page: VideoPage): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(page.title)}</title>
<style>
  html, body { margin: 0; height: 100%; background: #000; }
  video { display: block; width: 100%; height: 100%; }
</style>
</head>
<body>
${videoElement(page)}
</body>
</html>`;
}

export function oembedDocument(page: VideoPage, origin: string): Record<string, unknown> {
  const { width, height } = page.size;
  const iframe = `<iframe src="${escapeHtml(page.embedUrl)}" width="${width}" height="${height}" frameborder="0" allow="fullscreen; picture-in-picture" allowfullscreen></iframe>`;
  return {
    version: "1.0",
    type: "video",
    title: page.title,
    provider_name: SITE_NAME,
    provider_url: origin,
    width,
    height,
    html: iframe,
    ...(page.poster.size && {
      thumbnail_url: page.poster.url,
      thumbnail_width: page.poster.size.width,
      thumbnail_height: page.poster.size.height,
    }),
  };
}
