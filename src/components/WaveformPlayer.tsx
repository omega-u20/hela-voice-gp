import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Pause, Play, RotateCcw, Volume2 } from 'lucide-react';
import {
  base64ToBlob,
  downloadBase64Audio,
  extractWaveformPeaks,
  formatDuration,
} from '../lib/audio';

interface WaveformPlayerProps {
  audioBase64: string;
  mimeType?: string;
  title?: string;
  metaText?: string;
  downloadFilename?: string;
  extraAction?: React.ReactNode;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5];

export function WaveformPlayer({
  audioBase64,
  mimeType = 'audio/wav',
  title,
  metaText,
  downloadFilename = 'helavoice-sinhala.wav',
  extraAction,
}: WaveformPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [peaks, setPeaks] = useState<number[]>(() =>
    Array.from({ length: 68 }, () => 0.25)
  );

  const audioUrl = useMemo(() => {
    const blob = base64ToBlob(audioBase64, mimeType);
    return URL.createObjectURL(blob);
  }, [audioBase64, mimeType]);

  useEffect(() => {
    return () => {
      URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  useEffect(() => {
    let cancelled = false;
    setIsPlaying(false);
    setCurrentTime(0);

    extractWaveformPeaks(audioBase64, 68).then((res) => {
      if (cancelled) return;
      setPeaks(res.peaks);
      if (res.duration > 0) {
        setDuration(res.duration);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [audioBase64]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (isPlaying) {
      el.pause();
      setIsPlaying(false);
    } else {
      try {
        await el.play();
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
      }
    }
  };

  const handleRestart = async () => {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = 0;
    setCurrentTime(0);
    try {
      await el.play();
      setIsPlaying(true);
    } catch {
      setIsPlaying(false);
    }
  };

  const handleBarSeek = (index: number) => {
    const el = audioRef.current;
    if (!el || !duration) return;
    const targetTime = ((index + 0.5) / peaks.length) * duration;
    el.currentTime = targetTime;
    setCurrentTime(targetTime);
  };

  const cycleSpeed = () => {
    const idx = SPEED_OPTIONS.indexOf(playbackRate);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    setPlaybackRate(next);
  };

  const progressRatio = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  return (
    <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 transition-colors">
      <audio
        ref={audioRef}
        src={audioUrl}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(0);
        }}
      />

      <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
        <div className="min-w-0">
          {title && (
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {title}
            </h3>
          )}
          {metaText && (
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {metaText}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={cycleSpeed}
            className="px-3 py-1.5 text-xs font-mono-tabular font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Change playback speed"
          >
            {playbackRate}x
          </button>

          <button
            type="button"
            onClick={() =>
              downloadBase64Audio(audioBase64, mimeType, downloadFilename)
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download WAV
          </button>

          {extraAction}
        </div>
      </div>

      <div className="flex items-center gap-4">
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? 'Pause audio' : 'Play audio'}
            className="w-11 h-11 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 cursor-pointer"
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={handleRestart}
            aria-label="Restart audio"
            className="w-9 h-9 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>

        <div
          className="flex-1 flex items-center gap-[3px] h-12 select-none"
          role="slider"
          aria-label="Audio waveform progress"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
        >
          {peaks.map((peak, idx) => {
            const barProgress = (idx + 0.5) / peaks.length;
            const isPlayed = barProgress <= progressRatio;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => handleBarSeek(idx)}
                aria-label={`Seek to ${Math.round(barProgress * 100)}%`}
                className="flex-1 h-full flex items-center justify-center group cursor-pointer focus:outline-none"
              >
                <span
                  style={{ height: `${Math.max(14, Math.round(peak * 100))}%` }}
                  className={`w-full rounded-sm transition-colors duration-150 ${
                    isPlayed
                      ? 'bg-teal-600 dark:bg-teal-400'
                      : 'bg-slate-200 dark:bg-slate-700 group-hover:bg-slate-300 dark:group-hover:bg-slate-600'
                  }`}
                />
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 text-xs font-mono-tabular text-slate-600 dark:text-slate-400 shrink-0">
          <Volume2 className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 hidden sm:block" />
          <span>{formatDuration(currentTime)}</span>
          <span className="text-slate-300 dark:text-slate-600">/</span>
          <span>{formatDuration(duration)}</span>
        </div>
      </div>
    </div>
  );
}
