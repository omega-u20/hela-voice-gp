export type VoiceName = 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';

export interface VoiceOption {
  id: VoiceName;
  label: string;
  timbre: string;
  bestFor: string;
}

export type WorkspaceTab = 'tts' | 'transcriber' | 'dialogue' | 'history' | 'support';

export type TtsEngine = 'lite' | 'pro';

export type RewriteTone =
  | 'formal_news'
  | 'conversational'
  | 'polite_ivr'
  | 'storytelling';

export type TranscriptionMode = 'sinhala' | 'code_switched' | 'verbatim';

export interface DialogueSpeaker {
  name: string;
  voiceName: VoiceName;
  style: string;
}

export interface DialogueTurn {
  id: string;
  speaker: string;
  text: string;
}

export interface TranscriptionResult {
  transcript: string;
  cleanedTranscript?: string;
  romanized?: string;
  englishTranslation?: string;
  detectedLanguage?: string;
  summary?: string;
}

export interface HistoryItem {
  id: string;
  type: 'tts' | 'dialogue' | 'transcription';
  createdAt: number;
  title: string;
  sinhalaText: string;
  secondaryText?: string;
  voiceLabel?: string;
  durationSec?: number;
  audioBase64?: string;
  audioMimeType?: string;
}
