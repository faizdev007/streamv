"use client";

import React, { useEffect, useRef, useState, forwardRef, useImperativeHandle } from "react";
import Hls from "hls.js";
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  Settings,
  RotateCcw,
  RotateCw,
} from "lucide-react";
import { formatDuration, mediaUrl } from "@/lib/api";

interface PreviewMeta {
  spriteUrl: string;
  interval: number;
  width: number;
  height: number;
  cols: number;
  rows: number;
  count: number;
}

export interface HlsPlayerHandle {
  playRemote: (time: number, rate?: number) => void;
  pauseRemote: (time: number) => void;
  seekRemote: (time: number) => void;
  setRateRemote: (rate: number) => void;
  getCurrentTime: () => number;
  isPaused: () => boolean;
}

interface HlsPlayerProps {
  src: string;
  poster?: string;
  initialTime?: number;
  canControl?: boolean;
  watermarkText?: string;
  onProgress?: (currentTime: number, duration: number) => void;
  onEnded?: () => void;
  onUserPlay?: (time: number) => void;
  onUserPause?: (time: number) => void;
  onUserSeek?: (time: number) => void;
  onUserRate?: (rate: number, time: number) => void;
}

interface QualityLevel {
  index: number; // -1 = Auto
  label: string;
  bitrate: number;
}

