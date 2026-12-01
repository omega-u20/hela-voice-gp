import React, { useState } from 'react';
import {
  AlertCircle,
  Clock,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import {
  DEFAULT_DIALOGUE_SPEAKERS,
  DEFAULT_DIALOGUE_TURNS,
  VOICE_OPTIONS,
} from '../lib/sinhalaPresets';
import { extractWaveformPeaks } from '../lib/audio';
import { syncCooldownFromResponse, useRequestCooldown } from '../lib/cooldown';
import { parseJsonResponse } from '../lib/http';
import {
  DialogueSpeaker,
  DialogueTurn,
  HistoryItem,
  VoiceName,
} from '../types';
import { WaveformPlayer } from './WaveformPlayer';

interface DialogueStudioProps {
  onSaveHistory: (item: HistoryItem) => void;
}

export function DialogueStudio({ onSaveHistory }: DialogueStudioProps) {
  const [speakers, setSpeakers] = useState<[DialogueSpeaker, DialogueSpeaker]>(
    DEFAULT_DIALOGUE_SPEAKERS
  );
  const [turns, setTurns] = useState<DialogueTurn[]>(DEFAULT_DIALOGUE_TURNS);
  const [topic, setTopic] = useState('');
  const [isDrafting, setIsDrafting] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { cooldownRemainingSec, cooldownLabel } = useRequestCooldown();
  const [audioResult, setAudioResult] = useState<{
    base64: string;
    mimeType: string;
  } | null>(null);

  const updateSpeaker = (
    index: 0 | 1,
    patch: Partial<DialogueSpeaker>
  ) => {
    const oldName = speakers[index].name;
    const nextSpeakers: [DialogueSpeaker, DialogueSpeaker] = [
      speakers[0],
      speakers[1],
    ];
    nextSpeakers[index] = { ...nextSpeakers[index], ...patch };
    setSpeakers(nextSpeakers);

    if (patch.name && patch.name !== oldName) {
      setTurns((prev) =>
        prev.map((t) =>
          t.speaker === oldName ? { ...t, speaker: patch.name! } : t
        )
      );
    }
  };

  const addTurn = () => {
    const lastSpeaker = turns[turns.length - 1]?.speaker;
    const nextSpeaker =
      lastSpeaker === speakers[0].name ? speakers[1].name : speakers[0].name;
    setTurns((prev) => [
      ...prev,
      {
        id: `turn-${Date.now()}`,
        speaker: nextSpeaker,
        text: '',
      },
    ]);
  };

  const removeTurn = (id: string) => {
    if (turns.length <= 1) return;
    setTurns((prev) => prev.filter((t) => t.id !== id));
  };

  const handleDraftDialogue = async () => {
    const draftTopic = topic.trim() || 'Planning a weekend trip to Kandy by train';
    setError(null);
    setIsDrafting(true);
    try {
      const res = await fetch('/api/sinhala/draft-dialogue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: draftTopic,
          speakerA: speakers[0].name,
          speakerB: speakers[1].name,
        }),
      });
      const data = await parseJsonResponse<any>(res);
      syncCooldownFromResponse(res, data);
      if (!res.ok) {
        throw new Error(data.error || 'Could not draft dialogue.');
      }
      if (Array.isArray(data.turns) && data.turns.length > 0) {
        setTurns(
          data.turns.map(
            (t: { speaker: string; text: string }, idx: number) => ({
              id: `turn-${Date.now()}-${idx}`,
              speaker:
                t.speaker === speakers[1].name
                  ? speakers[1].name
                  : speakers[0].name,
              text: t.text,
            })
          )
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to draft Sinhala dialogue.'
      );
    } finally {
      setIsDrafting(false);
    }
  };

  const handleSynthesizeDialogue = async () => {
    const validTurns = turns.filter((t) => t.text.trim());
    if (validTurns.length === 0) {
      setError('Add at least one non-empty dialogue turn.');
      return;
    }

    setError(null);
    setIsGenerating(true);

    try {
      const res = await fetch('/api/tts/dialogue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          speakers,
          turns: validTurns,
        }),
      });
      const data = await parseJsonResponse<any>(res);
      syncCooldownFromResponse(res, data);
      if (!res.ok) {
        throw new Error(data.error || 'Failed to synthesize dialogue.');
      }

      const { duration } = await extractWaveformPeaks(data.audioBase64, 32);
      setAudioResult({
        base64: data.audioBase64,
        mimeType: data.mimeType || 'audio/wav',
      });

      const combinedScript = validTurns
        .map((t) => `${t.speaker}: ${t.text.trim()}`)
        .join('\n');

      onSaveHistory({
        id: `dlg-${Date.now()}`,
        type: 'dialogue',
        createdAt: Date.now(),
        title: `${speakers[0].name} & ${speakers[1].name} (${validTurns.length} turns)`,
        sinhalaText: combinedScript,
        voiceLabel: `${speakers[0].voiceName} + ${speakers[1].voiceName}`,
        durationSec: duration,
        audioBase64: data.audioBase64,
        audioMimeType: data.mimeType || 'audio/wav',
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Dialogue synthesis failed.'
      );
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* AI Dialogue Topic Drafter */}
      <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex-1 min-w-0">
          <input
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Enter a topic to draft a Sinhala conversation (e.g., Kandy train trip, tech startup interview)..."
            className="w-full px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg placeholder:text-slate-400 focus:outline-none focus:border-teal-600"
          />
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDraftDialogue}
            disabled={isDrafting}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 rounded-lg disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            {isDrafting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            Draft Sinhala Script
          </button>
          <button
            type="button"
            onClick={() => {
              setSpeakers(DEFAULT_DIALOGUE_SPEAKERS);
              setTurns(DEFAULT_DIALOGUE_TURNS);
              setError(null);
            }}
            className="px-3 py-2.5 text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            Reset Sample
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Dialogue Turns */}
        <div className="lg:col-span-8 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Dual-Speaker Script
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Supports backchanneling cues like <code className="font-mono-tabular">|ඔව්|</code> or vocal bursts like <code className="font-mono-tabular">&lt;breath&gt;</code>.
              </p>
            </div>
            <button
              type="button"
              onClick={addTurn}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/50 hover:bg-teal-100 dark:hover:bg-teal-900/60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Turn
            </button>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {turns.map((turn, idx) => (
              <div key={turn.id} className="py-4 first:pt-2 last:pb-2 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono-tabular text-slate-400 dark:text-slate-500 w-5">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <select
                      value={turn.speaker}
                      onChange={(e) =>
                        setTurns((prev) =>
                          prev.map((t) =>
                            t.id === turn.id
                              ? { ...t, speaker: e.target.value }
                              : t
                          )
                        )
                      }
                      aria-label={`Speaker for turn ${idx + 1}`}
                      className="px-2.5 py-1 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 rounded-md focus:outline-none"
                    >
                      <option value={speakers[0].name}>{speakers[0].name}</option>
                      <option value={speakers[1].name}>{speakers[1].name}</option>
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={() => removeTurn(turn.id)}
                    disabled={turns.length <= 1}
                    aria-label="Remove turn"
                    className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-30 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <textarea
                  value={turn.text}
                  onChange={(e) =>
                    setTurns((prev) =>
                      prev.map((t) =>
                        t.id === turn.id ? { ...t, text: e.target.value } : t
                      )
                    )
                  }
                  rows={2}
                  placeholder="සිංහල දෙබස මෙහි ලියන්න..."
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 px-3.5 py-2.5 font-sinhala text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-teal-600 resize-y"
                />
              </div>
            ))}
          </div>
        </div>

        {/* Right: 2-Speaker Config */}
        <div className="lg:col-span-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Speaker Cast
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Powered by Gemini multi-speaker synthesis.
            </p>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {([0, 1] as const).map((idx) => {
              const sp = speakers[idx];
              return (
                <div key={idx} className="py-4 first:pt-0 last:pb-0 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Speaker {idx + 1}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                        Name
                      </label>
                      <input
                        type="text"
                        value={sp.name}
                        onChange={(e) =>
                          updateSpeaker(idx, { name: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 text-sm text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-teal-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                        Voice
                      </label>
                      <select
                        value={sp.voiceName}
                        onChange={(e) =>
                          updateSpeaker(idx, {
                            voiceName: e.target.value as VoiceName,
                          })
                        }
                        className="w-full px-2.5 py-1.5 text-sm text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-teal-600"
                      >
                        {VOICE_OPTIONS.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                      Persona Style
                    </label>
                    <input
                      type="text"
                      value={sp.style}
                      onChange={(e) =>
                        updateSpeaker(idx, { style: e.target.value })
                      }
                      className="w-full px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-teal-600"
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleSynthesizeDialogue}
            disabled={isGenerating || cooldownRemainingSec > 0}
            className="w-full py-3 px-5 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 transition-colors cursor-pointer"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Synthesizing Dialogue…
              </>
            ) : cooldownRemainingSec > 0 ? (
              <>
                <Clock className="w-4 h-4" />
                <span className="font-mono-tabular">Cooldown · {cooldownLabel}</span>
              </>
            ) : (
              <>
                <Users className="w-4 h-4" />
                Generate Dual-Speaker Audio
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

      {error && (
        <div
          role="alert"
          className="flex items-start gap-3 p-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-sm text-red-800 dark:text-red-300"
        >
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!isGenerating && audioResult && (
        <WaveformPlayer
          audioBase64={audioResult.base64}
          mimeType={audioResult.mimeType}
          title={`${speakers[0].name} & ${speakers[1].name} — Sinhala Dialogue`}
          metaText={`${speakers[0].voiceName} & ${speakers[1].voiceName} · Multi-Speaker 24 kHz WAV`}
          downloadFilename="helavoice-sinhala-dialogue.wav"
        />
      )}
    </div>
  );
}
