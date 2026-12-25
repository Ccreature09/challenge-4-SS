"use client";

import { useEffect, useRef } from "react";
import Hls from "hls.js";

export default function ViewerPage() {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  // Use '/live/index.m3u8' when proxied through Caddy in production
  const STREAM_URL =
    process.env.NEXT_PUBLIC_HLS_URL || "http://localhost:8888/live/index.m3u8";

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (Hls.isSupported()) {
      const hls = new Hls({ lowLatencyMode: true });
      hls.loadSource(STREAM_URL);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        video.play().catch(() => {});
      });
      return () => hls.destroy();
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      // Native LL-HLS support for iPhone Safari
      video.src = STREAM_URL;
      video.addEventListener("loadedmetadata", () => {
        video.play().catch(() => {});
      });
    }
  }, [STREAM_URL]);

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center bg-neutral-950 p-4 text-white">
      <div className="relative aspect-9/16 w-full overflow-hidden rounded-xl bg-black">
        <video
          ref={videoRef}
          controls
          autoPlay
          playsInline
          muted
          className="h-full w-full object-cover"
        />
      </div>
    </main>
  );
}