export const HlsPlayer = forwardRef<HlsPlayerHandle, HlsPlayerProps>(function HlsPlayer(
  {
    src,
    poster,
    initialTime = 0,
    canControl = true,
    watermarkText,
    onProgress,
    onEnded,
    onUserPlay,
    onUserPause,
    onUserSeek,
    onUserRate,
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const suppressEventsRef = useRef(false);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [levels, setLevels] = useState<QualityLevel[]>([{ index: -1, label: "Auto", bitrate: 0 }]);
  const [selectedLevel, setSelectedLevel] = useState<number>(-1);
  const [activeAutoHeight, setActiveAutoHeight] = useState<number | null>(null);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [previewMeta, setPreviewMeta] = useState<PreviewMeta | null>(null);
  const [hoverPreview, setHoverPreview] = useState<{
    time: number;
    xPx: number;
    barWidth: number;
  } | null>(null);

  useImperativeHandle(ref, () => ({
    playRemote: (time: number, rate?: number) => {
      const v = videoRef.current;
      if (!v) return;
      suppressEventsRef.current = true;
      if (rate && v.playbackRate !== rate) {
        v.playbackRate = rate;
        setPlaybackRate(rate);
      }
      if (Math.abs(v.currentTime - time) > 0.75) {
        v.currentTime = time;
      }
      v.play().catch(() => {});
      setTimeout(() => {
        suppressEventsRef.current = false;
      }, 250);
    },
    pauseRemote: (time: number) => {
      const v = videoRef.current;
      if (!v) return;
      suppressEventsRef.current = true;
      if (Math.abs(v.currentTime - time) > 0.5) {
        v.currentTime = time;
      }
      v.pause();
      setTimeout(() => {
        suppressEventsRef.current = false;
      }, 250);
    },
    seekRemote: (time: number) => {
      const v = videoRef.current;
      if (!v) return;
      suppressEventsRef.current = true;
      v.currentTime = time;
      setCurrentTime(time);
      setTimeout(() => {
        suppressEventsRef.current = false;
      }, 250);
    },
    setRateRemote: (rate: number) => {
      const v = videoRef.current;
      if (!v) return;
      suppressEventsRef.current = true;
      v.playbackRate = rate;
      setPlaybackRate(rate);
      setTimeout(() => {
        suppressEventsRef.current = false;
      }, 200);
    },
    getCurrentTime: () => videoRef.current?.currentTime || 0,
    isPaused: () => videoRef.current?.paused ?? true,
  }));

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !src) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        startLevel: -1, // Adaptive auto start
        capLevelToPlayerSize: true,
        xhrSetup: (xhr) => {
          xhr.withCredentials = true;
        },
      });
      hlsRef.current = hls;
      hls.loadSource(src);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
        const parsedLevels: QualityLevel[] = [
          { index: -1, label: "Auto", bitrate: 0 },
          ...data.levels
            .map((lvl, idx) => ({
              index: idx,
              label: lvl.height ? `${lvl.height}p` : `${Math.round(lvl.bitrate / 1000)}k`,
              bitrate: lvl.bitrate,
            }))
            .sort((a, b) => b.bitrate - a.bitrate),
        ];
        setLevels(parsedLevels);
        setSelectedLevel(-1);

        if (initialTime > 1) {
          video.currentTime = initialTime;
        }
      });

      hls.on(Hls.Events.LEVEL_SWITCHED, (_event, data) => {
        const lvl = hls.levels[data.level];
        if (lvl?.height) {
          setActiveAutoHeight(lvl.height);
        }
      });
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = src;
      video.addEventListener(
        "loadedmetadata",
        () => {
          if (initialTime > 1) video.currentTime = initialTime;
        },
        { once: true }
      );
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [src, initialTime]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  // Load timeline preview sprite metadata alongside HLS master.m3u8
  useEffect(() => {
    setPreviewMeta(null);
    if (!src) return;
    const metaUrl = src.replace(/\/master\.m3u8(\?.*)?$/, "/preview_meta.json");
    if (metaUrl === src) return;

    let cancelled = false;
    fetch(metaUrl)
      .then((res) => (res.ok ? res.json() : null))
      .then((meta: PreviewMeta | null) => {
        if (!cancelled && meta && meta.spriteUrl) {
          setPreviewMeta(meta);
          // Preload sprite sheet for instant zero-lag scrubbing
          const img = new Image();
          img.src = mediaUrl(meta.spriteUrl);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [src]);

  const updateHoverAtClientX = (clientX: number) => {
    const el = timelineRef.current;
    if (!el || !duration) return;
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
    const ratio = rect.width > 0 ? x / rect.width : 0;
    setHoverPreview({
      time: ratio * duration,
      xPx: x,
      barWidth: rect.width,
    });
  };

  const revealControls = () => {
    setShowControls(true);
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) {
        setShowControls(false);
        setShowSettings(false);
      }
    }, 3000);
  };

  const togglePlay = () => {
    if (!canControl) return;
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  };

  const seekBy = (delta: number) => {
    if (!canControl) return;
    const v = videoRef.current;
    if (!v) return;
    const target = Math.max(0, Math.min(v.duration || 0, v.currentTime + delta));
    v.currentTime = target;
    setCurrentTime(target);
    onUserSeek?.(target);
  };

  const handleScrub = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canControl) return;
    const v = videoRef.current;
    if (!v) return;
    const target = Number(e.target.value);
    v.currentTime = target;
    setCurrentTime(target);
    onUserSeek?.(target);
  };

  const handleQualityChange = (levelIndex: number) => {
    setSelectedLevel(levelIndex);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = levelIndex;
    }
    setShowSettings(false);
  };

  const handleRateChange = (rate: number) => {
    if (!canControl) return;
    const v = videoRef.current;
    if (!v) return;
    v.playbackRate = rate;
    setPlaybackRate(rate);
    onUserRate?.(rate, v.currentTime);
  };

  const toggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
  };

  const handleVolume = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = videoRef.current;
    if (!v) return;
    const val = Number(e.target.value);
    v.volume = val;
    v.muted = val === 0;
    setVolume(val);
    setMuted(val === 0);
  };

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  const currentQualityLabel =
    selectedLevel === -1
      ? activeAutoHeight
        ? `Auto (${activeAutoHeight}p)`
        : "Auto"
      : levels.find((l) => l.index === selectedLevel)?.label || "Auto";

  const handleVideoTap = () => {
    setShowSettings(false);
    if (!isPlaying) {
      setShowControls(true);
      return;
    }
    if (showControls) {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      setShowControls(false);
    } else {
      revealControls();
    }
  };

  return (
    <div
      ref={containerRef}
      onMouseMove={revealControls}
      onMouseLeave={() => isPlaying && setShowControls(false)}
      onContextMenu={(e) => e.preventDefault()}
      className="group relative aspect-video w-full select-none overflow-hidden rounded-xl bg-black shadow-2xl ring-1 ring-zinc-800 sm:rounded-2xl"
    >
      <video
        ref={videoRef}
        poster={poster}
        playsInline
        controlsList="nodownload noremoteplayback"
        disablePictureInPicture
        onContextMenu={(e) => e.preventDefault()}
        onClick={handleVideoTap}
        onPlay={() => {
          setIsPlaying(true);
          if (!suppressEventsRef.current) {
            onUserPlay?.(videoRef.current?.currentTime || 0);
          }
        }}
        onPause={() => {
          setIsPlaying(false);
          setShowControls(true);
          if (!suppressEventsRef.current) {
            onUserPause?.(videoRef.current?.currentTime || 0);
          }
        }}
        onLoadedMetadata={(e) => {
          setDuration(e.currentTarget.duration || 0);
        }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          setCurrentTime(v.currentTime);
          if (v.buffered.length > 0) {
            setBuffered(v.buffered.end(v.buffered.length - 1));
          }
          onProgress?.(v.currentTime, v.duration || 0);
        }}
        onEnded={() => {
          setIsPlaying(false);
          onEnded?.();
        }}
        className="h-full w-full object-contain"
      />

      {/* Subtle anti-rip watermark */}
      {watermarkText && (
        <div className="pointer-events-none absolute left-3 top-3 z-10 select-none text-[11px] font-semibold tracking-wide text-white/20">
          QuorixStream • {watermarkText}
        </div>
      )}

      {/* Center on-screen Play / Pause button (YouTube style — only clicking this or bottom Play/Pause toggles playback) */}
      {canControl && (!isPlaying || showControls) && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            togglePlay();
            revealControls();
          }}
          aria-label={isPlaying ? "Pause video" : "Play video"}
          className={`absolute left-1/2 top-1/2 z-20 flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-white shadow-2xl transition hover:scale-110 sm:h-16 sm:w-16 ${
            isPlaying
              ? "bg-black/65 ring-1 ring-white/25 backdrop-blur-sm hover:bg-black/80"
              : "bg-fuchsia-600/90 shadow-fuchsia-600/40 hover:bg-fuchsia-500"
          }`}
        >
          {isPlaying ? (
            <Pause className="h-5 w-5 fill-current sm:h-7 sm:w-7" />
          ) : (
            <Play className="ml-0.5 h-5 w-5 fill-current sm:ml-1 sm:h-7 sm:w-7" />
          )}
        </button>
      )}

      {/* Controls Overlay */}
      <div
        className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/60 to-transparent px-4 pb-3 pt-10 transition-opacity duration-200 ${
          showControls ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        {/* Scrub Bar with Timeline Video Frame Preview */}
        <div
          ref={timelineRef}
          onMouseMove={(e) => updateHoverAtClientX(e.clientX)}
          onMouseLeave={() => setHoverPreview(null)}
          onTouchStart={(e) => {
            if (e.touches[0]) updateHoverAtClientX(e.touches[0].clientX);
          }}
          onTouchMove={(e) => {
            if (e.touches[0]) updateHoverAtClientX(e.touches[0].clientX);
          }}
          onTouchEnd={() => setHoverPreview(null)}
          className="relative mb-2.5 flex items-center py-1.5"
        >
          {/* Floating Video Frame Preview Popup */}
          {hoverPreview && duration > 0 && (() => {
            const frameW = previewMeta?.width || 160;
            const frameH = previewMeta?.height || 90;
            const halfW = frameW / 2;
            const clampedLeft = Math.max(
              halfW,
              Math.min(hoverPreview.barWidth - halfW, hoverPreview.xPx)
            );

            let bgStyle: React.CSSProperties | undefined;
            if (previewMeta) {
              const rawIdx = Math.floor(hoverPreview.time / previewMeta.interval);
              const idx = Math.max(0, Math.min(previewMeta.count - 1, rawIdx));
              const col = idx % previewMeta.cols;
              const row = Math.floor(idx / previewMeta.cols);
              bgStyle = {
                width: `${frameW}px`,
                height: `${frameH}px`,
                backgroundImage: `url(${mediaUrl(previewMeta.spriteUrl)})`,
                backgroundPosition: `-${col * frameW}px -${row * frameH}px`,
                backgroundSize: `${previewMeta.cols * frameW}px ${previewMeta.rows * frameH}px`,
                backgroundRepeat: "no-repeat",
              };
            }

            return (
              <div
                style={{ left: `${clampedLeft}px` }}
                className="pointer-events-none absolute bottom-6 z-30 -translate-x-1/2 flex flex-col items-center"
              >
                {previewMeta ? (
                  <div className="overflow-hidden rounded-lg border-2 border-fuchsia-500/80 bg-black shadow-2xl shadow-black/80">
                    <div style={bgStyle} />
                    <div className="bg-zinc-950/95 py-0.5 text-center text-[11px] font-bold tabular-nums text-white">
                      {formatDuration(hoverPreview.time)}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-md border border-zinc-700 bg-zinc-950/95 px-2 py-0.5 text-[11px] font-bold tabular-nums text-white shadow-lg">
                    {formatDuration(hoverPreview.time)}
                  </div>
                )}
              </div>
            );
          })()}

          <div className="pointer-events-none absolute inset-x-0 h-1.5 overflow-hidden rounded-full bg-zinc-700/80">
            <div
              className="h-full bg-zinc-500/70"
              style={{ width: `${duration ? (buffered / duration) * 100 : 0}%` }}
            />
            {hoverPreview && hoverPreview.barWidth > 0 && (
              <div
                className="absolute inset-y-0 left-0 bg-white/30"
                style={{ width: `${(hoverPreview.xPx / hoverPreview.barWidth) * 100}%` }}
              />
            )}
          </div>
          <input
            type="range"
            min={0}
            max={duration || 100}
            step={0.1}
            value={currentTime}
            disabled={!canControl}
            onChange={handleScrub}
            className="relative z-10 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-transparent accent-fuchsia-500 disabled:cursor-not-allowed"
          />
        </div>

        <div className="flex items-center justify-between gap-1 sm:gap-2">
          <div className="flex items-center gap-1 sm:gap-3">
            <button
              onClick={togglePlay}
              disabled={!canControl}
              className="rounded-lg p-1.5 text-white transition hover:bg-white/10 disabled:opacity-40"
              title={canControl ? (isPlaying ? "Pause" : "Play") : "Host controls playback"}
            >
              {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 fill-current" />}
            </button>

            <button
              onClick={() => seekBy(-10)}
              disabled={!canControl}
              className="hidden rounded-lg p-1.5 text-zinc-200 transition hover:bg-white/10 disabled:opacity-40 sm:inline-flex"
              title="Back 10s"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              onClick={() => seekBy(10)}
              disabled={!canControl}
              className="hidden rounded-lg p-1.5 text-zinc-200 transition hover:bg-white/10 disabled:opacity-40 sm:inline-flex"
              title="Forward 10s"
            >
              <RotateCw className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-1.5">
              <button
                onClick={toggleMute}
                className="rounded-lg p-1.5 text-zinc-200 transition hover:bg-white/10"
              >
                {muted || volume === 0 ? (
                  <VolumeX className="h-5 w-5" />
                ) : (
                  <Volume2 className="h-5 w-5" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                onChange={handleVolume}
                className="hidden w-20 cursor-pointer accent-fuchsia-500 sm:block"
              />
            </div>

            <span className="text-[11px] font-medium tabular-nums text-zinc-300 sm:text-xs">
              {formatDuration(currentTime)} / {formatDuration(duration)}
            </span>
          </div>

          <div className="relative flex items-center gap-1 sm:gap-2">
            {!canControl && (
              <span className="hidden rounded bg-amber-500/20 px-2 py-0.5 text-[11px] font-medium text-amber-300 sm:inline">
                Synced to Host
              </span>
            )}

            <button
              onClick={() => setShowSettings((s) => !s)}
              className="flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[11px] font-semibold text-white transition hover:bg-white/20 sm:px-2.5 sm:text-xs"
            >
              <Settings className="h-3.5 w-3.5" />
              <span className="max-w-[72px] truncate sm:max-w-none">{currentQualityLabel}</span>
            </button>

            {showSettings && (
              <div className="absolute bottom-11 right-0 z-30 w-48 rounded-xl border border-zinc-700/80 bg-zinc-950/95 p-3 shadow-2xl backdrop-blur-md sm:right-10 sm:w-56">
                <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  Adaptive Quality
                </p>
                <div className="mb-3 flex flex-col gap-1">
                  {levels.map((lvl) => (
                    <button
                      key={lvl.index}
                      onClick={() => handleQualityChange(lvl.index)}
                      className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition ${
                        selectedLevel === lvl.index
                          ? "bg-fuchsia-600 text-white"
                          : "text-zinc-300 hover:bg-zinc-800"
                      }`}
                    >
                      <span>{lvl.label}</span>
                      {lvl.index === -1 && activeAutoHeight && (
                        <span className="text-[10px] opacity-80">{activeAutoHeight}p</span>
                      )}
                    </button>
                  ))}
                </div>

                {canControl && (
                  <>
                    <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                      Playback Speed
                    </p>
                    <div className="grid grid-cols-3 gap-1">
                      {[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => (
                        <button
                          key={r}
                          onClick={() => handleRateChange(r)}
                          className={`rounded-md py-1 text-xs font-medium transition ${
                            playbackRate === r
                              ? "bg-fuchsia-600 text-white"
                              : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
                          }`}
                        >
                          {r}x
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            <button
              onClick={toggleFullscreen}
              className="rounded-lg p-1.5 text-white transition hover:bg-white/10"
              title="Fullscreen"
            >
              {isFullscreen ? <Minimize className="h-5 w-5" /> : <Maximize className="h-5 w-5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});
