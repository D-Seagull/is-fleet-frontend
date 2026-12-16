"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { useTranslations } from "next-intl";
import { formatClock } from "@/hooks/use-voice-recorder";
import {
  parseWaveform,
  placeholderWaveform,
  resampleBars,
} from "@/lib/waveform";
import { cn } from "@/lib/utils";

// One voice message at a time: starting another stops the one playing.
let playing: HTMLAudioElement | null = null;

const SPEEDS = [1, 1.5, 2] as const;

// Bars have a FIXED width; how many fit follows the measured width. Stretching
// a fixed count with flex made ~1.7 px bars that the screen rounded to 1 or
// 2 px at random — the ragged look (the phone apps got the same fix).
const BAR_W = 3;
const BAR_GAP = 2;
const STEP = BAR_W + BAR_GAP;
const WAVE_H = 24;
const THUMB = 10;

/**
 * Player inside a chat bubble: play / pause, the waveform (click to seek), the length (counting down while playing) and a 1× / 1.5× / 2× toggle.
 * `durationMs` comes from the server — a browser-recorded file often has no
 * duration of its own in its header.
 */
export function VoiceMessagePlayer({
  src,
  durationMs,
  waveform,
  isMine,
  className,
}: {
  src: string;
  durationMs?: number | null;
  /** Loudness bars from the server ("12,40,…"); older messages have none. */
  waveform?: string | null;
  isMine: boolean;
  className?: string;
}) {
  const t = useTranslations("chat");
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentMs, setCurrentMs] = useState(0);
  const [realMs, setRealMs] = useState<number | null>(null);
  const [speedIdx, setSpeedIdx] = useState(0);

  const waveRef = useRef<HTMLDivElement>(null);
  const [waveWidth, setWaveWidth] = useState(0);
  // While the pointer drags along the wave: where it is (0…1), drawn at once;
  // the audio seeks on release.
  const [dragRatio, setDragRatio] = useState<number | null>(null);

  useEffect(() => {
    const el = waveRef.current;
    if (!el) return;
    const measure = () => setWaveWidth(el.getBoundingClientRect().width);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const totalMs = durationMs || realMs || 0;
  const count =
    waveWidth > 0 ? Math.max(1, Math.floor((waveWidth + BAR_GAP) / STEP)) : 0;
  const drawnW = Math.max(0, count * STEP - BAR_GAP);
  const bars = useMemo(
    () => resampleBars(parseWaveform(waveform) ?? placeholderWaveform(), count),
    [waveform, count],
  );
  const progress =
    dragRatio ?? (totalMs ? Math.min(1, currentMs / totalMs) : 0);
  const playedBars = progress * count;
  const started = isPlaying || currentMs > 0 || dragRatio !== null;
  const shownMs = dragRatio !== null ? dragRatio * totalMs : currentMs;

  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      audio?.pause();
      if (playing === audio) playing = null;
    };
  }, []);

  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      if (playing && playing !== audio) playing.pause();
      playing = audio;
      audio.playbackRate = SPEEDS[speedIdx];
      void audio.play().catch(() => setIsPlaying(false));
    } else {
      audio.pause();
    }
  };

  const ratioAt = (clientX: number) => {
    const el = waveRef.current;
    if (!el || drawnW <= 0) return 0;
    const rect = el.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - rect.left) / drawnW));
  };

  const seekTo = (ratio: number) => {
    const audio = audioRef.current;
    if (!audio || !totalMs) return;
    audio.currentTime = (ratio * totalMs) / 1000;
    setCurrentMs(ratio * totalMs);
  };

  const cycleSpeed = () => {
    const next = (speedIdx + 1) % SPEEDS.length;
    setSpeedIdx(next);
    if (audioRef.current) audioRef.current.playbackRate = SPEEDS[next];
  };

  const muted = isMine ? "text-primary-foreground/70" : "text-muted-foreground";
  return (
    <div
      className={cn(
        // Up to 260px, narrower when the chat column is — the bar count
        // follows the measured waveform width.
        "flex items-center gap-2.5 pl-2 pr-3 py-2 w-[260px] max-w-full min-w-0",
        className,
      )}
    >
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentMs(0);
          if (playing === audioRef.current) playing = null;
        }}
        onTimeUpdate={(e) => setCurrentMs(e.currentTarget.currentTime * 1000)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d)) setRealMs(d * 1000);
        }}
      />
      <button
        type="button"
        onClick={toggle}
        title={isPlaying ? t("voicePause") : t("voicePlay")}
        className={cn(
          "h-9 w-9 shrink-0 rounded-full flex items-center justify-center transition-colors",
          isMine
            ? "bg-primary-foreground text-primary hover:bg-primary-foreground/90"
            : "bg-primary text-primary-foreground hover:bg-primary/90",
        )}
      >
        {isPlaying ? (
          <Pause className="h-4 w-4 fill-current" />
        ) : (
          <Play className="h-4 w-4 translate-x-px fill-current" />
        )}
      </button>
      <div className="flex flex-1 flex-col gap-1 min-w-0">
        <div
          ref={waveRef}
          role="slider"
          aria-label={t("voiceMessage")}
          aria-valuemin={0}
          aria-valuemax={Math.round(totalMs / 1000)}
          aria-valuenow={Math.round(shownMs / 1000)}
          className="relative w-full cursor-pointer touch-none select-none"
          style={{ height: WAVE_H }}
          onPointerDown={(e) => {
            if (!totalMs) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            setDragRatio(ratioAt(e.clientX));
          }}
          onPointerMove={(e) => {
            if (dragRatio !== null) setDragRatio(ratioAt(e.clientX));
          }}
          onPointerUp={(e) => {
            if (dragRatio === null) return;
            const r = ratioAt(e.clientX);
            setDragRatio(null);
            seekTo(r);
          }}
          onPointerCancel={() => setDragRatio(null)}
        >
          <div
            className="pointer-events-none flex items-center"
            style={{ height: WAVE_H, gap: BAR_GAP }}
          >
            {bars.map((v, i) => (
              <div
                key={i}
                className={cn(
                  "shrink-0",
                  i < playedBars
                    ? isMine
                      ? "bg-primary-foreground"
                      : "bg-primary"
                    : isMine
                      ? "bg-primary-foreground/35"
                      : "bg-primary/25",
                )}
                style={{
                  width: BAR_W,
                  height: Math.round(3 + (v / 100) * (WAVE_H - 3)),
                  borderRadius: BAR_W / 2,
                }}
              />
            ))}
          </div>
          {started && drawnW > 0 && (
            <div
              className={cn(
                "pointer-events-none absolute rounded-full",
                isMine ? "bg-primary-foreground" : "bg-primary",
              )}
              style={{
                width: THUMB,
                height: THUMB,
                top: (WAVE_H - THUMB) / 2,
                left: Math.min(drawnW, Math.max(0, progress * drawnW)) - THUMB / 2,
              }}
            />
          )}
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className={cn("text-[10px] leading-none tabular-nums", muted)}>
            {started
              ? `${formatClock(shownMs)} / ${formatClock(totalMs)}`
              : formatClock(totalMs)}
          </span>
          <button
            type="button"
            onClick={cycleSpeed}
            className={cn(
              "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none tabular-nums",
              isMine
                ? "bg-primary-foreground/20 text-primary-foreground"
                : "bg-primary/10 text-primary",
            )}
          >
            {SPEEDS[speedIdx]}×
          </button>
        </div>
      </div>
    </div>
  );
}
