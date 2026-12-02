import { embedPage, oembedDocument, resolveVideoPage, watchPage } from "./pages.ts";
import { proxyVideo } from "./proxy.ts";
import { htmlPage, jsonDocument, plainText } from "./responses.ts";
import { OEMBED_PATH, ROUTES, matchRoute } from "./routes.ts";
import { SLACK_EVENTS_PATH, handleSlackEvent, type SlackSecrets } from "./slack.ts";
import { parseAllowedHosts, resolveSource } from "./source.ts";

const ALLOWED_METHODS = new Set(["GET", "HEAD"]);
const OEMBED_URL_PARAM = "url";
const ALLOW_FRAMING = { "content-security-policy": "frame-ancestors *" };

function oembed(requestUrl: URL, allowedHosts: string[]): Response {
  const raw = requestUrl.searchParams.get(OEMBED_URL_PARAM);
  if (!raw || !URL.canParse(raw)) return plainText(400, "Pass the watch link as ?url=.");

  const watchUrl = new URL(raw);
  const match = matchRoute(watchUrl.pathname);
  if (watchUrl.origin !== requestUrl.origin || match?.route !== ROUTES.watch) {
    return plainText(404, "That is not a watch link from this proxy.");
  }

  const result = resolveVideoPage(watchUrl, match.hostAndPath, allowedHosts);
  if (!result.ok) return plainText(result.status, result.message);
  return jsonDocument(oembedDocument(result.page, requestUrl.origin));
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    const allowedHosts = parseAllowedHosts(env.ALLOWED_HOSTS);

    if (url.pathname === SLACK_EVENTS_PATH) {
      return handleSlackEvent(request, env, allowedHosts, ctx);
    }
    if (!ALLOWED_METHODS.has(request.method)) {
      return plainText(405, "Only GET and HEAD are supported.");
    }
    if (url.pathname === OEMBED_PATH) return oembed(url, allowedHosts);

    const match = matchRoute(url.pathname);
    if (!match) return plainText(404, "Not found.");

    if (match.route === ROUTES.video) {
      const source = resolveSource(match.hostAndPath, url.search, allowedHosts);
      if (!source.ok) return plainText(source.status, source.message);
      return proxyVideo(request, source.url);
    }

    const result = resolveVideoPage(url, match.hostAndPath, allowedHosts);
    if (!result.ok) return plainText(result.status, result.message);
    return match.route === ROUTES.embed
      ? htmlPage(embedPage(result.page), ALLOW_FRAMING)
      : htmlPage(watchPage(result.page));
  },
} satisfies ExportedHandler<Env & SlackSecrets>;
