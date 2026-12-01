import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Clock,
  Copy,
  Download,
  FileAudio,
  Film,
  Loader2,
  Mic,
  Pause,
  Play,
  Square,
  Upload,
} from 'lucide-react';
import {
  blobToBase64,
  downloadTextFile,
  extractWaveformPeaks,
  formatDuration,
} from '../lib/audio';
import { syncCooldownFromResponse, useRequestCooldown } from '../lib/cooldown';
import { parseJsonResponse } from '../lib/http';
import {
  HistoryItem,
  TranscriptionMode,
  TranscriptionResult,
} from '../types';
import { WaveformPlayer } from './WaveformPlayer';

interface AudioTranscriberProps {
  incomingAudio?: { base64: string; mimeType: string; nonce: number } | null;
  autoFocusMicNonce?: number;
  onSaveHistory: (item: HistoryItem) => void;
  onSendToSpeechStudio: (sinhalaText: string) => void;
}

const MAX_FILE_BYTES = 200 * 1024 * 1024;
const CHUNK_SIZE_BYTES = 4 * 1024 * 1024; // 4 MB chunks stay well under proxy 32 MB limits
const VIDEO_EXTENSIONS = /\.(mp4|mov|m4v|mkv|avi|webm)$/i;

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function isVideoFile(file: File): boolean {
  if (file.type.startsWith('video/')) return true;
  if (!file.type && VIDEO_EXTENSIONS.test(file.name)) return true;
  return /\.(mp4|mov|m4v|mkv|avi)$/i.test(file.name);
}

