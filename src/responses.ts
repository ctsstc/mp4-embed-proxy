const PAGE_CACHE_CONTROL = "public, max-age=300";

export function plainText(status: number, message: string): Response {
  return new Response(message, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

export function htmlPage(body: string, extraHeaders: Record<string, string> = {}): Response {
  return new Response(body, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": PAGE_CACHE_CONTROL,
      "x-content-type-options": "nosniff",
      ...extraHeaders,
    },
  });
}

export function jsonDocument(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": PAGE_CACHE_CONTROL,
      "access-control-allow-origin": "*",
    },
  });
}
