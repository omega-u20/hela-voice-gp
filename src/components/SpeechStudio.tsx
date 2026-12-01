import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Clock,
  Copy,
  Languages,
  Loader2,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  SINHALA_PRESETS,
  STYLE_PRESETS,
  VOICE_OPTIONS,
} from '../lib/sinhalaPresets';
import { extractWaveformPeaks } from '../lib/audio';
import { syncCooldownFromResponse, useRequestCooldown } from '../lib/cooldown';
import { parseJsonResponse } from '../lib/http';
import { HistoryItem, RewriteTone, TtsEngine, VoiceName } from '../types';
import { WaveformPlayer } from './WaveformPlayer';

interface SpeechStudioProps {
  initialText?: string;
  onSaveHistory: (item: HistoryItem) => void;
  onSendAudioToTranscriber: (audioBase64: string, mimeType: string) => void;
}

export function SpeechStudio({
  initialText,
  onSaveHistory,
  onSendAudioToTranscriber,
}: SpeechStudioProps) {
  const [text, setText] = useState(
    initialText || SINHALA_PRESETS[0].text
  );
  const [voice, setVoice] = useState<VoiceName>('Kore');
  const [engine, setEngine] = useState<TtsEngine>('lite');
  const [stylePresetId, setStylePresetId] = useState<string>('natural');
  const [customStyle, setCustomStyle] = useState<string>('');
  const [rewriteTone, setRewriteTone] = useState<RewriteTone>('formal_news');

  const [isGenerating, setIsGenerating] = useState(false);
  const [isTransliterating, setIsTransliterating] = useState(false);
  const [isRewriting, setIsRewriting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { cooldownRemainingSec, cooldownLabel } = useRequestCooldown();

  const [audioResult, setAudioResult] = useState<{
    base64: string;
    mimeType: string;
    voiceUsed: string;
    modelUsed: string;
    durationSec: number;
  } | null>(null);

  // Sync if parent passes new initialText from Transcriber/History
  React.useEffect(() => {
    if (initialText !== undefined && initialText.trim() !== '') {
      setText(initialText);
    }
  }, [initialText]);

  const charCount = text.length;
  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;

  const activeStylePrompt =
    customStyle.trim() ||
    STYLE_PRESETS.find((s) => s.id === stylePresetId)?.prompt ||
    '';

  const handleSynthesize = async () => {
    if (!text.trim()) {
      setError('Enter Sinhala or Singlish text before generating speech.');
      return;
    }
    setError(null);
    setIsGenerating(true);

    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: text.trim(),
          voiceName: voice,
          style: activeStylePrompt,
          engine,
        }),
      });
      const data = await parseJsonResponse<any>(res);
      syncCooldownFromResponse(res, data);
      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate Sinhala speech.');
      }

      const { duration } = await extractWaveformPeaks(data.audioBase64, 32);

      setAudioResult({
        base64: data.audioBase64,
        mimeType: data.mimeType || 'audio/wav',
        voiceUsed: data.voiceUsed || voice,
        modelUsed: data.modelUsed || 'gemini-3.8-flash-lite-tts',
        durationSec: duration,
      });

      onSaveHistory({
        id: `tts-${Date.now()}`,
        type: 'tts',
        createdAt: Date.now(),
        title: text.trim().slice(0, 64) + (text.trim().length > 64 ? '…' : ''),
        sinhalaText: text.trim(),
        voiceLabel: `${data.voiceUsed || voice} · ${
          STYLE_PRESETS.find((s) => s.id === stylePresetId)?.label || 'Custom'
        }`,
        durationSec: duration,
        audioBase64: data.audioBase64,
        audioMimeType: data.mimeType || 'audio/wav',
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to generate speech.'
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleTransliterate = async () => {
    if (!text.trim()) return;
    setError(null);
    setIsTransliterating(true);
    try {
      const res = await fetch('/api/sinhala/transliterate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      const data = await parseJsonResponse<any>(res);
      syncCooldownFromResponse(res, data);
      if (!res.ok) {
        throw new Error(data.error || 'Singlish conversion failed.');
      }
      if (data.sinhalaText) {
        setText(data.sinhalaText);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Singlish conversion failed.'
      );
    } finally {
      setIsTransliterating(false);
    }
  };

  const handleRewrite = async () => {
    if (!text.trim()) return;
    setError(null);
    setIsRewriting(true);
    try {
      const res = await fetch('/api/sinhala/rewrite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, tone: rewriteTone }),
      });
      const data = await parseJsonResponse<any>(res);
      syncCooldownFromResponse(res, data);
      if (!res.ok) {
        throw new Error(data.error || 'Tone adaptation failed.');
      }
      if (data.sinhalaText) {
        setText(data.sinhalaText);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tone adaptation failed.');
    } finally {
      setIsRewriting(false);
    }
  };

  const handleCopyText = async () => {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored silently
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left column: Sinhala script editor & linguistic tools */}
        <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Sinhala Script Input
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Type in Sinhala Unicode or Romanized Singlish and convert before synthesizing.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyText}
                disabled={!text.trim()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-teal-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setText('');
                  setError(null);
                }}
                disabled={!text}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear
              </button>
            </div>
          </div>

          {/* Preset samples */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mr-1">
              Samples:
            </span>
            {SINHALA_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setText(preset.text);
                  setStylePresetId(preset.recommendedStyle);
                  setError(null);
                }}
                className="px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={8}
            maxLength={4000}
            placeholder="සිංහල පෙළ මෙහි ලියන්න... (or type Singlish e.g. 'Ayubowan, kohomada oyata?' and click Convert Singlish)"
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 px-4 py-3.5 font-sinhala text-base sm:text-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 dark:focus:border-teal-500 resize-y transition-colors"
          />

          {/* Linguistic tools & counts */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleTransliterate}
                disabled={isTransliterating || !text.trim()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                {isTransliterating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Languages className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                )}
                Convert Singlish → සිංහල
              </button>

              <div className="flex items-center gap-1.5">
                <select
                  value={rewriteTone}
                  onChange={(e) => setRewriteTone(e.target.value as RewriteTone)}
                  aria-label="Target Sinhala register"
                  className="px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-teal-600"
                >
                  <option value="formal_news">Formal News</option>
                  <option value="conversational">Conversational</option>
                  <option value="polite_ivr">Polite Customer Care</option>
                  <option value="storytelling">Storytelling</option>
                </select>
                <button
                  type="button"
                  onClick={handleRewrite}
                  disabled={isRewriting || !text.trim()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {isRewriting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                  )}
                  Adapt Tone
                </button>
              </div>
            </div>

            <div className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400 whitespace-nowrap">
              {wordCount} words <span aria-hidden="true">·</span> {charCount}/4000 chars
            </div>
          </div>
        </div>

        {/* Right column: Voice & Prosody Configuration */}
        <div className="lg:col-span-5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Voice & Prosody
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Choose a studio voice persona and Sri Lankan speaking style.
            </p>
          </div>

          {/* Engine segmented selector */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Synthesis Model
            </label>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setEngine('lite')}
                className={`px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  engine === 'lite'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Fast Standard
              </button>
              <button
                type="button"
                onClick={() => setEngine('pro')}
                className={`px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  engine === 'pro'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Expressive Voice
              </button>
            </div>
          </div>

          {/* Voice list */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Speaker Voice
            </label>
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
              {VOICE_OPTIONS.map((v) => {
                const selected = voice === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setVoice(v.id)}
                    className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      selected
                        ? 'bg-teal-50/80 dark:bg-teal-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                        <span>{v.label}</span>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                          ·
                        </span>
                        <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                          {v.timbre}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {v.bestFor}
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

          {/* Style Direction */}
          <div className="space-y-2">
            <label
              htmlFor="tts-style-select"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              Delivery Style
            </label>
            <select
              id="tts-style-select"
              value={stylePresetId}
              onChange={(e) => setStylePresetId(e.target.value)}
              className="w-full px-3 py-2 text-sm text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-teal-600"
            >
              {STYLE_PRESETS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>

            <input
              type="text"
              value={customStyle}
              onChange={(e) => setCustomStyle(e.target.value)}
              placeholder="Optional custom direction (e.g., slow & dramatic)"
              className="w-full px-3 py-2 text-xs text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg placeholder:text-slate-400 focus:outline-none focus:border-teal-600"
            />
          </div>

          <button
            type="button"
            onClick={handleSynthesize}
            disabled={isGenerating || cooldownRemainingSec > 0 || !text.trim()}
            className="w-full py-3 px-5 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 transition-colors cursor-pointer"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Synthesizing Sinhala Speech…
              </>
            ) : cooldownRemainingSec > 0 ? (
              <>
                <Clock className="w-4 h-4" />
                <span className="font-mono-tabular">Cooldown · {cooldownLabel}</span>
              </>
            ) : (
              <>
                <Volume2 className="w-4 h-4" />
                Generate Sinhala Speech
              </>
            )}
          </button>

          {cooldownRemainingSec > 0 && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              5-minute cooldown between requests to prevent 429 rate-limit errors on the shared API.
            </p>
          )}
        </div>
      </div>

      {/* Inline error notice */}
      {error && (
        <div
          role="alert"
          className="flex items-start gap-3 p-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-sm text-red-800 dark:text-red-300"
        >
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Loading skeleton */}
      {isGenerating && (
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 animate-pulse">
          <div className="h-4 w-48 bg-slate-200 dark:bg-slate-800 rounded mb-4" />
          <div className="h-12 w-full bg-slate-100 dark:bg-slate-800 rounded-lg" />
        </div>
      )}

      {/* Output Waveform Player */}
      {!isGenerating && audioResult && (
        <WaveformPlayer
          audioBase64={audioResult.base64}
          mimeType={audioResult.mimeType}
          title="Synthesized Sinhala Output"
          metaText={`${audioResult.voiceUsed} · ${
            STYLE_PRESETS.find((s) => s.id === stylePresetId)?.label || 'Custom'
          } · 24 kHz WAV`}
          downloadFilename={`helavoice-${audioResult.voiceUsed.toLowerCase()}.wav`}
          extraAction={
            <button
              type="button"
              onClick={() =>
                onSendAudioToTranscriber(
                  audioResult.base64,
                  audioResult.mimeType
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/50 hover:bg-teal-100 dark:hover:bg-teal-900/60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Verify in Transcriber
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          }
        />
      )}
    </div>
  );
}
