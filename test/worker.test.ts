import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveVideoPage } from "../src/pages.ts";
import { videoContentType } from "../src/proxy.ts";
import { matchRoute } from "../src/routes.ts";
import { isHostAllowed, parseAllowedHosts, resolveSource } from "../src/source.ts";

const ALLOWED = parseAllowedHosts("cdn.example.com, .videos.example.org");

test("allowlist matches exact hosts and dotted suffixes only", () => {
  assert.equal(isHostAllowed("cdn.example.com", ALLOWED), true);
  assert.equal(isHostAllowed("a.videos.example.org", ALLOWED), true);
  assert.equal(isHostAllowed("videos.example.org", ALLOWED), false);
  assert.equal(isHostAllowed("evilcdn.example.com", ALLOWED), false);
  assert.equal(isHostAllowed("cdn.example.com.evil.net", ALLOWED), false);
  assert.equal(isHostAllowed("anything.net", parseAllowedHosts("*")), true);
});

test("resolveSource builds an https URL and keeps the query", () => {
  const result = resolveSource("cdn.example.com/clips/a.mp4", "?sig=abc", ALLOWED);
  assert.ok(result.ok);
  assert.equal(result.url.href, "https://cdn.example.com/clips/a.mp4?sig=abc");
});

test("resolveSource rejects hosts off the allowlist", () => {
  const result = resolveSource("evil.net/a.mp4", "", ALLOWED);
  assert.ok(!result.ok);
  assert.equal(result.status, 403);
});

test("resolveSource rejects credentials, ports and host smuggling", () => {
  for (const hostAndPath of [
    "cdn.example.com@evil.net/a.mp4",
    "user:pass@cdn.example.com/a.mp4",
    "cdn.example.com:8443/a.mp4",
    "/evil.net/a.mp4",
    "evil.net\\@cdn.example.com/a.mp4",
  ]) {
    assert.equal(resolveSource(hostAndPath, "", ALLOWED).ok, false, hostAndPath);
  }
});

test("matchRoute splits the route from the source", () => {
  assert.deepEqual(matchRoute("/v/cdn.example.com/a.mp4"), {
    route: "v",
    hostAndPath: "cdn.example.com/a.mp4",
  });
  assert.equal(matchRoute("/video/cdn.example.com/a.mp4"), null);
  assert.equal(matchRoute("/watch/"), null);
});

test("videoContentType trusts video types and repairs generic ones by extension", () => {
  assert.equal(videoContentType("video/mp4", "/a.bin"), "video/mp4");
  assert.equal(videoContentType("application/octet-stream", "/a.MP4"), "video/mp4");
  assert.equal(videoContentType(null, "/a.webm"), "video/webm");
  assert.equal(videoContentType("text/html; charset=utf-8", "/a.mp4"), null);
  assert.equal(videoContentType("application/octet-stream", "/a.zip"), null);
});

test("watch page options stay out of the upstream URL", () => {
  const pageUrl = new URL(
    "https://proxy.test/watch/cdn.example.com/a.mp4?sig=abc&title=Demo&w=960&h=544",
  );
  const result = resolveVideoPage(pageUrl, "cdn.example.com/a.mp4", ALLOWED);
  assert.ok(result.ok);
  assert.equal(result.page.title, "Demo");
  assert.deepEqual(result.page.size, { width: 960, height: 544 });
  assert.equal(result.page.sourceUrl, "https://cdn.example.com/a.mp4?sig=abc");
  assert.equal(result.page.videoUrl, "https://proxy.test/v/cdn.example.com/a.mp4?sig=abc");
  assert.equal(
    result.page.embedUrl,
    "https://proxy.test/embed/cdn.example.com/a.mp4?sig=abc&title=Demo&w=960&h=544",
  );
});

test("watch page falls back to the file name and a default size", () => {
  const pageUrl = new URL("https://proxy.test/watch/cdn.example.com/clips/my%20clip.mp4?w=0");
  const result = resolveVideoPage(pageUrl, "cdn.example.com/clips/my%20clip.mp4", ALLOWED);
  assert.ok(result.ok);
  assert.equal(result.page.title, "my clip.mp4");
  assert.deepEqual(result.page.size, { width: 1280, height: 720 });
});
