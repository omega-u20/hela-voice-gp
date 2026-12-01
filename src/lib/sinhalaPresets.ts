import { DialogueSpeaker, DialogueTurn, VoiceOption } from '../types';

export const VOICE_OPTIONS: VoiceOption[] = [
  {
    id: 'Kore',
    label: 'Kore',
    timbre: 'Warm & Articulate',
    bestFor: 'News, articles, and natural narration',
  },
  {
    id: 'Puck',
    label: 'Puck',
    timbre: 'Bright & Energetic',
    bestFor: 'Conversational prompts and greetings',
  },
  {
    id: 'Charon',
    label: 'Charon',
    timbre: 'Deep & Steady',
    bestFor: 'Documentaries and formal announcements',
  },
  {
    id: 'Fenrir',
    label: 'Fenrir',
    timbre: 'Rich & Expressive',
    bestFor: 'Storytelling and dramatic reading',
  },
  {
    id: 'Zephyr',
    label: 'Zephyr',
    timbre: 'Calm & Balanced',
    bestFor: 'Customer service IVR and accessibility',
  },
];

export const STYLE_PRESETS = [
  {
    id: 'natural',
    label: 'Natural Speaker',
    prompt: 'Warm, clear everyday Sri Lankan Sinhala tone with natural phrasing.',
  },
  {
    id: 'news',
    label: 'News Anchor',
    prompt: 'Formal, authoritative broadcast news anchor pacing with crisp articulation.',
  },
  {
    id: 'calm',
    label: 'Calm Narrator',
    prompt: 'Gentle, unhurried, soothing audiobook narration style.',
  },
  {
    id: 'support',
    label: 'Customer Care',
    prompt: 'Polite, reassuring, helpful Sri Lankan customer service representative.',
  },
  {
    id: 'cheerful',
    label: 'Cheerful Host',
    prompt: 'Upbeat, smiling, enthusiastic radio or podcast presenter.',
  },
];

export interface SinhalaPreset {
  id: string;
  label: string;
  text: string;
  recommendedStyle: string;
}

export const SINHALA_PRESETS: SinhalaPreset[] = [
  {
    id: 'greeting',
    label: 'Morning Greeting',
    text: 'ආයුබෝවන්! සුභ උදෑසනක් වේවා. අද දවස ඔබට සතුටින් හා සාර්ථකත්වයෙන් පිරුණු දිනයක් වේවායි ප්‍රාර්ථනා කරමු.',
    recommendedStyle: 'cheerful',
  },
  {
    id: 'weather',
    label: 'Colombo Weather',
    text: 'අද දිනයේ කොළඹ සහ බස්නාහිර පළාතේ ප්‍රදේශ කිහිපයකට සවස් කාලයේදී වැසි ඇති විය හැකි බව කාලගුණ විද්‍යා දෙපාර්තමේන්තුව නිවේදනය කරයි.',
    recommendedStyle: 'news',
  },
  {
    id: 'ivr',
    label: 'Customer Support',
    text: 'ඔබ ඇමතූ පාරිභෝගික සේවා මධ්‍යස්ථානය වෙත සාදරයෙන් පිළිගනිමු. සිංහල භාෂාවෙන් තොරතුරු ලබා ගැනීමට කරුණාකර අංක එක ඔබන්න.',
    recommendedStyle: 'support',
  },
  {
    id: 'proverb',
    label: 'Literary Reflection',
    text: 'සන්සුන් සිතකින් ජීවිතය දෙස බලන විට, කුඩා මොහොතක පවා සැඟවුණු සුන්දරත්වය අපට පැහැදිලිව දැකගත හැකිය.',
    recommendedStyle: 'calm',
  },
  {
    id: 'singlish',
    label: 'Singlish Demo',
    text: 'Ayubowan! Mama ada udema Galle Face ekata giya. Muhudu sulanga harima sithalai.',
    recommendedStyle: 'natural',
  },
];

export const DEFAULT_DIALOGUE_SPEAKERS: [DialogueSpeaker, DialogueSpeaker] = [
  {
    name: 'Kavindi',
    voiceName: 'Kore',
    style: 'Friendly, bright podcast host speaking natural Colombo Sinhala',
  },
  {
    name: 'Kasun',
    voiceName: 'Puck',
    style: 'Thoughtful, warm co-host speaking conversational Sinhala',
  },
];

export const DEFAULT_DIALOGUE_TURNS: DialogueTurn[] = [
  {
    id: 'turn-1',
    speaker: 'Kavindi',
    text: 'ආයුබෝවන් කසුන්! අද අපේ වැඩසටහනෙන් අපි කතා කරන්නේ සිංහල භාෂාව සහ නවීන තාක්ෂණය ගැන.',
  },
  {
    id: 'turn-2',
    speaker: 'Kasun',
    text: '|ඔව්|, කවින්දි. දැන් සිංහල භාෂාවෙන් හඬ පට නිර්මාණය කරන්නත්, කතාබහ ලියවිල්ලට හරවන්නත් හරිම පහසුයි.',
  },
  {
    id: 'turn-3',
    speaker: 'Kavindi',
    text: 'ඇත්තටම ඒක ලොකු දියුණුවක්. විශේෂයෙන්ම අධ්‍යාපනික කටයුතුවලට මේක ගොඩක් ප්‍රයෝජනවත් වෙනවා.',
  },
];
