"use client";

import { forwardRef, useImperativeHandle, useRef } from "react";
import type { PlayerHandle } from "@/components/youtube-player";

/** Plays an uploaded recording; same handle as the YouTube player so the transcript can drive either. */
export const AudioPlayer = forwardRef<PlayerHandle, { src: string; filename: string | null; onTime: (seconds: number) => void }>(
  function AudioPlayer({ src, filename, onTime }, ref) {
    const audio = useRef<HTMLAudioElement>(null);
    useImperativeHandle(ref, () => ({
      seek(seconds) {
        if (!audio.current) return;
        audio.current.currentTime = seconds;
        audio.current.play().catch(() => {});
      },
    }), []);
    return (
      <div className="audio-box">
        <span aria-hidden="true">♪</span>
        <div>
          <strong>{filename ?? "ไฟล์เสียง"}</strong>
          <audio ref={audio} src={src} controls preload="metadata" onTimeUpdate={(e) => onTime(e.currentTarget.currentTime)} />
        </div>
      </div>
    );
  },
);
