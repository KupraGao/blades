import assert from "node:assert/strict";
import test from "node:test";
import { getYoutubeEmbedInfo, getYoutubeEmbedUrl } from "./product-video-embed";

const videoId = "V8Az7Ftc0So";
const embedUrl = `https://www.youtube.com/embed/${videoId}`;

test("normalizes YouTube Shorts, watch, short-link and embed URLs", () => {
  const urls = [
    `https://www.youtube.com/shorts/${videoId}?si=tracking`,
    `https://www.youtube.com/watch?v=${videoId}&feature=shared`,
    `https://youtu.be/${videoId}?si=tracking`,
    `https://www.youtube.com/embed/${videoId}?start=15`,
  ];

  for (const url of urls) {
    assert.equal(getYoutubeEmbedUrl(url), embedUrl);
  }
});

test("rejects unsupported hosts and malformed YouTube video IDs", () => {
  assert.equal(getYoutubeEmbedUrl("https://example.com/watch?v=" + videoId), null);
  assert.equal(getYoutubeEmbedUrl("https://www.youtube.com/shorts/short"), null);
  assert.equal(getYoutubeEmbedUrl("not a URL"), null);
});

test("detects Shorts only from an explicit YouTube Shorts path", () => {
  assert.deepEqual(
    getYoutubeEmbedInfo(`https://youtube.com/shorts/${videoId}?si=tracking`),
    { src: embedUrl, isShorts: true },
  );

  for (const url of [
    `https://youtube.com/watch?v=${videoId}`,
    `https://youtu.be/${videoId}`,
    `https://youtube.com/embed/${videoId}`,
  ]) {
    assert.deepEqual(getYoutubeEmbedInfo(url), { src: embedUrl, isShorts: false });
  }
});
