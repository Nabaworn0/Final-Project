"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

type YTPlayer = { seekTo(s: number, allow: boolean): void; playVideo(): void; getCurrentTime(): number; destroy(): void };
type YTNamespace = { Player: new (el: HTMLElement, opts: object) => YTPlayer };
declare global {
  interface Window { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void }
}

let apiPromise: Promise<YTNamespace> | null = null;
function loadApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  apiPromise ??= new Promise((resolve) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { previous?.(); resolve(window.YT!); };
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    document.head.appendChild(script);
  });
  return apiPromise;
}

export type PlayerHandle = { seek: (seconds: number) => void };

/** YouTube IFrame player; reports the playing time so the transcript can follow it. */
export const YouTubePlayer = forwardRef<PlayerHandle, { videoId: string; onTime: (seconds: number) => void }>(
  function YouTubePlayer({ videoId, onTime }, ref) {
    const box = useRef<HTMLDivElement>(null);
    const player = useRef<YTPlayer | null>(null);
    const onTimeRef = useRef(onTime);
    useEffect(() => { onTimeRef.current = onTime; }, [onTime]);

    useImperativeHandle(ref, () => ({
      seek(seconds) { player.current?.seekTo(seconds, true); player.current?.playVideo(); },
    }), []);

    useEffect(() => {
      let timer: ReturnType<typeof setInterval> | undefined;
      let cancelled = false;
      const host = document.createElement("div");
      box.current?.appendChild(host);
      loadApi().then((YT) => {
        if (cancelled) return;
        player.current = new YT.Player(host, { videoId, width: "100%", height: "100%", playerVars: { rel: 0, modestbranding: 1 } });
        timer = setInterval(() => {
          const t = player.current?.getCurrentTime?.();
          if (typeof t === "number") onTimeRef.current(t);
        }, 500);
      });
      return () => {
        cancelled = true;
        clearInterval(timer);
        player.current?.destroy?.();
        player.current = null;
        host.remove();
      };
    }, [videoId]);

    return <div className="yt-frame" ref={box} />;
  },
);
