import { SITE_NAME, autoplayUrl, resolveVideoPage, type VideoPage } from "./pages.ts";
import { videoTypeFromExtension } from "./proxy.ts";
import { plainText } from "./responses.ts";
import { ROUTES, matchRoute } from "./routes.ts";

export const SLACK_EVENTS_PATH = "/slack/events";
const SLACK_UNFURL_API = "https://slack.com/api/chat.unfurl";

const SIGNATURE_HEADER = "x-slack-signature";
const TIMESTAMP_HEADER = "x-slack-request-timestamp";
const SIGNATURE_VERSION = "v0";
const MAX_REQUEST_AGE_SECONDS = 300;
const HEX_BYTE_LENGTH = 2;

const PAYLOAD_TYPES = { urlVerification: "url_verification", eventCallback: "event_callback" };
const LINK_SHARED_EVENT = "link_shared";
const MAX_TITLE_LENGTH = 199;

export interface SlackSecrets {
  SLACK_SIGNING_SECRET?: string;
  SLACK_BOT_TOKEN?: string;
}

interface LinkSharedEvent {
  type: string;
  channel?: string;
  message_ts?: string;
  unfurl_id?: string;
  source?: string;
  links?: { url: string }[];
}

interface SlackPayload {
  type?: string;
  challenge?: string;
  event?: LinkSharedEvent;
}

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / HEX_BYTE_LENGTH);
  for (let index = 0; index < bytes.length; index++) {
    const start = index * HEX_BYTE_LENGTH;
    bytes[index] = Number.parseInt(hex.slice(start, start + HEX_BYTE_LENGTH), 16);
  }
  return bytes;
}

export async function isSignedBySlack(
  headers: Headers,
  body: string,
  signingSecret: string,
  nowSeconds: number,
): Promise<boolean> {
  const timestamp = headers.get(TIMESTAMP_HEADER);
  const signature = headers.get(SIGNATURE_HEADER);
  const prefix = `${SIGNATURE_VERSION}=`;
  if (!timestamp || !signature?.startsWith(prefix)) return false;
  if (!(Math.abs(nowSeconds - Number(timestamp)) <= MAX_REQUEST_AGE_SECONDS)) return false;

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(signingSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "HMAC",
    key,
    hexToBytes(signature.slice(prefix.length)),
    encoder.encode(`${SIGNATURE_VERSION}:${timestamp}:${body}`),
  );
}

// A shared link is either one of this proxy's own or a raw video URL on an
// allowed host that the Slack app also lists as an unfurl domain.
export function pageForSharedLink(
  rawLink: string,
  proxyOrigin: string,
  allowedHosts: string[],
): VideoPage | null {
  if (!URL.canParse(rawLink)) return null;
  const link = new URL(rawLink);

  let pageUrl = link;
  if (link.origin !== proxyOrigin) {
    if (!videoTypeFromExtension(link.pathname)) return null;
    pageUrl = new URL(`${proxyOrigin}/${ROUTES.watch}/${link.host}${link.pathname}${link.search}`);
  }

  const match = matchRoute(pageUrl.pathname);
  if (!match) return null;
  const result = resolveVideoPage(pageUrl, match.hostAndPath, allowedHosts);
  return result.ok ? result.page : null;
}

export function videoBlock(page: VideoPage): Record<string, unknown> {
  return {
    type: "video",
    title: { type: "plain_text", text: page.title.slice(0, MAX_TITLE_LENGTH) },
    title_url: page.watchUrl,
    video_url: autoplayUrl(page.embedUrl),
    thumbnail_url: page.poster.url,
    alt_text: page.title,
    provider_name: SITE_NAME,
  };
}

async function unfurlLinks(
  event: LinkSharedEvent,
  proxyOrigin: string,
  allowedHosts: string[],
  botToken: string,
): Promise<void> {
  const unfurls: Record<string, { blocks: unknown[] }> = {};
  for (const { url } of event.links ?? []) {
    const page = pageForSharedLink(url, proxyOrigin, allowedHosts);
    if (page) unfurls[url] = { blocks: [videoBlock(page)] };
  }
  if (Object.keys(unfurls).length === 0) return;

  const target =
    event.unfurl_id && event.source
      ? { unfurl_id: event.unfurl_id, source: event.source }
      : { channel: event.channel, ts: event.message_ts };

  const response = await fetch(SLACK_UNFURL_API, {
    method: "POST",
    headers: {
      authorization: `Bearer ${botToken}`,
      "content-type": "application/json; charset=utf-8",
    },
    body: JSON.stringify({ ...target, unfurls }),
  });
  const result = (await response.json()) as { ok: boolean; error?: string };
  if (!result.ok) console.error("chat.unfurl failed:", result.error);
}

export async function handleSlackEvent(
  request: Request,
  secrets: SlackSecrets,
  allowedHosts: string[],
  ctx: ExecutionContext,
): Promise<Response> {
  if (request.method !== "POST") return plainText(405, "Slack events are sent with POST.");

  const body = await request.text();
  let payload: SlackPayload;
  try {
    payload = JSON.parse(body);
  } catch {
    return plainText(400, "Expected a JSON body.");
  }

  // Answered unsigned: Slack sends this when the app is created, before its signing secret can be set here.
  if (payload.type === PAYLOAD_TYPES.urlVerification) {
    return plainText(200, String(payload.challenge ?? ""));
  }

  const { SLACK_SIGNING_SECRET: signingSecret, SLACK_BOT_TOKEN: botToken } = secrets;
  if (!signingSecret || !botToken) return plainText(503, "Slack unfurling is not configured.");
  if (!(await isSignedBySlack(request.headers, body, signingSecret, Date.now() / 1000))) {
    return plainText(401, "The request signature did not verify.");
  }

  if (payload.type === PAYLOAD_TYPES.eventCallback && payload.event?.type === LINK_SHARED_EVENT) {
    const { origin } = new URL(request.url);
    ctx.waitUntil(unfurlLinks(payload.event, origin, allowedHosts, botToken));
  }
  return plainText(200, "ok");
}