export function AudioTranscriber({
  incomingAudio,
  autoFocusMicNonce,
  onSaveHistory,
  onSendToSpeechStudio,
}: AudioTranscriberProps) {
  const [mode, setMode] = useState<TranscriptionMode>('sinhala');
  const [includeEnrichment, setIncludeEnrichment] = useState(true);

  const [audioData, setAudioData] = useState<{
    base64: string;
    mimeType: string;
    label: string;
    sizeLabel?: string;
  } | null>(null);

  const [uploadedFile, setUploadedFile] = useState<{
    file: File;
    objectUrl: string;
    isVideo: boolean;
    label: string;
    mimeType: string;
    sizeLabel: string;
  } | null>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const [isTranscribing, setIsTranscribing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [statusStage, setStatusStage] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TranscriptionResult | null>(null);
  const [activeOutputTab, setActiveOutputTab] = useState<
    'sinhala' | 'romanized' | 'english'
  >('sinhala');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const { cooldownRemainingSec, cooldownLabel } = useRequestCooldown();

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const uploadedUrlRef = useRef<string | null>(null);

  const cleanupRecordingResources = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
  };

  useEffect(() => {
    return () => {
      cleanupRecordingResources();
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      if (uploadedUrlRef.current) {
        URL.revokeObjectURL(uploadedUrlRef.current);
      }
    };
  }, []);

  const clearUploadedFile = () => {
    if (uploadedUrlRef.current) {
      URL.revokeObjectURL(uploadedUrlRef.current);
      uploadedUrlRef.current = null;
    }
    setUploadedFile(null);
  };

  const applyTranscriptionSuccess = async (
    data: TranscriptionResult,
    label: string,
    inlineAudio?: { base64: string; mimeType: string }
  ) => {
    const nextResult: TranscriptionResult = {
      transcript: data.transcript,
      cleanedTranscript: data.cleanedTranscript,
      romanized: data.romanized,
      englishTranslation: data.englishTranslation,
      detectedLanguage: data.detectedLanguage,
      summary: data.summary,
    };
    setResult(nextResult);
    setActiveOutputTab('sinhala');

    let duration = 0;
    if (inlineAudio) {
      const peaksRes = await extractWaveformPeaks(inlineAudio.base64, 24);
      duration = peaksRes.duration;
    }

    const primaryText = nextResult.cleanedTranscript || nextResult.transcript;

    onSaveHistory({
      id: `tr-${Date.now()}`,
      type: 'transcription',
      createdAt: Date.now(),
      title: label,
      sinhalaText: primaryText,
      secondaryText: nextResult.englishTranslation || nextResult.romanized,
      voiceLabel: nextResult.detectedLanguage || 'Sinhala Media',
      durationSec: duration || undefined,
      audioBase64: inlineAudio?.base64,
      audioMimeType: inlineAudio?.mimeType,
    });
  };

  const runInlineTranscription = async (
    base64: string,
    mimeType: string,
    label: string
  ) => {
    setError(null);
    setUploadProgress(null);
    setStatusStage('Transcribing Sinhala audio…');
    setIsTranscribing(true);
    try {
      const res = await fetch('/api/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: base64,
          mimeType,
          mode,
          enrich: includeEnrichment,
        }),
      });
      const data = await parseJsonResponse<TranscriptionResult & { error?: string; retryAfterSec?: number; cooldownUntil?: number }>(res);
      syncCooldownFromResponse(res, data);
      if (!res.ok) {
        throw new Error(data.error || 'Transcription failed.');
      }

      await applyTranscriptionSuccess(data, label, { base64, mimeType });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to transcribe audio.'
      );
    } finally {
      setIsTranscribing(false);
      setStatusStage('');
    }
  };

  const runChunkedUploadTranscription = async (
    blob: Blob,
    originalName: string,
    mimeType: string,
    label: string
  ) => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setError(null);
    setIsTranscribing(true);
    setUploadProgress(0);
    setStatusStage('Initializing upload…');

    try {
      // 1. Initialize upload session
      const initRes = await fetch('/api/transcribe/upload/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          originalName,
          mimeType,
          totalSize: blob.size,
        }),
        signal: controller.signal,
      });
      const initData = await parseJsonResponse<{ uploadId?: string; error?: string; retryAfterSec?: number; cooldownUntil?: number }>(initRes);
      syncCooldownFromResponse(initRes, initData);
      if (!initRes.ok || !initData.uploadId) {
        throw new Error(initData.error || 'Failed to initialize media upload.');
      }

      const uploadId = initData.uploadId;

      // 2. Stream 4 MB chunks sequentially (stays safely under proxy 32 MB request limits)
      const totalBytes = blob.size;
      let offset = 0;
      setStatusStage('Uploading media to studio…');

      while (offset < totalBytes) {
        const end = Math.min(totalBytes, offset + CHUNK_SIZE_BYTES);
        const chunkBlob = blob.slice(offset, end);

        const chunkRes = await fetch(
          `/api/transcribe/upload/chunk/${encodeURIComponent(uploadId)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: chunkBlob,
            signal: controller.signal,
          }
        );
        const chunkData = await parseJsonResponse<{ ok?: boolean; error?: string }>(chunkRes);
        if (!chunkRes.ok) {
          throw new Error(chunkData.error || 'Failed to upload media chunk.');
        }

        offset = end;
        setUploadProgress(Math.min(100, Math.round((offset / totalBytes) * 100)));
      }

      // 3. Finalize upload & start async transcription job
      setUploadProgress(100);
      setStatusStage('Preparing media…');
      const completeRes = await fetch('/api/transcribe/upload/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uploadId,
          mode,
          enrich: includeEnrichment,
        }),
        signal: controller.signal,
      });
      const completeData = await parseJsonResponse<{ jobId?: string; error?: string; retryAfterSec?: number; cooldownUntil?: number }>(completeRes);
      syncCooldownFromResponse(completeRes, completeData);
      if (!completeRes.ok || !completeData.jobId) {
        throw new Error(completeData.error || 'Failed to start transcription job.');
      }

      const jobId = completeData.jobId;

      // 4. Poll job status until completion
      while (true) {
        if (controller.signal.aborted) {
          return;
        }
        await new Promise((r) => setTimeout(r, 1200));
        if (controller.signal.aborted) {
          return;
        }

        const jobRes = await fetch(
          `/api/transcribe/job/${encodeURIComponent(jobId)}`,
          { signal: controller.signal }
        );
        const jobData = await parseJsonResponse<{
          status?: 'processing' | 'done' | 'error';
          stage?: string;
          result?: TranscriptionResult;
          error?: string;
        }>(jobRes);

        if (!jobRes.ok) {
          throw new Error(jobData.error || 'Failed to check transcription status.');
        }

        if (jobData.stage) {
          setStatusStage(jobData.stage);
        }

        if (jobData.status === 'done' && jobData.result) {
          await applyTranscriptionSuccess(jobData.result, label);
          break;
        }

        if (jobData.status === 'error') {
          throw new Error(jobData.error || 'Media transcription failed.');
        }
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to transcribe uploaded media.'
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setUploadProgress(null);
      setStatusStage('');
      setIsTranscribing(false);
    }
  };

  // Handle audio forwarded from Speech Studio
  useEffect(() => {
    if (!incomingAudio) return;
    clearUploadedFile();
    const label = 'Synthesized Clip Verification';
    setAudioData({
      base64: incomingAudio.base64,
      mimeType: incomingAudio.mimeType,
      label,
    });
    runInlineTranscription(incomingAudio.base64, incomingAudio.mimeType, label);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingAudio?.nonce]);

  const drawLiveWaveform = () => {
    const canvas = canvasRef.current;
    const analyser = analyserRef.current;
    if (!canvas || !analyser) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const renderFrame = () => {
      if (!analyserRef.current) return;
      analyser.getByteFrequencyData(dataArray);
      const { width, height } = canvas;
      ctx.clearRect(0, 0, width, height);

      const barCount = 48;
      const step = Math.max(1, Math.floor(bufferLength / barCount));
      const barWidth = width / barCount;

      for (let i = 0; i < barCount; i++) {
        const val = dataArray[i * step] / 255;
        const barH = Math.max(4, val * (height - 8));
        const x = i * barWidth + 1.5;
        const y = (height - barH) / 2;
        ctx.fillStyle = '#0D9488';
        ctx.beginPath();
        ctx.roundRect(x, y, Math.max(2, barWidth - 3), barH, 2);
        ctx.fill();
      }
      rafRef.current = requestAnimationFrame(renderFrame);
    };

    renderFrame();
  };

  const startRecording = async () => {
    setError(null);
    setResult(null);
    clearUploadedFile();

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Microphone recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const audioCtx = new AudioCtx();
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analyserRef.current = analyser;

      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
      ];
      const mimeType =
        preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };

      recorder.onstop = async () => {
        const finalMime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalMime });
        cleanupRecordingResources();
        setIsRecording(false);
        setIsPaused(false);

        if (blob.size < 256) {
          setError('Recording was too short. Please speak clearly and try again.');
          return;
        }

        const label = `Microphone Recording (${formatDuration(recordingSec || 1)})`;
        if (blob.size > 8 * 1024 * 1024) {
          await runChunkedUploadTranscription(blob, 'recording.webm', finalMime, label);
          return;
        }

        const base64 = await blobToBase64(blob);
        setAudioData({
          base64,
          mimeType: finalMime,
          label,
          sizeLabel: `${(blob.size / 1024).toFixed(0)} KB`,
        });
        await runInlineTranscription(base64, finalMime, label);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
      setIsPaused(false);
      setRecordingSec(0);

      timerRef.current = window.setInterval(() => {
        setRecordingSec((prev) => prev + 1);
      }, 1000);

      setTimeout(drawLiveWaveform, 50);
    } catch (err) {
      cleanupRecordingResources();
      setError(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone access was denied. Allow microphone permissions in your browser settings or upload an audio/video file instead.'
          : 'Could not start microphone recording.'
      );
    }
  };

  useEffect(() => {
    if (autoFocusMicNonce && autoFocusMicNonce > 0 && !isRecording) {
      startRecording();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFocusMicNonce]);

  const togglePauseRecording = () => {
    const rec = mediaRecorderRef.current;
    if (!rec) return;
    if (rec.state === 'recording') {
      rec.pause();
      setIsPaused(true);
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    } else if (rec.state === 'paused') {
      rec.resume();
      setIsPaused(false);
      timerRef.current = window.setInterval(() => {
        setRecordingSec((prev) => prev + 1);
      }, 1000);
    }
  };

  const stopRecording = () => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    }
  };

  const handleFileSelected = (file: File) => {
    setError(null);
    if (cooldownRemainingSec > 0) {
      setError(`Cooldown active. Please wait ${cooldownLabel} before uploading another file to avoid 429 rate-limit errors.`);
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError('Media file must be 200 MB or smaller.');
      return;
    }

    setAudioData(null);
    clearUploadedFile();

    const objectUrl = URL.createObjectURL(file);
    uploadedUrlRef.current = objectUrl;
    const isVideo = isVideoFile(file);
    const sizeLabel = formatFileSize(file.size);
    const mimeType =
      file.type || (isVideo ? 'video/mp4' : 'audio/mpeg');

    setUploadedFile({
      file,
      objectUrl,
      isVideo,
      label: file.name,
      mimeType,
      sizeLabel,
    });

    runChunkedUploadTranscription(file, file.name, mimeType, file.name);
  };

  const handleReTranscribe = () => {
    if (cooldownRemainingSec > 0) return;
    if (uploadedFile) {
      runChunkedUploadTranscription(
        uploadedFile.file,
        uploadedFile.label,
        uploadedFile.mimeType,
        uploadedFile.label
      );
    } else if (audioData) {
      runInlineTranscription(
        audioData.base64,
        audioData.mimeType,
        audioData.label
      );
    }
  };

  const primarySinhala =
    result?.cleanedTranscript || result?.transcript || '';

  const wordCount = primarySinhala.trim()
    ? primarySinhala.trim().split(/\s+/).length
    : 0;

  const copyText = async (key: string, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const hasLoadedMedia = Boolean(audioData || uploadedFile);

  return (
    <div className="space-y-6">
      {/* Capture & Settings Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Mic & File Upload */}
        <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Sinhala Audio &amp; Video Capture
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Record live microphone speech or upload MP4/video and audio files up to 200 MB.
              </p>
            </div>

            {isRecording && (
              <div className="flex items-center gap-2 text-xs font-mono-tabular font-semibold text-red-600 dark:text-red-400">
                <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />
                <span>REC {formatDuration(recordingSec)}</span>
              </div>
            )}
          </div>

          {/* Live Mic Recorder Panel */}
          <div className="border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 rounded-xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                {!isRecording ? (
                  <button
                    type="button"
                    onClick={startRecording}
                    disabled={isTranscribing || cooldownRemainingSec > 0}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-sm font-semibold disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {cooldownRemainingSec > 0 ? (
                      <>
                        <Clock className="w-4 h-4" />
                        <span className="font-mono-tabular">Cooldown · {cooldownLabel}</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-4 h-4" />
                        Start Recording
                      </>
                    )}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={stopRecording}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                      Stop &amp; Transcribe
                    </button>

                    <button
                      type="button"
                      onClick={togglePauseRecording}
                      className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {isPaused ? (
                        <>
                          <Play className="w-3.5 h-3.5" />
                          Resume
                        </>
                      ) : (
                        <>
                          <Pause className="w-3.5 h-3.5" />
                          Pause
                        </>
                      )}
                    </button>
                  </>
                )}
              </div>

              <span className="text-xs text-slate-500 dark:text-slate-400">
                {isRecording
                  ? isPaused
                    ? 'Recording paused'
                    : 'Listening for Sinhala speech…'
                  : '16-bit live capture'}
              </span>
            </div>

            {isRecording && (
              <canvas
                ref={canvasRef}
                width={560}
                height={56}
                className="w-full h-14 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              />
            )}
          </div>

          {/* Drag & Drop File Upload */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) handleFileSelected(file);
            }}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`border border-dashed rounded-xl p-6 text-center transition-colors cursor-pointer ${
              isDragging
                ? 'border-teal-600 bg-teal-50/50 dark:bg-teal-950/30'
                : 'border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-600 bg-white dark:bg-slate-900'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*,video/mp4,video/quicktime,video/webm,video/x-matroska,.mp4,.mov,.m4v,.mkv,.mp3,.wav,.m4a,.webm,.ogg,.flac,.aac"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFileSelected(file);
                e.target.value = '';
              }}
            />

            <div className="flex flex-col items-center gap-2">
              <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center">
                <Upload className="w-5 h-5" />
              </div>
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                Drop an MP4, video, or audio file here, or click to browse
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                MP4, MOV, WebM, MKV, MP3, WAV, M4A, OGG, FLAC <span aria-hidden="true">·</span> Max 200 MB
              </p>
            </div>
          </div>
        </div>

        {/* Right: Transcription Options */}
        <div className="lg:col-span-5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Transcription Settings
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Configure Sinhala script normalization and linguistic outputs.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Script Mode
            </label>
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
              {[
                {
                  id: 'sinhala' as const,
                  title: 'Pure Sinhala Script (සිංහල)',
                  desc: 'Transcribes speech cleanly into Sinhala Unicode.',
                },
                {
                  id: 'code_switched' as const,
                  title: 'Code-Switched (Sinhala + English)',
                  desc: 'Preserves spoken English technical words alongside Sinhala.',
                },
                {
                  id: 'verbatim' as const,
                  title: 'Verbatim Capture',
                  desc: 'Exact spoken phrasing including fillers and pauses.',
                },
              ].map((opt) => {
                const selected = mode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMode(opt.id)}
                    className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      selected
                        ? 'bg-teal-50/80 dark:bg-teal-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        {opt.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {opt.desc}
                      </p>
                    </div>
                    <span
                      className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                        selected
                          ? 'border-teal-700 dark:border-teal-400 bg-teal-700 dark:bg-teal-500'
                          : 'border-slate-300 dark:border-slate-600'
                      }`}
                    >
                      {selected && (
                        <span className="w-1.5 h-1.5 rounded-full bg-white" />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex items-start gap-3 pt-1 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeEnrichment}
              onChange={(e) => setIncludeEnrichment(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <div>
              <span className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                Include Singlish &amp; English Translation
              </span>
              <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Generates Romanized phonetic Singlish and English meaning alongside Sinhala Unicode.
              </span>
            </div>
          </label>

          {hasLoadedMedia && (
            <button
              type="button"
              onClick={handleReTranscribe}
              disabled={isTranscribing || cooldownRemainingSec > 0}
              className="w-full py-2.5 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 transition-colors cursor-pointer"
            >
              {isTranscribing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {statusStage || 'Transcribing Media…'}
                </>
              ) : cooldownRemainingSec > 0 ? (
                <>
                  <Clock className="w-4 h-4" />
                  <span className="font-mono-tabular">Cooldown · {cooldownLabel}</span>
                </>
              ) : (
                <>
                  {uploadedFile?.isVideo ? (
                    <Film className="w-4 h-4" />
                  ) : (
                    <FileAudio className="w-4 h-4" />
                  )}
                  Re-Transcribe Loaded Media
                </>
              )}
            </button>
          )}

          {cooldownRemainingSec > 0 && (
            <div className="flex items-center gap-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
              <Clock className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
              <span>
                5-minute cooldown active (<span className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-100">{cooldownLabel}</span>) to prevent 429 rate-limit errors.
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Inline Preview: Mic / Small Audio WaveformPlayer */}
      {audioData && (
        <WaveformPlayer
          audioBase64={audioData.base64}
          mimeType={audioData.mimeType}
          title={audioData.label}
          metaText={[audioData.mimeType, audioData.sizeLabel]
            .filter(Boolean)
            .join(' · ')}
          downloadFilename="helavoice-source-audio.wav"
        />
      )}

      {/* Inline Preview: Uploaded Video or Audio File */}
      {uploadedFile && (
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {uploadedFile.label}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {uploadedFile.isVideo ? 'Video' : 'Audio'} <span aria-hidden="true">·</span>{' '}
                {uploadedFile.mimeType} <span aria-hidden="true">·</span>{' '}
                {uploadedFile.sizeLabel}
              </p>
            </div>
          </div>

          {uploadedFile.isVideo ? (
            <video
              controls
              playsInline
              src={uploadedFile.objectUrl}
              className="w-full max-h-80 rounded-lg bg-slate-950 border border-slate-200 dark:border-slate-800"
            />
          ) : (
            <audio
              controls
              src={uploadedFile.objectUrl}
              className="w-full"
            />
          )}
        </div>
      )}

      {/* Error alert */}
      {error && (
        <div
          role="alert"
          className="flex items-start gap-3 p-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-sm text-red-800 dark:text-red-300"
        >
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Upload & Transcribing Progress / Skeleton */}
      {isTranscribing && (
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-3 text-sm font-medium text-slate-800 dark:text-slate-200">
            <div className="flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-teal-700 dark:text-teal-400" />
              <span>{statusStage || 'Processing & transcribing Sinhala speech…'}</span>
            </div>
            {uploadProgress !== null && (
              <span className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
                {uploadProgress}%
              </span>
            )}
          </div>

          {uploadProgress !== null && (
            <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                style={{ width: `${uploadProgress}%` }}
                className="h-full bg-teal-700 dark:bg-teal-500 transition-all duration-150"
              />
            </div>
          )}

          <div className="space-y-2.5 animate-pulse pt-1">
            <div className="h-4 w-full bg-slate-100 dark:bg-slate-800 rounded" />
            <div className="h-4 w-5/6 bg-slate-100 dark:bg-slate-800 rounded" />
            <div className="h-4 w-2/3 bg-slate-100 dark:bg-slate-800 rounded" />
          </div>
        </div>
      )}

      {/* Transcript Output Panel */}
      {!isTranscribing && result && (
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Transcription Output
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {result.detectedLanguage || 'Sinhala'} <span aria-hidden="true">·</span>{' '}
                {wordCount} words <span aria-hidden="true">·</span>{' '}
                {primarySinhala.length} chars
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => copyText('primary', primarySinhala)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
              >
                {copiedKey === 'primary' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-teal-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy Sinhala
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  const fullExport = [
                    '=== SINHALA TRANSCRIPT ===',
                    primarySinhala,
                    result.romanized
                      ? `\n=== SINGLISH (ROMANIZED) ===\n${result.romanized}`
                      : '',
                    result.englishTranslation
                      ? `\n=== ENGLISH TRANSLATION ===\n${result.englishTranslation}`
                      : '',
                  ]
                    .filter(Boolean)
                    .join('\n');
                  downloadTextFile(fullExport, 'helavoice-transcript.txt');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Export TXT
              </button>

              <button
                type="button"
                onClick={() => onSendToSpeechStudio(primarySinhala)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/50 hover:bg-teal-100 dark:hover:bg-teal-900/60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                Speak in Studio
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {(result.romanized || result.englishTranslation) && (
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setActiveOutputTab('sinhala')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  activeOutputTab === 'sinhala'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Sinhala Unicode
              </button>
              {result.romanized && (
                <button
                  type="button"
                  onClick={() => setActiveOutputTab('romanized')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    activeOutputTab === 'romanized'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Singlish Phonetic
                </button>
              )}
              {result.englishTranslation && (
                <button
                  type="button"
                  onClick={() => setActiveOutputTab('english')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    activeOutputTab === 'english'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  English Translation
                </button>
              )}
            </div>
          )}

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
            {activeOutputTab === 'sinhala' && (
              <p className="font-sinhala text-lg text-slate-900 dark:text-slate-100 whitespace-pre-wrap select-all">
                {primarySinhala}
              </p>
            )}
            {activeOutputTab === 'romanized' && (
              <p className="text-base leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap select-all">
                {result.romanized}
              </p>
            )}
            {activeOutputTab === 'english' && (
              <p className="text-base leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap select-all">
                {result.englishTranslation}
              </p>
            )}
          </div>

          {result.summary && (
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                Summary
              </p>
              <p className="text-sm text-slate-700 dark:text-slate-300">
                {result.summary}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
