# HelaVoice — Sinhala Text-to-Speech & Media Transcriber

**HelaVoice** is a full-stack web studio for **Sinhala (`සිංහල`) speech synthesis and audio/video transcription**. It converts Sinhala Unicode or Romanized Singlish into 24 kHz WAV speech across multiple studio voices, composes dual-speaker Sinhala dialogues, and transcribes live microphone recordings or uploaded audio/video files (up to 200 MB) into Sinhala Unicode, phonetic Singlish, and English translations.

---

## Key Features

- **Sinhala Text-to-Speech Studio**:
  - Synthesizes natural Sri Lankan Sinhala speech in 24 kHz mono WAV format across 5 studio voices (`Kore`, `Puck`, `Charon`, `Fenrir`, `Zephyr`).
  - Supports **Fast Standard** (`gemini-3.8-flash-lite-tts`) and **Expressive Voice** (`gemini-3.8-flash-tts`) engines with customizable delivery styles.
  - Built-in **Singlish → Sinhala Unicode** transliterator and **Tone/Register Rewriter** (Formal News, Conversational, Polite Customer Care, Storytelling).
- **Dual-Speaker Sinhala Dialogue**:
  - Multi-speaker conversation generator with turn-by-turn scripting, vocal cues (`<breath>`, `|ඔව්|`), and AI-assisted Sinhala script drafting.
- **Sinhala Audio & Video Transcriber**:
  - Live microphone recording with real-time frequency visualizer.
  - Supports **MP4, MOV, MKV, WebM, MP3, WAV, M4A, OGG, and FLAC** uploads up to **200 MB** using 4 MB chunked streaming uploads and asynchronous job polling.
  - Server-side `ffmpeg` audio-track extraction for video files, producing Sinhala Unicode transcripts, Singlish phonetic romanization, English translations, and summaries.
- **Interactive Waveform Player & History**:
  - Decoded amplitude waveform scrubbing, playback speed control (`0.75x`–`1.5x`), `.wav` / `.txt` export, and persistent browser history via IndexedDB.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript 7, Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`), Lucide React, Motion |
| **Backend** | Node.js 22, Express 4, `tsx`, Multer 2, `dotenv`, `ffmpeg` (video audio-track extraction) |
| **AI Models (`@google/genai` ^3.6.1)** | `gemini-3.8-flash-lite-tts`, `gemini-3.8-flash-tts`, `gemini-3.5-transcribe`, `gemini-4-hydrogen`, `gemini-3.1-flash-lite` |
| **Client Storage** | IndexedDB (`helavoice-studio-db`), Web Audio API (`AudioContext`, `MediaRecorder`) |

---

## Project Structure

```text
├── server.ts                     # Express server, chunked upload pipeline & Gemini API routes
├── index.html                    # HTML entry point & Google Fonts (Plus Jakarta Sans, Noto Sans Sinhala, JetBrains Mono)
├── package.json                  # Scripts & dependencies
├── .env.example                  # Environment variable template
└── src/
    ├── App.tsx                   # Top navigation shell, theme switcher & workspace tabs
    ├── index.css                 # Tailwind v4 setup & Sinhala typography utilities
    ├── types.ts                  # Shared TypeScript interfaces
    ├── lib/
    │   ├── audio.ts              # WAV/Blob encoding, waveform peak extraction & downloads
    │   ├── http.ts               # Safe JSON response parser
    │   ├── sinhalaPresets.ts     # Curated Sinhala sample texts, voice options & dialogue presets
    │   └── storage.ts            # IndexedDB persistence for clips & transcripts
    └── components/
        ├── SpeechStudio.tsx      # Single-speaker Sinhala TTS & Singlish tools
        ├── DialogueStudio.tsx    # Dual-speaker Sinhala dialogue studio
        ├── AudioTranscriber.tsx  # Live mic recorder, 200 MB chunked uploader & transcript viewer
        ├── WaveformPlayer.tsx    # Interactive audio waveform player
        └── HistoryPanel.tsx      # Saved audio & transcript history browser
```

---

## Local Development Setup

### Prerequisites

- **Node.js 22+** (supports native TypeScript execution for `npm start`) and **npm**
- **`ffmpeg`** installed and available on your system `PATH` (required for extracting audio from uploaded `.mp4` / `.mov` / `.mkv` / `.webm` video files)
- A **Gemini API key** (`GEMINI_API_KEY`)

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` and fill in your `GEMINI_API_KEY` (never commit `.env`):

```bash
cp .env.example .env
```

