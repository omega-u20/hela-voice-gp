import 'dotenv/config';
import { execFile } from 'child_process';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { promisify } from 'util';
import {
  createPartFromUri,
  GoogleGenAI,
  ThinkingLevel,
  Type,
} from '@google/genai';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function parsePositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function parseNonNegativeIntEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

const PORT = Number(process.env.PORT);
const HOST = process.env.HOST?.trim();
const TRUST_PROXY_HOPS = parseNonNegativeIntEnv('TRUST_PROXY_HOPS', 1);
const AI_RATE_LIMIT_PER_MIN = parsePositiveIntEnv('RATE_LIMIT_PER_MIN', 2);
const AI_RATE_LIMIT_PER_DAY = parsePositiveIntEnv('RATE_LIMIT_PER_DAY', 8);
const RATE_LIMIT_COOLDOWN_SEC = parseNonNegativeIntEnv('RATE_LIMIT_COOLDOWN_SEC', 300);
const ALLOWED_VOICES = new Set(['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr']);

const GEMINI_MIN_GAP_MS = 1500;
let geminiQueueChain: Promise<void> = Promise.resolve();
let lastGeminiCallAt = 0;

function enqueueGeminiCall<T>(fn: () => Promise<T>): Promise<T> {
  const run = async () => {
    const now = Date.now();
    const waitMs = Math.max(0, lastGeminiCallAt + GEMINI_MIN_GAP_MS - now);
    if (waitMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
    lastGeminiCallAt = Date.now();
    return fn();
  };

  const next = geminiQueueChain.then(run, run);
  geminiQueueChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function getAiClient(apiVersion?: string): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      'GEMINI_API_KEY is not configured. Set it in your .env file or host environment.'
    ) as Error & { status?: number };
    err.status = 500;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await enqueueGeminiCall(fn);
    } catch (error: unknown) {
      lastError = error;
      const errObj = error as { status?: number; message?: string };
      const status = errObj?.status;
      if (status === 429) {
        if (attempt >= 1) {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, 3000));
        continue;
      }
      if (status !== 503 || attempt === maxRetries) {
        throw error;
      }
      await new Promise((resolve) =>
        setTimeout(resolve, 800 * Math.pow(2, attempt))
      );
    }
  }
  throw lastError;
}

function extractErrorStatusAndMessage(error: unknown): {
  status: number;
  message: string;
} {
  if (error instanceof Error) {
    const errWithStatus = error as Error & { status?: number; code?: number };
    let status =
      typeof errWithStatus.status === 'number'
        ? errWithStatus.status
        : typeof errWithStatus.code === 'number'
          ? errWithStatus.code
          : 500;
    let message = error.message || 'An unexpected error occurred.';

    if (message.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(message);
        if (parsed?.error?.message) {
          message = parsed.error.message;
        }
        if (typeof parsed?.error?.code === 'number') {
          status = parsed.error.code;
        }
      } catch {
        // Keep raw message if JSON parsing fails
      }
    }

    const safeStatus = status >= 400 && status < 600 ? status : 500;
    if (safeStatus === 429) {
      message =
        'Shared free Gemini API quota is temporarily busy. Please wait 5 minutes before trying again.';
    }

    return {
      status: safeStatus,
      message,
    };
  }
  return { status: 500, message: 'An unexpected server error occurred.' };
}

function normalizeAudioMimeType(mimeType: string, originalName = ''): string {
  const base = (mimeType || '').split(';')[0].trim().toLowerCase();
  if (base === 'audio/x-wav' || base === 'audio/wave') return 'audio/wav';
  if (base === 'audio/x-m4a') return 'audio/mp4';
  if (base && base !== 'application/octet-stream') return base;

  const ext = path.extname(originalName).toLowerCase();
  const extMap: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.m4v': 'video/mp4',
    '.mov': 'video/quicktime',
    '.webm': 'video/webm',
    '.mkv': 'video/x-matroska',
    '.avi': 'video/x-msvideo',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
    '.ogg': 'audio/ogg',
    '.flac': 'audio/flac',
    '.aac': 'audio/aac',
  };
  return extMap[ext] || 'audio/webm';
}

function getTranscribePrompt(mode: string): string {
  if (mode === 'code_switched') {
    return 'The speaker in this media is speaking Sri Lankan Sinhala with occasional English words. Transcribe the spoken dialogue accurately. Write all Sinhala words in Sinhala Unicode script (සිංහල) and keep spoken English words in English script. Add natural punctuation. Output only the transcript text.';
  }
  if (mode === 'verbatim') {
    return 'The speaker in this media is speaking Sinhala (සිංහල, Sri Lanka). Transcribe the spoken Sinhala speech verbatim in Sinhala Unicode script (සිංහල අක්ෂර), preserving pauses and exact phrasing. Output only the transcript text.';
  }
  return 'The speaker in this media is speaking Sinhala (සිංහල, Sri Lanka). Transcribe every spoken word accurately in Sinhala Unicode script (සිංහල අක්ෂර) with proper Sinhala punctuation. Never output Korean, Hindi, or Latin script for Sinhala words. Output only the transcript text.';
}

