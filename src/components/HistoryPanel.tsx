import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Download,
  Play,
  Search,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  downloadBase64Audio,
  downloadTextFile,
  formatDuration,
} from '../lib/audio';
import { HistoryItem } from '../types';
import { WaveformPlayer } from './WaveformPlayer';

interface HistoryPanelProps {
  items: HistoryItem[];
  onDelete: (id: string) => void;
  onClearAll: () => void;
  onOpenInSpeechStudio: (text: string) => void;
  onSwitchToSpeechStudio: () => void;
}

export function HistoryPanel({
  items,
  onDelete,
  onClearAll,
  onOpenInSpeechStudio,
  onSwitchToSpeechStudio,
}: HistoryPanelProps) {
  const [filter, setFilter] = useState<'all' | 'tts' | 'dialogue' | 'transcription'>('all');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (filter !== 'all' && item.type !== filter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.sinhalaText.toLowerCase().includes(q) ||
        (item.secondaryText || '').toLowerCase().includes(q)
      );
    });
  }, [items, filter, search]);

  const typeLabel = (t: HistoryItem['type']) => {
    if (t === 'tts') return 'Speech';
    if (t === 'dialogue') return 'Dialogue';
    return 'Transcript';
  };

  if (items.length === 0) {
    return (
      <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-12 text-center space-y-4">
        <div className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
          <Volume2 className="w-5 h-5" />
        </div>
        <div className="max-w-md mx-auto space-y-1.5">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            No saved Sinhala clips yet
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Synthesized Sinhala speech, multi-speaker dialogues, and audio transcriptions are saved automatically in your browser.
          </p>
        </div>
        <button
          type="button"
          onClick={onSwitchToSpeechStudio}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-sm font-medium transition-colors cursor-pointer"
        >
          Open Speech Studio
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Filter & Search Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          {[
            { id: 'all' as const, label: 'All' },
            { id: 'tts' as const, label: 'Speech' },
            { id: 'dialogue' as const, label: 'Dialogue' },
            { id: 'transcription' as const, label: 'Transcripts' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Sinhala text or title…"
              className="w-full pl-8 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>

          <button
            type="button"
            onClick={onClearAll}
            className="px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer whitespace-nowrap"
          >
            Clear All
          </button>
        </div>
      </div>

      {/* History List */}
      <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No matching items found.
          </div>
        ) : (
          filtered.map((item) => {
            const isExpanded = expandedId === item.id;
            const dateStr = new Date(item.createdAt).toLocaleString(undefined, {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            });

            return (
              <div key={item.id} className="p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      <span className="font-semibold text-teal-700 dark:text-teal-400">
                        {typeLabel(item.type)}
                      </span>
                      {item.voiceLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{item.voiceLabel}</span>
                        </>
                      )}
                      {typeof item.durationSec === 'number' &&
                        item.durationSec > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular">
                              {formatDuration(item.durationSec)}
                            </span>
                          </>
                        )}
                      <span aria-hidden="true">·</span>
                      <span>{dateStr}</span>
                    </div>

                    <p className="font-sinhala text-base text-slate-900 dark:text-slate-100 whitespace-pre-wrap line-clamp-3">
                      {item.sinhalaText}
                    </p>

                    {item.secondaryText && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                        {item.secondaryText}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.audioBase64 && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedId(isExpanded ? null : item.id)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {isExpanded ? 'Hide Player' : 'Play'}
                      </button>
                    )}

                    {item.audioBase64 && (
                      <button
                        type="button"
                        onClick={() =>
                          downloadBase64Audio(
                            item.audioBase64!,
                            item.audioMimeType || 'audio/wav',
                            `helavoice-${item.id}.wav`
                          )
                        }
                        title="Download Audio"
                        className="p-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          item.sinhalaText,
                          `helavoice-${item.id}.txt`
                        )
                      }
                      title="Download Sinhala Text"
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      TXT
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenInSpeechStudio(item.sinhalaText)}
                      className="px-2.5 py-1.5 text-xs font-medium text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/50 hover:bg-teal-100 dark:hover:bg-teal-900/60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Load in Studio
                    </button>

                    <button
                      type="button"
                      onClick={() => onDelete(item.id)}
                      aria-label="Delete item"
                      className="p-2 text-slate-400 hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {isExpanded && item.audioBase64 && (
                  <WaveformPlayer
                    audioBase64={item.audioBase64}
                    mimeType={item.audioMimeType || 'audio/wav'}
                    downloadFilename={`helavoice-${item.id}.wav`}
                  />
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