```env
GEMINI_API_KEY=your_gemini_api_key_here
PORT=3000
HOST=0.0.0.0
NODE_ENV=development
APP_URL=
```

### 3. Run in Development

```bash
npm run dev
```

The app and API server will listen on the configured `PORT` (default `3000` in `.env`).

### 4. Type-Check & Build

```bash
npm run lint
npm run build
```

---

## Deployment Tutorial

### Option A: Deploy to a Linux VM / VPS (Ubuntu / Debian)

1. **Install Node.js 22 and `ffmpeg`**:
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt-get update && sudo apt-get install -y nodejs ffmpeg
   ```

2. **Install dependencies and build the frontend**:
   ```bash
   npm install --legacy-peer-deps
   npm run build
   ```

3. **Start the production server**:
   ```bash
   export NODE_ENV=production
   export PORT=3000
   export GEMINI_API_KEY="your_gemini_api_key_here"
   npm start
   ```
   > **Tip**: Use a process manager such as `pm2` (`pm2 start "npx tsx server.ts" --name helavoice`) or `systemd` behind Nginx/Caddy with TLS for persistent uptime.

### Option B: Deploy with Docker & Google Cloud Run

Because the transcriber streams uploads in **4 MB chunks** and processes long audio/video files asynchronously via job polling, it avoids reverse-proxy payload limits (such as Cloud Run's 32 MB unary request cap) and HTTP idle timeouts.

1. **Create a `Dockerfile`** in the project root:
   ```dockerfile
   FROM node:22-slim

   RUN apt-get update && \
       apt-get install -y --no-install-recommends ffmpeg && \
       rm -rf /var/lib/apt/lists/*

   WORKDIR /app
   COPY package*.json ./
   RUN npm install --no-audit --no-fund --legacy-peer-deps

   COPY . .
   RUN npm run build

   ENV NODE_ENV=production
   ENV PORT=3000
   EXPOSE 3000

   CMD ["npx", "tsx", "server.ts"]
   ```

2. **Build and deploy to Cloud Run**:
   ```bash
   gcloud run deploy helavoice \
     --source . \
     --platform managed \
     --region asia-northeast1 \
     --allow-unauthenticated \
     --port 3000 \
     --memory 1Gi \
     --set-env-vars "NODE_ENV=production" \
     --set-secrets "GEMINI_API_KEY=GEMINI_API_KEY:latest"
   ```

---

## API Reference

| Method & Path | Description |
| --- | --- |
| `GET /api/health` | Health check (`{ "ok": true }`) |
| `POST /api/tts` | Single-speaker Sinhala TTS returning 24 kHz base64 WAV |
| `POST /api/tts/dialogue` | Dual-speaker Sinhala dialogue synthesis |
| `POST /api/transcribe` | Inline audio transcription (mic recordings & short clips) |
| `POST /api/transcribe/upload/init` | Initialize a chunked upload session (up to 200 MB) |
| `POST /api/transcribe/upload/chunk/:uploadId` | Append a 4 MB binary media chunk |
| `POST /api/transcribe/upload/complete` | Start background audio extraction & transcription job |
| `GET /api/transcribe/job/:jobId` | Poll transcription stage and final Sinhala/Singlish/English output |
| `POST /api/sinhala/transliterate` | Convert Romanized Singlish to Sinhala Unicode |
| `POST /api/sinhala/rewrite` | Adapt Sinhala text tone/register |
| `POST /api/sinhala/draft-dialogue` | Draft a multi-turn Sinhala dialogue on a topic |

---

## Support & Donations

If HelaVoice helps your Sinhala language research, accessibility tooling, education, or content creation, consider supporting ongoing maintenance:

<!-- **GitHub Sponsors**: `https://github.com/sponsors/<your-username>`-->
<!-- **Buy Me a Coffee**: `https://buymeacoffee.com/<your-handle>`-->
- **Tron TRC 20**: `TB4HbSTVFczj5pEBUYW9NfTvrk6zYYTAae`


---

## License

This project is distributed under the **Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International (CC BY-NC-SA 4.0)** license.

You are free to:
- **Share** — copy and redistribute the material in any medium or format.
- **Adapt** — remix, transform, and build upon the material.

Under the following terms:
- **Attribution** — You must give appropriate credit, provide a link to the license, and indicate if changes were made.
- **NonCommercial** — You may not use the material for commercial purposes.
- **ShareAlike** — If you remix, transform, or build upon the material, you must distribute your contributions under the same license as the original.

Full license text: [https://creativecommons.org/licenses/by-nc-sa/4.0/](https://creativecommons.org/licenses/by-nc-sa/4.0/)