async function enrichSinhalaTranscript(
  textAi: GoogleGenAI,
  rawTranscript: string
): Promise<Record<string, string>> {
  try {
    const enrichResponse = await withRetry(() =>
      textAi.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: `Analyze this Sinhala audio transcript and return structured linguistic metadata.\n\nTranscript:\n${rawTranscript}`,
        config: {
          systemInstruction:
            'You are an expert Sinhala linguist. Given a Sinhala transcript, provide: (1) cleanedTranscript with refined Sinhala Unicode punctuation and correcting any stray non-Sinhala glyphs into accurate Sinhala Unicode without altering spoken words, (2) accurate Singlish phonetic romanization, (3) natural English translation, (4) detectedLanguage label, and (5) a concise 1-sentence English summary if the transcript has more than 12 words (otherwise empty string).',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              cleanedTranscript: { type: Type.STRING },
              romanized: { type: Type.STRING },
              englishTranslation: { type: Type.STRING },
              detectedLanguage: { type: Type.STRING },
              summary: { type: Type.STRING },
            },
            required: [
              'cleanedTranscript',
              'romanized',
              'englishTranslation',
              'detectedLanguage',
              'summary',
            ],
          },
        },
      })
    );

    const parsed = JSON.parse((enrichResponse.text ?? '{}').trim());
    return {
      transcript: rawTranscript,
      cleanedTranscript: parsed.cleanedTranscript || rawTranscript,
      romanized: parsed.romanized || '',
      englishTranslation: parsed.englishTranslation || '',
      detectedLanguage: parsed.detectedLanguage || 'Sinhala',
      summary: parsed.summary || '',
    };
  } catch {
    return { transcript: rawTranscript };
  }
}

const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;
const mediaUpload = multer({
  dest: os.tmpdir(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
});

const ONE_MINUTE_MS = 60_000;
const TEN_MINUTES_MS = 10 * 60_000;
const ONE_DAY_MS = 24 * 60 * 60_000;
const MAX_TRACKED_IPS = 20_000;

function getClientIp(req: express.Request): string {
  const raw = req.ip || req.socket.remoteAddress || 'unknown';
  return raw.startsWith('::ffff:') ? raw.slice(7) : raw;
}

function formatWaitDuration(seconds: number): string {
  if (seconds < 60) {
    return `${seconds} second${seconds === 1 ? '' : 's'}`;
  }
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) {
    return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  }
  const hours = Math.ceil(minutes / 60);
  return `${hours} hour${hours === 1 ? '' : 's'}`;
}

function recordWindowHit(
  store: Map<string, number[]>,
  ip: string,
  windowMs: number,
  maxHits: number,
  now: number,
  consume: boolean
): { allowed: boolean; remaining: number; retryAfterSec: number; resetEpochSec: number } {
  const existing = store.get(ip) ?? [];
  const active = existing.filter((ts) => now - ts < windowMs);

  if (active.length >= maxHits) {
    store.set(ip, active);
    const oldest = active[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec,
      resetEpochSec: Math.ceil((oldest + windowMs) / 1000),
    };
  }

  if (consume) {
    if (!store.has(ip) && store.size >= MAX_TRACKED_IPS) {
      const oldestKey = store.keys().next().value;
      if (oldestKey !== undefined) {
        store.delete(oldestKey);
      }
    }
    active.push(now);
  }

  if (active.length > 0) {
    store.set(ip, active);
  } else {
    store.delete(ip);
  }

  const remaining = Math.max(0, maxHits - active.length);
  const resetBase = active.length > 0 ? active[0] + windowMs : now + windowMs;
  return {
    allowed: true,
    remaining,
    retryAfterSec: 0,
    resetEpochSec: Math.ceil(resetBase / 1000),
  };
}

