"use client";

import { useState } from "react";

/**
 * Click-to-play YouTube: shows the video's thumbnail and loads the (privacy-enhanced) player only when
 * the reader asks for it. The player costs ~300 ms of third-party script and sets cookies, so it should
 * not load just because a post contains a video.
 */
export function YouTubeEmbed({ id }: { id: string }) {
  const [playing, setPlaying] = useState(false);
  if (playing) {
    return (
      <iframe
        src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1`}
        title="YouTube video"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture"
      />
    );
  }
  return (
    <button type="button" className="embed-play" onClick={() => setPlaying(true)} aria-label="Play YouTube video">
      {/* eslint-disable-next-line @next/next/no-img-element -- remote thumbnail, fixed 16:9 box */}
      <img src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`} alt="" loading="lazy" decoding="async" />
      <span className="embed-play-icon" aria-hidden>
        ▶
      </span>
    </button>
  );
}
