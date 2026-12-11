const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
]);
const SHORT_LINK_HOSTS = new Set(["youtu.be", "www.youtu.be"]);
const VIDEO_ID = /^[a-zA-Z0-9_-]{11}$/;

export type YoutubeEmbedInfo = {
  src: string;
  isShorts: boolean;
};

export function getYoutubeEmbedInfo(value: string): YoutubeEmbedInfo | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") return null;

  const path = url.pathname.split("/").filter(Boolean);
  let videoId: string | null = null;
  const isShorts = YOUTUBE_HOSTS.has(url.hostname) && path[0] === "shorts";

  if (SHORT_LINK_HOSTS.has(url.hostname)) {
    videoId = path[0] ?? null;
  } else if (YOUTUBE_HOSTS.has(url.hostname)) {
    if (path[0] === "watch") {
      videoId = url.searchParams.get("v");
    } else if (path[0] === "shorts" || path[0] === "embed") {
      videoId = path[1] ?? null;
    }
  }

  if (!videoId || !VIDEO_ID.test(videoId)) return null;
  return {
    src: `https://www.youtube.com/embed/${videoId}`,
    isShorts,
  };
}

export function getYoutubeEmbedUrl(value: string): string | null {
  return getYoutubeEmbedInfo(value)?.src ?? null;
}