async function startServer() {
  if (!Number.isInteger(PORT) || PORT <= 0 || PORT > 65535) {
    throw new Error(
      'Invalid or missing PORT environment variable. Set PORT in your .env file or host environment.'
    );
  }

  const app = express();
  app.set('trust proxy', TRUST_PROXY_HOPS);
  app.use(express.json({ limit: '40mb' }));

  const aiRateLimitStore = new Map<string, number[]>();
  const cooldownStore = new Map<string, number>();
  const uploadInitLimitStore = new Map<string, number[]>();
  const uploadChunkLimitStore = new Map<string, number[]>();
  const COOLDOWN_MS = RATE_LIMIT_COOLDOWN_SEC * 1000;

  function getRemainingCooldownMs(ip: string, now = Date.now()): number {
    if (COOLDOWN_MS <= 0) return 0;
    const until = cooldownStore.get(ip);
    if (!until) return 0;
    if (until <= now) {
      cooldownStore.delete(ip);
      return 0;
    }
    return until - now;
  }

  function setCooldownForIp(ip: string, now = Date.now()): number {
    if (COOLDOWN_MS <= 0) return 0;
    if (!cooldownStore.has(ip) && cooldownStore.size >= MAX_TRACKED_IPS) {
      const oldestKey = cooldownStore.keys().next().value;
      if (oldestKey !== undefined) {
        cooldownStore.delete(oldestKey);
      }
    }
    const until = now + COOLDOWN_MS;
    cooldownStore.set(ip, until);
    return until;
  }

  function enforceAiRateLimit(options: {
    consume: boolean;
    applyCooldown: boolean;
  }): express.RequestHandler {
    const { consume, applyCooldown } = options;
    return (req, res, next) => {
      const ip = getClientIp(req);
      const now = Date.now();

      if (applyCooldown && COOLDOWN_MS > 0) {
        const remCooldownMs = getRemainingCooldownMs(ip, now);
        if (remCooldownMs > 0) {
          const retryAfterSec = Math.max(1, Math.ceil(remCooldownMs / 1000));
          const cooldownUntil = now + remCooldownMs;
          res.setHeader('Retry-After', String(retryAfterSec));
          res.setHeader('X-Cooldown-Until', String(cooldownUntil));
          res.setHeader('X-RateLimit-Remaining', '0');
          res.status(429).json({
            error: `Cooldown active (${Math.round(RATE_LIMIT_COOLDOWN_SEC / 60)} min per request). Please wait ${formatWaitDuration(retryAfterSec)} before your next request so everyone can use the shared API without 429 errors.`,
            retryAfterSec,
            cooldownUntil,
          });
          return;
        }
      }

      const existing = aiRateLimitStore.get(ip) ?? [];
      const activeDay = existing.filter((ts) => now - ts < ONE_DAY_MS);
      const activeMin = activeDay.filter((ts) => now - ts < ONE_MINUTE_MS);

      if (activeMin.length >= AI_RATE_LIMIT_PER_MIN) {
        aiRateLimitStore.set(ip, activeDay);
        const oldestMin = activeMin[0];
        const retryAfterSec = Math.max(
          1,
          Math.ceil((oldestMin + ONE_MINUTE_MS - now) / 1000)
        );
        res.setHeader('Retry-After', String(retryAfterSec));
        res.setHeader('X-RateLimit-Limit', String(AI_RATE_LIMIT_PER_MIN));
        res.setHeader('X-RateLimit-Remaining', '0');
        res.setHeader(
          'X-RateLimit-Reset',
          String(Math.ceil((oldestMin + ONE_MINUTE_MS) / 1000))
        );
        res.status(429).json({
          error: `Per-minute limit reached (${AI_RATE_LIMIT_PER_MIN} requests/minute per IP). Please wait ${formatWaitDuration(retryAfterSec)} so everyone can share the free API quota.`,
          retryAfterSec,
        });
        return;
      }

      if (activeDay.length >= AI_RATE_LIMIT_PER_DAY) {
        aiRateLimitStore.set(ip, activeDay);
        const oldestDay = activeDay[0];
        const retryAfterSec = Math.max(
          1,
          Math.ceil((oldestDay + ONE_DAY_MS - now) / 1000)
        );
        res.setHeader('Retry-After', String(retryAfterSec));
        res.setHeader('X-RateLimit-Limit', String(AI_RATE_LIMIT_PER_DAY));
        res.setHeader('X-RateLimit-Remaining', '0');
        res.setHeader(
          'X-RateLimit-Reset',
          String(Math.ceil((oldestDay + ONE_DAY_MS) / 1000))
        );
        res.status(429).json({
          error: `Daily limit reached (${AI_RATE_LIMIT_PER_DAY} requests/24h per IP) to share the free API quota fairly. Please try again in ${formatWaitDuration(retryAfterSec)}.`,
          retryAfterSec,
        });
        return;
      }

      if (consume) {
        const previousCooldownUntil = cooldownStore.get(ip);

        if (!aiRateLimitStore.has(ip) && aiRateLimitStore.size >= MAX_TRACKED_IPS) {
          const oldestKey = aiRateLimitStore.keys().next().value;
          if (oldestKey !== undefined) {
            aiRateLimitStore.delete(oldestKey);
          }
        }
        activeDay.push(now);

        if (applyCooldown && COOLDOWN_MS > 0) {
          const nextAllowedAt = setCooldownForIp(ip, now);
          res.setHeader('X-Cooldown-Seconds', String(RATE_LIMIT_COOLDOWN_SEC));
          res.setHeader('X-Cooldown-Until', String(nextAllowedAt));
        }

        res.on('finish', () => {
          const shouldRefund =
            res.statusCode >= 400 &&
            res.statusCode < 500 &&
            res.statusCode !== 429;
          if (shouldRefund) {
            const currentHits = aiRateLimitStore.get(ip);
            if (currentHits) {
              const idx = currentHits.lastIndexOf(now);
              if (idx !== -1) currentHits.splice(idx, 1);
              if (currentHits.length === 0) aiRateLimitStore.delete(ip);
            }
            if (applyCooldown && COOLDOWN_MS > 0) {
              if (previousCooldownUntil && previousCooldownUntil > Date.now()) {
                cooldownStore.set(ip, previousCooldownUntil);
              } else {
                cooldownStore.delete(ip);
              }
            }
          } else if (res.statusCode === 429 && COOLDOWN_MS > 0) {
            setCooldownForIp(ip, Date.now());
          }
        });
      }

      if (activeDay.length > 0) {
        aiRateLimitStore.set(ip, activeDay);
      } else {
        aiRateLimitStore.delete(ip);
      }

      const dayRemaining = Math.max(0, AI_RATE_LIMIT_PER_DAY - activeDay.length);
      const minRemaining = Math.max(
        0,
        AI_RATE_LIMIT_PER_MIN - (activeMin.length + (consume ? 1 : 0))
      );
      res.setHeader('X-RateLimit-Limit', String(AI_RATE_LIMIT_PER_DAY));
      res.setHeader(
        'X-RateLimit-Remaining',
        String(Math.min(dayRemaining, minRemaining))
      );
      next();
    };
  }

  const aiCooldownLimiter = enforceAiRateLimit({ consume: true, applyCooldown: true });
  const aiHelperLimiter = enforceAiRateLimit({ consume: true, applyCooldown: false });
  const aiQuotaPrecheck = enforceAiRateLimit({ consume: false, applyCooldown: true });

  const uploadInitLimiter: express.RequestHandler = (req, res, next) => {
    const ip = getClientIp(req);
    const check = recordWindowHit(
      uploadInitLimitStore,
      ip,
      TEN_MINUTES_MS,
      8,
      Date.now(),
      true
    );
    if (!check.allowed) {
      res.setHeader('Retry-After', String(check.retryAfterSec));
      res.status(429).json({
        error: `Too many upload sessions started from your IP. Please wait ${formatWaitDuration(check.retryAfterSec)}.`,
        retryAfterSec: check.retryAfterSec,
      });
      return;
    }
    next();
  };

  const uploadChunkLimiter: express.RequestHandler = (req, res, next) => {
    const ip = getClientIp(req);
    const check = recordWindowHit(
      uploadChunkLimitStore,
      ip,
      ONE_MINUTE_MS,
      150,
      Date.now(),
      true
    );
    if (!check.allowed) {
      res.setHeader('Retry-After', String(check.retryAfterSec));
      res.status(429).json({
        error: `Upload chunk rate exceeded. Please wait ${formatWaitDuration(check.retryAfterSec)} and retry.`,
        retryAfterSec: check.retryAfterSec,
      });
      return;
    }
    next();
  };

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/cooldown', (req, res) => {
    const ip = getClientIp(req);
    const now = Date.now();
    const remainingMs = getRemainingCooldownMs(ip, now);
    const activeDay = (aiRateLimitStore.get(ip) ?? []).filter(
      (ts) => now - ts < ONE_DAY_MS
    );
    res.json({
      cooldownSec: RATE_LIMIT_COOLDOWN_SEC,
      remainingCooldownSec: Math.ceil(remainingMs / 1000),
      cooldownUntil: remainingMs > 0 ? now + remainingMs : 0,
      dailyLimit: AI_RATE_LIMIT_PER_DAY,
      dailyRemaining: Math.max(0, AI_RATE_LIMIT_PER_DAY - activeDay.length),
    });
  });

  // Single-speaker Sinhala Text-to-Speech
  app.post('/api/tts', aiCooldownLimiter, async (req, res) => {
    try {
      const { text, voiceName = 'Kore', style = '', engine = 'lite' } = req.body ?? {};
      if (typeof text !== 'string' || !text.trim()) {
        res.status(400).json({ error: 'Please provide Sinhala text to synthesize.' });
        return;
      }
      if (text.length > 4000) {
        res.status(400).json({ error: 'Text must be 4,000 characters or fewer.' });
        return;
      }
      const selectedVoice = ALLOWED_VOICES.has(voiceName) ? voiceName : 'Kore';
      const model =
        engine === 'pro' ? 'gemini-3.8-flash-tts' : 'gemini-3.8-flash-lite-tts';

      const styleInstruction = [
        'Speak in natural, clear Sinhala (Sri Lankan pronunciation and authentic cadence).',
        typeof style === 'string' && style.trim() ? style.trim() : '',
      ]
        .filter(Boolean)
        .join(' ');

      const ai = getAiClient('v1beta');
      const response = await withRetry(() =>
        ai.models.generateContent({
          model,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: text.trim(),
                  speechMetadata: {
                    style: styleInstruction,
                  },
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: selectedVoice },
              },
            },
          },
        })
      );

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      const audioPart = parts.find((p) => p.inlineData?.data);
      const audioBase64 = audioPart?.inlineData?.data;

      if (!audioBase64) {
        res.status(502).json({
          error: 'No audio data was returned by the speech model. Try simplifying the input text.',
        });
        return;
      }

      res.json({
        audioBase64,
        mimeType: audioPart?.inlineData?.mimeType || 'audio/wav',
        modelUsed: model,
        voiceUsed: selectedVoice,
      });
    } catch (error) {
      const { status, message } = extractErrorStatusAndMessage(error);
      res.status(status).json({ error: message });
    }
  });

  // Dual-speaker Sinhala Dialogue TTS
  app.post('/api/tts/dialogue', aiCooldownLimiter, async (req, res) => {
    try {
      const { speakers, turns } = req.body ?? {};
      if (!Array.isArray(speakers) || speakers.length !== 2) {
        res.status(400).json({ error: 'Dialogue mode requires exactly 2 speakers.' });
        return;
      }
      if (!Array.isArray(turns) || turns.length === 0) {
        res.status(400).json({ error: 'Add at least one dialogue turn.' });
        return;
      }

      const cleanSpeakers = speakers.map((s: { name?: string; voiceName?: string; style?: string }, idx: number) => ({
        name: (s?.name || `Speaker ${idx + 1}`).trim(),
        voiceName: ALLOWED_VOICES.has(s?.voiceName || '') ? String(s.voiceName) : idx === 0 ? 'Kore' : 'Puck',
        style: (s?.style || 'Natural Sri Lankan Sinhala speaker').trim(),
      }));

      const speakerStyleMap = new Map(
        cleanSpeakers.map((s) => [s.name, s.style])
      );

      const dialogueParts = turns
        .filter((t: { speaker?: string; text?: string }) => typeof t?.text === 'string' && t.text.trim())
        .map((t: { speaker?: string; text: string }) => {
          const speakerName = (t.speaker || cleanSpeakers[0].name).trim();
          const style = speakerStyleMap.get(speakerName) || 'Natural Sinhala speaker';
          return {
            text: `${speakerName}: ${t.text.trim()}`,
            speechMetadata: {
              speaker: speakerName,
              style: `Speak naturally in clear Sri Lankan Sinhala. ${style}`,
            },
          };
        });

      if (dialogueParts.length === 0) {
        res.status(400).json({ error: 'Dialogue turns cannot all be empty.' });
        return;
      }

      const ai = getAiClient('v1beta');
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.8-flash-tts',
          contents: [
            {
              role: 'user',
              parts: dialogueParts,
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              multiSpeakerVoiceConfig: {
                speakerVoiceConfigs: cleanSpeakers.map((s) => ({
                  speaker: s.name,
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: s.voiceName },
                  },
                })),
              },
            },
          },
        })
      );

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      const audioPart = parts.find((p) => p.inlineData?.data);
      const audioBase64 = audioPart?.inlineData?.data;

      if (!audioBase64) {
        res.status(502).json({
          error: 'No audio data was returned for this dialogue.',
        });
        return;
      }

      res.json({
        audioBase64,
        mimeType: audioPart?.inlineData?.mimeType || 'audio/wav',
        modelUsed: 'gemini-3.8-flash-tts',
      });
    } catch (error) {
      const { status, message } = extractErrorStatusAndMessage(error);
      res.status(status).json({ error: message });
    }
  });

  // Sinhala Audio Transcriber (+ optional Romanization & Translation)
  app.post('/api/transcribe', aiCooldownLimiter, async (req, res) => {
    try {
      const {
        audioBase64,
        mimeType = 'audio/webm',
        mode = 'sinhala',
        enrich = true,
      } = req.body ?? {};

      if (typeof audioBase64 !== 'string' || !audioBase64.trim()) {
        res.status(400).json({ error: 'Audio data is required for transcription.' });
        return;
      }

      const cleanMime = normalizeAudioMimeType(mimeType);
      const transcribePrompt = getTranscribePrompt(mode);

      const ai = getAiClient('v1beta');
      const textAi = getAiClient();
      const transcribeResponse = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: cleanMime,
                  data: audioBase64,
                },
              },
              { text: transcribePrompt },
            ],
          },
        })
      );

      const rawTranscript = (transcribeResponse.text ?? '').trim();
      if (!rawTranscript) {
        res.status(422).json({
          error: 'No speech was detected in the audio. Ensure the recording is clear and audible.',
        });
        return;
      }

      if (!enrich) {
        res.json({ transcript: rawTranscript });
        return;
      }

      const payload = await enrichSinhalaTranscript(textAi, rawTranscript);
      res.json(payload);
    } catch (error) {
      const { status, message } = extractErrorStatusAndMessage(error);
      res.status(status).json({ error: message });
    }
  });

  // Shared processor for uploaded local audio/video files (up to 200 MB)
  async function processMediaFileForTranscription(opts: {
    localPath: string;
    originalName: string;
    mimeType: string;
    mode: string;
    enrich: boolean;
    onStage?: (stage: string) => void;
  }): Promise<Record<string, string>> {
    const { localPath, originalName, mimeType, mode, enrich, onStage } = opts;
    const ai = getAiClient('v1beta');
    const textAi = getAiClient();
    let remoteFileName: string | undefined;
    let extractedAudioPath: string | undefined;

    try {
      let uploadFilePath = localPath;
      let uploadMimeType = mimeType;

      if (mimeType.startsWith('video/')) {
        onStage?.('Extracting audio track from video…');
        const candidateAudioPath = `${localPath}-audio.mp3`;
        try {
          await execFileAsync(
            'ffmpeg',
            [
              '-y',
              '-i',
              localPath,
              '-vn',
              '-ac',
              '1',
              '-ar',
              '16000',
              '-b:a',
              '64k',
              candidateAudioPath,
            ],
            { timeout: 120_000 }
          );
          const stat = await fs.promises.stat(candidateAudioPath);
          if (stat.size > 0) {
            extractedAudioPath = candidateAudioPath;
            uploadFilePath = candidateAudioPath;
            uploadMimeType = 'audio/mpeg';
          }
        } catch {
          fs.promises.unlink(candidateAudioPath).catch(() => {});
        }
      }

      onStage?.('Uploading audio to transcription engine…');
      const uploadedRemote = await ai.files.upload({
        file: uploadFilePath,
        config: {
          mimeType: uploadMimeType,
          displayName: originalName || 'uploaded-media',
        },
      });

      remoteFileName = uploadedRemote.name;
      if (!remoteFileName) {
        throw new Error('Failed to register uploaded media file.');
      }

      let activeFile = uploadedRemote;
      const deadline = Date.now() + 180_000;
      while (activeFile.state === 'PROCESSING') {
        onStage?.('Processing media stream…');
        if (Date.now() > deadline) {
          throw new Error(
            'Media file processing timed out. Try a shorter or smaller file.'
          );
        }
        await new Promise((r) => setTimeout(r, 1500));
        activeFile = await ai.files.get({ name: remoteFileName });
      }

      if (activeFile.state === 'FAILED') {
        throw new Error(
          activeFile.error?.message ||
            'Media processing failed. Ensure the MP4/video contains a valid audio track.'
        );
      }

      if (!activeFile.uri) {
        throw new Error('Uploaded media URI is unavailable.');
      }

      const filePart = createPartFromUri(
        activeFile.uri,
        activeFile.mimeType || uploadMimeType
      );
      const transcribePrompt = getTranscribePrompt(mode);

      onStage?.('Transcribing Sinhala speech…');
      let rawTranscript = '';
      try {
        const transcribeResponse = await withRetry(() =>
          ai.models.generateContent({
            model: 'gemini-3.5-transcribe',
            contents: [filePart, transcribePrompt],
          })
        );
        rawTranscript = (transcribeResponse.text ?? '').trim();
      } catch (primaryErr) {
        if (!uploadMimeType.startsWith('video/')) {
          throw primaryErr;
        }
      }

      if (!rawTranscript && uploadMimeType.startsWith('video/')) {
        const fallbackResponse = await withRetry(() =>
          textAi.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: [filePart, transcribePrompt],
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          })
        );
        rawTranscript = (fallbackResponse.text ?? '').trim();
      }

      if (!rawTranscript) {
        const err = new Error(
          'No spoken Sinhala speech was detected in this media file.'
        ) as Error & { status?: number };
        err.status = 422;
        throw err;
      }

      if (!enrich) {
        return { transcript: rawTranscript };
      }

      onStage?.('Generating Singlish & English translation…');
      return await enrichSinhalaTranscript(textAi, rawTranscript);
    } finally {
      fs.promises.unlink(localPath).catch(() => {});
      if (extractedAudioPath) {
        fs.promises.unlink(extractedAudioPath).catch(() => {});
      }
      if (remoteFileName) {
        ai.files.delete({ name: remoteFileName }).catch(() => {});
      }
    }
  }

  // Chunked upload sessions & async transcription jobs (bypasses proxy 32MB & timeout limits)
  const uploadSessions = new Map<
    string,
    {
      filePath: string;
      originalName: string;
      mimeType: string;
      bytesReceived: number;
      createdAt: number;
    }
  >();

  const transcribeJobs = new Map<
    string,
    {
      status: 'processing' | 'done' | 'error';
      stage: string;
      result?: Record<string, string>;
      error?: string;
      statusCode?: number;
      createdAt: number;
    }
  >();

  // Periodic cleanup for stale upload sessions, finished jobs, and expired IP rate-limit buckets
  setInterval(() => {
    const now = Date.now();
    for (const [id, s] of uploadSessions.entries()) {
      if (now - s.createdAt > 30 * 60_000) {
        uploadSessions.delete(id);
        fs.promises.unlink(s.filePath).catch(() => {});
      }
    }
    for (const [id, j] of transcribeJobs.entries()) {
      if (now - j.createdAt > 30 * 60_000) {
        transcribeJobs.delete(id);
      }
    }
    for (const [ip, hits] of aiRateLimitStore.entries()) {
      const active = hits.filter((ts) => now - ts < ONE_DAY_MS);
      if (active.length === 0) aiRateLimitStore.delete(ip);
      else if (active.length !== hits.length) aiRateLimitStore.set(ip, active);
    }
    for (const [ip, hits] of uploadInitLimitStore.entries()) {
      const active = hits.filter((ts) => now - ts < TEN_MINUTES_MS);
      if (active.length === 0) uploadInitLimitStore.delete(ip);
      else if (active.length !== hits.length) uploadInitLimitStore.set(ip, active);
    }
    for (const [ip, hits] of uploadChunkLimitStore.entries()) {
      const active = hits.filter((ts) => now - ts < ONE_MINUTE_MS);
      if (active.length === 0) uploadChunkLimitStore.delete(ip);
      else if (active.length !== hits.length) uploadChunkLimitStore.set(ip, active);
    }
    for (const [ip, until] of cooldownStore.entries()) {
      if (until <= now) cooldownStore.delete(ip);
    }
  }, 5 * 60_000).unref();

  app.post(
    '/api/transcribe/upload/init',
    uploadInitLimiter,
    aiQuotaPrecheck,
    async (req, res) => {
    try {
      const { originalName = 'media.mp4', mimeType = '', totalSize = 0 } =
        req.body ?? {};
      if (Number(totalSize) > MAX_UPLOAD_BYTES) {
        res.status(413).json({
          error: 'File exceeds the 200 MB maximum upload size.',
        });
        return;
      }
      const uploadId = crypto.randomUUID();
      const filePath = path.join(os.tmpdir(), `helavoice-${uploadId}`);
      await fs.promises.writeFile(filePath, Buffer.alloc(0));

      uploadSessions.set(uploadId, {
        filePath,
        originalName: String(originalName),
        mimeType: normalizeAudioMimeType(String(mimeType), String(originalName)),
        bytesReceived: 0,
        createdAt: Date.now(),
      });

      res.json({ uploadId });
    } catch (error) {
      const { status, message } = extractErrorStatusAndMessage(error);
      res.status(status).json({ error: message });
    }
  }
  );

  app.post(
    '/api/transcribe/upload/chunk/:uploadId',
    uploadChunkLimiter,
    express.raw({ type: 'application/octet-stream', limit: '8mb' }),
    async (req, res) => {
      try {
        const { uploadId } = req.params;
        const session = uploadSessions.get(uploadId);
        if (!session) {
          res.status(404).json({ error: 'Upload session not found or expired.' });
          return;
        }

        const chunk = req.body as Buffer;
        if (!Buffer.isBuffer(chunk) || chunk.length === 0) {
          res.status(400).json({ error: 'Empty upload chunk received.' });
          return;
        }

        if (session.bytesReceived + chunk.length > MAX_UPLOAD_BYTES) {
          uploadSessions.delete(uploadId);
          fs.promises.unlink(session.filePath).catch(() => {});
          res.status(413).json({
            error: 'File exceeds the 200 MB maximum upload size.',
          });
          return;
        }

        await fs.promises.appendFile(session.filePath, chunk);
        session.bytesReceived += chunk.length;
        res.json({ ok: true, bytesReceived: session.bytesReceived });
      } catch (error) {
        const { status, message } = extractErrorStatusAndMessage(error);
        res.status(status).json({ error: message });
      }
    }
  );

  app.post('/api/transcribe/upload/complete', aiCooldownLimiter, (req, res) => {
    const {
      uploadId,
      mode = 'sinhala',
      enrich = true,
    } = req.body ?? {};
    const session = uploadSessions.get(String(uploadId));
    if (!session) {
      res.status(404).json({ error: 'Upload session not found or expired.' });
      return;
    }

    uploadSessions.delete(String(uploadId));
    const jobId = crypto.randomUUID();
    transcribeJobs.set(jobId, {
      status: 'processing',
      stage: 'Preparing media…',
      createdAt: Date.now(),
    });

    processMediaFileForTranscription({
      localPath: session.filePath,
      originalName: session.originalName,
      mimeType: session.mimeType,
      mode: String(mode),
      enrich: Boolean(enrich),
      onStage: (stage) => {
        const job = transcribeJobs.get(jobId);
        if (job) job.stage = stage;
      },
    })
      .then((result) => {
        const job = transcribeJobs.get(jobId);
        if (job) {
          job.status = 'done';
          job.stage = 'Complete';
          job.result = result;
        }
      })
      .catch((error) => {
        const { status, message } = extractErrorStatusAndMessage(error);
        const job = transcribeJobs.get(jobId);
        if (job) {
          job.status = 'error';
          job.statusCode = status;
          job.error = message;
        }
      });

    res.status(202).json({ jobId });
  });

  app.get('/api/transcribe/job/:jobId', (req, res) => {
    const job = transcribeJobs.get(req.params.jobId);
    if (!job) {
      res.status(404).json({ error: 'Transcription job not found.' });
      return;
    }
    res.json({
      status: job.status,
      stage: job.stage,
      result: job.result,
      error: job.error,
    });
  });

  // Direct Multipart Upload Transcriber (for smaller single-request uploads)
  app.post('/api/transcribe/upload', aiCooldownLimiter, (req, res) => {
    mediaUpload.single('file')(req, res, async (uploadErr) => {
      if (uploadErr) {
        if (
          uploadErr instanceof multer.MulterError &&
          uploadErr.code === 'LIMIT_FILE_SIZE'
        ) {
          res.status(413).json({
            error: 'File exceeds the 200 MB maximum upload size.',
          });
          return;
        }
        res.status(400).json({
          error: uploadErr.message || 'Failed to receive uploaded media file.',
        });
        return;
      }

      const uploadedLocalFile = req.file;
      if (!uploadedLocalFile) {
        res.status(400).json({ error: 'No media file was uploaded.' });
        return;
      }

      try {
        const payload = await processMediaFileForTranscription({
          localPath: uploadedLocalFile.path,
          originalName: uploadedLocalFile.originalname,
          mimeType: normalizeAudioMimeType(
            uploadedLocalFile.mimetype,
            uploadedLocalFile.originalname
          ),
          mode: String(req.body?.mode || 'sinhala'),
          enrich: req.body?.enrich !== 'false',
        });
        res.json(payload);
      } catch (error) {
        const { status, message } = extractErrorStatusAndMessage(error);
        res.status(status).json({ error: message });
      }
    });
  });

  // Singlish -> Sinhala Unicode Transliteration
  app.post('/api/sinhala/transliterate', aiHelperLimiter, async (req, res) => {
    try {
      const { text } = req.body ?? {};
      if (typeof text !== 'string' || !text.trim()) {
        res.status(400).json({ error: 'Enter Singlish text to convert.' });
        return;
      }
      const ai = getAiClient();
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: text.trim(),
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            systemInstruction:
              'Convert Romanized Sinhala (Singlish) input into accurate, natural Sinhala Unicode script (සිංහල) with correct pillam (vowel modifiers) and punctuation. If parts are already in Sinhala script, preserve them. Output ONLY the converted Sinhala text with no explanations.',
          },
        })
      );

      res.json({ sinhalaText: (response.text ?? '').trim() });
    } catch (error) {
      const { status, message } = extractErrorStatusAndMessage(error);
      res.status(status).json({ error: message });
    }
  });

  // Sinhala Tone / Register Rewriter
  app.post('/api/sinhala/rewrite', aiHelperLimiter, async (req, res) => {
    try {
      const { text, tone = 'conversational' } = req.body ?? {};
      if (typeof text !== 'string' || !text.trim()) {
        res.status(400).json({ error: 'Enter Sinhala text to adapt.' });
        return;
      }

      const toneGuides: Record<string, string> = {
        formal_news:
          'Formal Sri Lankan broadcast news anchor Sinhala (ලිඛිත / ප්‍රවෘත්ති භාෂාව). Clear, authoritative, grammatically precise.',
        conversational:
          'Natural everyday spoken Sinhala (කථන භාෂාව). Warm, idiomatic, easy to speak aloud.',
        polite_ivr:
          'Polite, courteous Sri Lankan customer-service Sinhala (ආචාරශීලී පාරිභෝගික සේවා භාෂාව). Respectful and clear.',
        storytelling:
          'Expressive literary & narrative Sinhala suitable for audiobook or storytelling narration.',
      };

      const guide = toneGuides[tone] || toneGuides.conversational;
      const ai = getAiClient();
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: text.trim(),
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            systemInstruction: `Rewrite the provided Sinhala (or Singlish) text into natural Sinhala Unicode script matching this style: ${guide}. Preserve the core meaning. Output ONLY the rewritten Sinhala Unicode text.`,
          },
        })
      );

      res.json({ sinhalaText: (response.text ?? '').trim() });
    } catch (error) {
      const { status, message } = extractErrorStatusAndMessage(error);
      res.status(status).json({ error: message });
    }
  });

  // Draft Sinhala Dual-Speaker Dialogue
  app.post('/api/sinhala/draft-dialogue', aiHelperLimiter, async (req, res) => {
    try {
      const {
        topic = 'Morning coffee and daily plans in Colombo',
        speakerA = 'Kavindi',
        speakerB = 'Kasun',
      } = req.body ?? {};

      const ai = getAiClient();
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Write a natural 4-turn spoken Sinhala conversation between ${speakerA} and ${speakerB} about: ${topic}`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            systemInstruction:
              'Write natural spoken Sri Lankan Sinhala dialogue in Sinhala Unicode script (කථන සිංහල). Keep each turn 1–2 natural sentences suitable for voice synthesis. Return JSON array of turns.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  speaker: { type: Type.STRING },
                  text: { type: Type.STRING },
                },
                required: ['speaker', 'text'],
              },
            },
          },
        })
      );

      const turns = JSON.parse((response.text ?? '[]').trim());
      res.json({ turns });
    } catch (error) {
      const { status, message } = extractErrorStatusAndMessage(error);
      res.status(status).json({ error: message });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use(
    (
      err: Error & { status?: number; type?: string },
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (req.path.startsWith('/api')) {
        const status =
          err.type === 'entity.too.large'
            ? 413
            : typeof err.status === 'number'
              ? err.status
              : 500;
        res.status(status).json({
          error:
            err.type === 'entity.too.large'
              ? 'Request payload exceeds server limit.'
              : err.message || 'Server error.',
        });
        return;
      }
      next(err);
    }
  );

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const onListening = () => {
    console.log(`HelaVoice server listening on port ${PORT}`);
  };

  const server = HOST
    ? app.listen(PORT, HOST, onListening)
    : app.listen(PORT, onListening);

  // Allow up to 5 minutes for queued or large media processing requests
  server.requestTimeout = 300_000;
  server.headersTimeout = 305_000;
}

startServer();
