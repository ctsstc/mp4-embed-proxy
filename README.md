# mp4-embed-proxy

A small Cloudflare Worker that turns a direct video link that downloads into one that plays, in the browser and in chat previews.

Live instance: <https://mp4-embed-proxy.codermeister.workers.dev> (it only accepts the example bucket listed under [Deploy](#deploy)).

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/ctsstc/mp4-embed-proxy)

## The problem

Some storage hosts refuse to let a video play in place. Alibaba Cloud OSS, for example, adds these headers to every file served from a bucket's default domain:

```
Content-Type: video/mp4
Content-Disposition: attachment
x-oss-force-download: true
```

`Content-Disposition: attachment` tells a browser to save the file, so opening the link downloads it. Chat apps see the same header and show a bare link. Other hosts have the opposite problem and serve video as `application/octet-stream`, so nothing knows it is a video.

The bucket owner can fix this with a custom domain. This Worker is for when you are not the bucket owner.

## What it does

The source URL goes in the path, without the `https://`:

| Route | Returns |
| --- | --- |
| `/` | A helper page: paste a video URL, get both links below. |
| `/v/<host>/<path>` | The video, streamed from the original host with `Content-Disposition: inline`, a video content type and range requests, so seeking works. |
| `/watch/<host>/<path>` | A page with a player, plus the Open Graph and Twitter player tags chat apps read to build a preview. |
| `/embed/<host>/<path>` | A bare player that may be framed, used by the Twitter player and oEmbed tags. |
| `/oembed?url=<watch link>` | The oEmbed document for a watch link. |

So `https://cdn.example.com/clips/demo.mp4` becomes `https://<your-worker>/watch/cdn.example.com/clips/demo.mp4`.

Nothing is stored. Every request is passed through to the original host. A query string on `/v/` is sent upstream unchanged, so signed URLs work for as long as their signature does.

The watch page takes a few optional parameters of its own, which are removed before the rest of the query goes upstream:

| Parameter | Purpose |
| --- | --- |
| `title` | Title for the page and the preview card. Defaults to the file name. |
| `w`, `h` | Video dimensions in pixels. The helper page measures these for you. Defaults to 1280 by 720. |
| `poster` | An `https` image URL for the preview frame. Defaults to a generic play button, because a Worker cannot grab a frame from the video. |

## Chat apps

**Discord** plays a direct video link inline, and also builds a player from a page that has `og:type` of `video.other`, an `og:video` pointing at the file, and an `og:image` ([Discord's link preview docs](https://docs.discord.com/developers/link-previews/overview)). Both links should play there. Discord has 10 seconds to fetch the page and measure the video, so a very large or slow file can fall back to a plain card. It caches previews for about 30 minutes: add `?v=2` to retest.

> [!NOTE]
> **Slack** only embeds players from sites it has approved, and that list is not open to new entries. The watch link gets a preview card (title and poster) that opens the player page, and either link now plays in the browser instead of downloading. Whether Slack shows an inline player for the direct `/v/` link has not been confirmed. For a guaranteed inline player in Slack, upload the file to Slack.

## Deploy

```sh
pnpm install
pnpm run deploy
```

The first deploy asks you to log in to Cloudflare. The free plan is enough.

Set the hosts the proxy may fetch from in `wrangler.jsonc`:

```jsonc
"vars": {
  "ALLOWED_HOSTS": "cdn.example.com, .videos.example.org"
}
```

Entries are comma separated. A leading dot matches subdomains only. The value in this repo allows a single Alibaba Cloud OSS bucket as a working example.

> [!WARNING]
> `"ALLOWED_HOSTS": "*"` accepts any host, which makes your Worker an open video proxy that anyone can point at anything. Responses that are not video are still refused, redirects are never followed, and only `https` on the default port is fetched.

## Why a Worker

A static host such as GitHub Pages can serve a page with preview tags, but it cannot change the headers on someone else's file, and it needs a new page committed for every video, since preview crawlers do not run JavaScript. Copying the video into a repo would work for one file you have the right to rehost. A Worker fixes the headers for any allowed URL on request, and streaming through one has no bandwidth charge.

## Development

```sh
pnpm dev         # local server
pnpm test        # unit tests, run by Node's built-in runner
pnpm typecheck   # regenerates Worker types, then runs tsc
```

## License

MIT
