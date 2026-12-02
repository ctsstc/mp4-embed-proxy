export const ROUTES = { video: "v", watch: "watch", embed: "embed" } as const;
export type Route = (typeof ROUTES)[keyof typeof ROUTES];

export const OEMBED_PATH = "/oembed";

// "/watch/cdn.example.com/clips/demo.mp4" captures "watch" and "cdn.example.com/clips/demo.mp4"
const ROUTE_PATTERN = new RegExp(`^/(${Object.values(ROUTES).join("|")})/(.+)$`);

export interface RouteMatch {
  route: Route;
  hostAndPath: string;
}

export function matchRoute(pathname: string): RouteMatch | null {
  const match = ROUTE_PATTERN.exec(pathname);
  if (!match) return null;
  return { route: match[1] as Route, hostAndPath: match[2] };
}
