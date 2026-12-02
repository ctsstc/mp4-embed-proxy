export const ALLOW_ANY_HOST = "*";
const HOST_LIST_SEPARATOR = ",";
const SUBDOMAIN_MARKER = ".";
const SOURCE_PROTOCOL = "https:";

export interface Rejection {
  ok: false;
  status: number;
  message: string;
}

export type SourceResult = { ok: true; url: URL } | Rejection;

export function reject(status: number, message: string): Rejection {
  return { ok: false, status, message };
}

export function parseAllowedHosts(raw: string): string[] {
  return raw
    .split(HOST_LIST_SEPARATOR)
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
}

export function isHostAllowed(hostname: string, allowedHosts: string[]): boolean {
  return allowedHosts.some(
    (allowed) =>
      allowed === ALLOW_ANY_HOST ||
      allowed === hostname ||
      (allowed.startsWith(SUBDOMAIN_MARKER) && hostname.endsWith(allowed)),
  );
}

export function resolveSource(
  hostAndPath: string,
  search: string,
  allowedHosts: string[],
): SourceResult {
  let url: URL;
  try {
    url = new URL(`${SOURCE_PROTOCOL}//${hostAndPath}${search}`);
  } catch {
    return reject(400, "That is not a valid video URL.");
  }

  if (url.username || url.password || url.port) {
    return reject(400, "Video URLs with credentials or a custom port are not supported.");
  }
  if (!isHostAllowed(url.hostname, allowedHosts)) {
    return reject(403, `The host ${url.hostname} is not on this proxy's allowlist.`);
  }
  return { ok: true, url };
}
