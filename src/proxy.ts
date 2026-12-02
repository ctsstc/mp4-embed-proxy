import { plainText } from "./responses.ts";

const REQUEST_HEADERS_TO_FORWARD = ["range", "if-range", "if-none-match", "if-modified-since"];
const VALIDATOR_HEADERS = ["etag", "last-modified"];
const BODY_HEADERS = ["content-length", "content-range", "accept-ranges"];

const STATUS_NOT_MODIFIED = 304;
const STATUS_RANGE_NOT_SATISFIABLE = 416;
const PLAYABLE_STATUSES = new Set([200, 206]);

const VIDEO_TYPE_PREFIX = "video/";
const GENERIC_BINARY_TYPES = new Set(["application/octet-stream", "binary/octet-stream"]);
const VIDEO_TYPE_BY_EXTENSION: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
};
export const DEFAULT_VIDEO_TYPE = "video/mp4";

// "/clips/demo.final.MP4" captures "MP4"
const FILE_EXTENSION = /\.([a-z0-9]+)$/i;

const CACHE_CONTROL = "public, max-age=3600";

export function videoTypeFromExtension(pathname: string): string | null {
  const extension = FILE_EXTENSION.exec(pathname)?.[1].toLowerCase();
  return (extension && VIDEO_TYPE_BY_EXTENSION[extension]) || null;
}

export function videoContentType(upstreamType: string | null, pathname: string): string | null {
  const type = upstreamType?.split(";")[0].trim().toLowerCase() ?? "";
  if (type.startsWith(VIDEO_TYPE_PREFIX)) return type;
  if (type && !GENERIC_BINARY_TYPES.has(type)) return null;
  return videoTypeFromExtension(pathname);
}

function copyHeaders(from: Headers, to: Headers, names: string[]): void {
  for (const name of names) {
    const value = from.get(name);
    if (value) to.set(name, value);
  }
}

export async function proxyVideo(request: Request, source: URL): Promise<Response> {
  const upstreamHeaders = new Headers();
  copyHeaders(request.headers, upstreamHeaders, REQUEST_HEADERS_TO_FORWARD);

  let upstream: Response;
  try {
    upstream = await fetch(source, {
      method: request.method,
      headers: upstreamHeaders,
      // A redirect could leave the allowlist, so it is refused below instead of followed.
      redirect: "manual",
    });
  } catch {
    return plainText(502, "The video host could not be reached.");
  }

  const headers = new Headers({ "access-control-allow-origin": "*" });
  copyHeaders(upstream.headers, headers, VALIDATOR_HEADERS);

  if (upstream.status === STATUS_NOT_MODIFIED) {
    return new Response(null, { status: STATUS_NOT_MODIFIED, headers });
  }
  if (upstream.status === STATUS_RANGE_NOT_SATISFIABLE) {
    await upstream.body?.cancel();
    copyHeaders(upstream.headers, headers, ["content-range"]);
    return new Response(null, { status: STATUS_RANGE_NOT_SATISFIABLE, headers });
  }
  if (!PLAYABLE_STATUSES.has(upstream.status)) {
    await upstream.body?.cancel();
    return plainText(502, `The video host answered with status ${upstream.status}.`);
  }

  const contentType = videoContentType(upstream.headers.get("content-type"), source.pathname);
  if (!contentType) {
    await upstream.body?.cancel();
    return plainText(415, "That URL does not point at a video file.");
  }

  copyHeaders(upstream.headers, headers, BODY_HEADERS);
  headers.set("content-type", contentType);
  headers.set("content-disposition", "inline");
  headers.set("cache-control", CACHE_CONTROL);
  headers.set("x-content-type-options", "nosniff");
  return new Response(upstream.body, { status: upstream.status, headers });
}
