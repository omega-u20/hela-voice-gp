import React, { useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Copy,
  HeartHandshake,
  Scale,
  Server,
  Share2,
  Sparkles,
} from 'lucide-react';

const TRON_TRC20_ADDRESS = 'TB4HbSTVFczj5pEBUYW9NfTvrk6zYYTAae';
const LICENSE_URL = 'https://creativecommons.org/licenses/by-nc-sa/4.0/';
const ATTRIBUTION_TEXT =
  'HelaVoice — Sinhala Text-to-Speech & Media Transcriber, licensed under CC BY-NC-SA 4.0 (https://creativecommons.org/licenses/by-nc-sa/4.0/).';

interface SupportPageProps {
  onNavigateToStudio: () => void;
}

export function SupportPage({ onNavigateToStudio }: SupportPageProps) {
  const [copiedKey, setCopiedKey] = useState<'tron' | 'share' | 'attribution' | null>(null);

  const handleCopy = async (key: 'tron' | 'share' | 'attribution', value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 2000);
    } catch {
      // Clipboard write unavailable in restricted context
    }
  };

  const fundingAreas = [
    {
      title: 'Server & Video Processing',
      detail:
        'Covers Render container hosting, disk buffering, and ffmpeg audio extraction for 200 MB MP4 uploads.',
    },
    {
      title: 'Speech & Transcription API Quota',
      detail:
        'Funds free community access to Sinhala TTS synthesis, Singlish transliteration, and media transcription.',
    },
    {
      title: 'Sinhala Linguistic Refinement',
      detail:
        'Supports ongoing prompt tuning for regional Sri Lankan accents, code-switched speech, and pillam accuracy.',
    },
  ];

  const communityActions = [
    {
      number: '01.',
      title: 'Share HelaVoice with Educators & Creators',
      description:
        'Help Sri Lankan teachers, podcasters, researchers, and accessibility advocates discover browser-based Sinhala speech tools.',
    },
    {
      number: '02.',
      title: 'Test Regional Accents & Singlish Phrases',
      description:
        'Try formal news, conversational, and spoken Singlish inputs in Speech Studio to validate natural Sri Lankan cadence.',
    },
    {
      number: '03.',
      title: 'Self-Host & Contribute Improvements',
      description:
        'Deploy your own instance via Docker or Render and share improvements under the open CC BY-NC-SA 4.0 license.',
    },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Primary Column: Direct Support & Donation */}
      <section className="lg:col-span-7 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 sm:p-8 space-y-8">
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-medium text-teal-700 dark:text-teal-400">
            <HeartHandshake className="w-4 h-4 shrink-0" />
            <span>Open Community Project</span>
            <span aria-hidden="true">·</span>
            {/* <span className="font-sinhala">සිංහල භාෂා තාක්ෂණ සහාය</span> */}
          </div>

          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
            Help keep HelaVoice fast, open, and accessible for Sinhala speakers
          </h2>

          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            HelaVoice is built to make high-quality Sinhala Unicode text-to-speech, dual-speaker dialogues, and audio/video transcription accessible without paywalls. Every contribution helps cover cloud compute, media transcoding, and API usage.
          </p>
        </div>

        {/* Direct Crypto Donation Section */}
        <div className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Direct Donation — Tron (TRC-20)
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              USDT / TRX · TRON Network Only
            </span>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <code className="font-mono-tabular text-xs sm:text-sm text-slate-900 dark:text-slate-100 break-all select-all">
              {TRON_TRC20_ADDRESS}
            </code>
            <button
              type="button"
              onClick={() => handleCopy('tron', TRON_TRC20_ADDRESS)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedKey === 'tron' ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Copied Address
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy TRC-20 Address
                </>
              )}
            </button>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            Please double-check that your wallet is set to the <strong className="font-semibold text-slate-700 dark:text-slate-300">TRON (TRC-20)</strong> network before sending to avoid cross-chain transfer loss.
          </p>
        </div>

        {/* Where Contributions Go */}
        {/* <div className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <Server className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <span>Where Support Goes</span>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {fundingAreas.map((area) => (
              <div key={area.title} className="py-3.5 first:pt-0 last:pb-0 space-y-1">
                <h4 className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  {area.title}
                </h4>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {area.detail}
                </p>
              </div>
            ))}
          </div>
        </div> */}
      </section>

      {/* Secondary Column: Community & License */}
      <aside className="lg:col-span-5 space-y-6">
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Non-Financial Ways to Help
            </h3>
            <button
              type="button"
              onClick={() =>
                handleCopy(
                  'share',
                  typeof window !== 'undefined' ? window.location.origin : ''
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedKey === 'share' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                  Link Copied
                </>
              ) : (
                <>
                  <Share2 className="w-3.5 h-3.5" />
                  Share App
                </>
              )}
            </button>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {communityActions.map((item) => (
              <div key={item.number} className="py-4 first:pt-1 last:pb-1 space-y-1">
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  <span className="font-mono-tabular text-teal-700 dark:text-teal-400 mr-1.5">
                    {item.number}
                  </span>
                  {item.title}
                </div>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {item.description}
                </p>
              </div>
            ))}
          </div>

          <div className="pt-2">
            <button
              type="button"
              onClick={onNavigateToStudio}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-teal-800 dark:text-teal-300 bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/50 dark:hover:bg-teal-950 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Return to Speech Studio
            </button>
          </div>
        </div>

        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <Scale className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <span>Open License · CC BY-NC-SA 4.0</span>
          </div>

          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            HelaVoice is distributed under the Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International license. You may share and adapt the code for non-commercial work with proper attribution and the same license.
          </p>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => handleCopy('attribution', ATTRIBUTION_TEXT)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedKey === 'attribution' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                  Copied Credit
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy Attribution
                </>
              )}
            </button>

            <a
              href={LICENSE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap shrink-0"
            >
              Read License Terms
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </aside>
    </div>
  );
}
