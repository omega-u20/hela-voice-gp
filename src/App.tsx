import React, { useEffect, useState } from 'react';
import { Mic, Moon, Sun } from 'lucide-react';
import { AudioTranscriber } from './components/AudioTranscriber';
import { DialogueStudio } from './components/DialogueStudio';
import { HistoryPanel } from './components/HistoryPanel';
import { SpeechStudio } from './components/SpeechStudio';
import { SupportPage } from './components/SupportPage';
import {
  clearAllHistory,
  deleteHistoryItem,
  loadHistory,
  saveHistoryItem,
} from './lib/storage';
import { HistoryItem, WorkspaceTab } from './types';

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('tts');
  const [darkMode, setDarkMode] = useState(false);
  const [history, setHistory] = useState<HistoryItem[]>([]);

  const [speechSeedText, setSpeechSeedText] = useState<string | undefined>(
    undefined
  );
  const [incomingAudio, setIncomingAudio] = useState<{
    base64: string;
    mimeType: string;
    nonce: number;
  } | null>(null);
  const [autoFocusMicNonce, setAutoFocusMicNonce] = useState(0);

  useEffect(() => {
    loadHistory().then(setHistory);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  const handleSaveHistory = async (item: HistoryItem) => {
    setHistory((prev) => [item, ...prev.filter((i) => i.id !== item.id)]);
    await saveHistoryItem(item);
  };

  const handleDeleteHistory = async (id: string) => {
    setHistory((prev) => prev.filter((i) => i.id !== id));
    await deleteHistoryItem(id);
  };

  const handleClearHistory = async () => {
    setHistory([]);
    await clearAllHistory();
  };

  const handleSendAudioToTranscriber = (
    base64: string,
    mimeType: string
  ) => {
    setIncomingAudio({ base64, mimeType, nonce: Date.now() });
    setActiveTab('transcriber');
  };

  const handleOpenInSpeechStudio = (sinhalaText: string) => {
    setSpeechSeedText(sinhalaText);
    setActiveTab('tts');
  };

  const navItems: { id: WorkspaceTab; label: string }[] = [
    { id: 'tts', label: 'Speech Studio' },
    { id: 'transcriber', label: 'Transcriber' },
    { id: 'dialogue', label: 'Dialogue' },
    { id: 'history', label: 'History' },
    { id: 'support', label: 'Support' },
  ];

  const tabMeta: Record<
    WorkspaceTab,
    { title: string; subtitle: string }
  > = {
    tts: {
      title: 'Sinhala Text-to-Speech Studio',
      subtitle:
        'Convert Sinhala Unicode or Romanized Singlish into expressive, broadcast-ready Sri Lankan speech.',
    },
    transcriber: {
      title: 'Sinhala Media Transcriber',
      subtitle:
        'Record live microphone speech or upload MP4, video, and audio files (up to 200 MB) to transcribe Sinhala Unicode, Singlish, and English.',
    },
    dialogue: {
      title: 'Dual-Speaker Sinhala Dialogue',
      subtitle:
        'Compose two-voice Sinhala conversations, podcasts, and customer service scripts.',
    },
    history: {
      title: 'Saved Clips & Transcripts',
      subtitle:
        'Replay, export, or reload your generated Sinhala audio and transcriptions.',
    },
    support: {
      title: 'Support Development',
      subtitle:
        'Support open Sinhala speech technology, media hosting, and ongoing linguistic development.',
    },
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      {/* Top Bar Contract: Zone 1 Wordmark — Zone 2 Single-line Nav — Zone 3 Primary Action */}
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand mark & wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('tts');
            }}
            className="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            <img
              src="/favicon.svg"
              alt=""
              width={28}
              height={28}
              referrerPolicy="no-referrer"
              className="w-7 h-7 rounded-lg shrink-0"
            />
            <span>HelaVoice</span>
          </a>

          {/* Zone 2: 4 single-line nav links */}
          <nav
            aria-label="Workspace sections"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                    active
                      ? 'text-teal-700 dark:text-teal-400 border-teal-700 dark:border-teal-400'
                      : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => {
                setActiveTab('transcriber');
                setAutoFocusMicNonce((n) => n + 1);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Mic className="w-3.5 h-3.5" />
              Record Sinhala
            </button>
          </div>
        </div>

        {/* Mobile navigation row */}
        <div className="md:hidden border-t border-slate-100 dark:border-slate-800 px-4 py-2 flex items-center gap-2 overflow-x-auto">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-8 space-y-6">
        {/* Workspace Title & Theme Toggle */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div className="max-w-2xl space-y-1">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
              {tabMeta[activeTab].title}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {tabMeta[activeTab].subtitle}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500 dark:text-slate-400 font-sinhala hidden sm:inline">
              සිංහල හඬ සහ ලියවිලි මැදිරිය
            </span>
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {darkMode ? (
                <>
                  <Sun className="w-3.5 h-3.5" />
                  Light Mode
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5" />
                  Dark Mode
                </>
              )}
            </button>
          </div>
        </div>

        {activeTab === 'tts' && (
          <SpeechStudio
            initialText={speechSeedText}
            onSaveHistory={handleSaveHistory}
            onSendAudioToTranscriber={handleSendAudioToTranscriber}
          />
        )}

        {activeTab === 'transcriber' && (
          <AudioTranscriber
            incomingAudio={incomingAudio}
            autoFocusMicNonce={autoFocusMicNonce}
            onSaveHistory={handleSaveHistory}
            onSendToSpeechStudio={handleOpenInSpeechStudio}
          />
        )}

        {activeTab === 'dialogue' && (
          <DialogueStudio onSaveHistory={handleSaveHistory} />
        )}

        {activeTab === 'history' && (
          <HistoryPanel
            items={history}
            onDelete={handleDeleteHistory}
            onClearAll={handleClearHistory}
            onOpenInSpeechStudio={handleOpenInSpeechStudio}
            onSwitchToSpeechStudio={() => setActiveTab('tts')}
          />
        )}

        {activeTab === 'support' && (
          <SupportPage onNavigateToStudio={() => setActiveTab('tts')} />
        )}
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-7xl mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <span>HelaVoice · Sinhala Speech &amp; Transcription Studio</span>
          <div className="flex items-center gap-4">
            <span>CC BY-NC-SA 4.0</span>
            <button
              type="button"
              onClick={() => setActiveTab('support')}
              className="text-teal-700 dark:text-teal-400 hover:underline font-medium whitespace-nowrap cursor-pointer"
            >
              Support Development
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
