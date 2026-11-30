# KsheerVani

Hands-free voice milk collection ledger for small rural dairy collectors in India.

- Live demo: [https://ksheervani.onrender.com](https://ksheervani.onrender.com)
- YouTube demo: TODO: confirm (unlisted/public link, max 3 minutes)
- Pitch deck: [docs/KsheerVani_Pitch_Deck.pdf](docs/KsheerVani_Pitch_Deck.pdf)

## Problem and user

Small and informal village milk collectors handle 50 to 100 farmers in a two-hour morning and evening rush using manual lactometers or standalone fat meters and paper registers. Their hands are wet with milk and busy lifting steel cans, so unlocking a phone and typing numbers for every pour slows down the queue and causes calculation disputes. This tool is built specifically for those informal collectors and not for larger cooperative dairies that already run automated AMCU or Milkoscan terminals connected to a PC. Speaking takes two seconds and lets the collector hear the calculated rupee payout through an earpiece or speaker without touching the screen.

## Run it

```bash
docker compose up --build
```

Open `http://localhost:3000` in Chrome or Edge. No `.env` file or API keys are needed; the container starts on port 3000 with empty/unset cloud keys. On the first screen you should see the `KsheerVani` header, the Shift Recognition Language dropdown (default `Telugu (te-IN)`), the ASR Engine selector, the `Start Shift` button, the Utterance Simulator, and the empty Shift Collection Ledger.

Reviewer note: If you open the live Render link (`https://ksheervani.onrender.com`), Render's free tier may take 30–50 seconds to wake up on the first request. If you are reviewing without a microphone, click `Start Shift` and use the Utterance Simulator preset buttons (`1`–`8`) or text box to test every flow directly.

## 60-second walkthrough

Switch Shift Recognition Language to `English India (en-IN)` and click `Start Shift` (or use the Utterance Simulator input if you do not have a mic attached).

1. Say: `"Subba Rao, 14 liters, 6.2 fat"`
   Shows a green card (`Subba Rao — 14 L @ 6.2% fat`, payout `₹644`) and speaks `"Subba Rao, 14 liters, 644 rupees"`.
2. Say: `"wrong entry, make it 12 liters"`
   Plays a single chime, shows a blue card (`Updated Subba Rao — 12 L @ 6.2% fat`, payout `₹552`), and speaks `"Updated to 12 liters, 552 rupees"`.
3. Say: `"Lakshmi Devi, 8.5 liters, 62 fat"`
   Plays a double beep, holds the entry on an amber card (`Fat 62% out of range (2.5–11.0). Did you mean 6.2%?`), and asks `"Say fat again for Lakshmi Devi"`.
4. Say: `"5.4"`
   Completes the held entry (`Lakshmi Devi — 8.5 L @ 5.4% fat`, payout `₹357`) and speaks `"Lakshmi Devi, 8.5 liters, 357 rupees"`.
5. Say: `"Venkatesh 15 liters and Suresh 200 balance"`
   Splits on `and`, logs `Venkatesh` as `15 L (Fat Pending)` and auto-adds `Suresh` with a `₹200` balance note. Later saying `"Venkatesh 6.0 fat"` prices his pending pour (`₹675`).
6. Say: `"total for Subba Rao"`
   Speaks `"Subba Rao: 12 liters, 552 rupees"` and opens a Farmer Payout Slip card with 1-tap Copy Slip and WhatsApp share (`wa.me`).
7. Say: `"close shift"`
   Locks and archives the ledger, speaks `"Shift closed. 4 entries, 35.5 liters, total payable 1584 rupees, balance notes 200 rupees"`, and enables CSV download.

## What is implemented

- Utterance parser (`src/lib/parser.ts`): splits multi-clause phrases (`and`, `మరియు`, `और`), extracts milk pours, pending-fat pours, balance/advance/paid notes, and farmer/shift total voice queries, handles edit/cancel/close commands, and ignores chatter lacking a farmer match or dairy/balance unit.
- Live mic meter, parse latency, and farmer payout slip (`src/components/MicVisualizer.tsx`, `src/App.tsx`): shows real-time Web Audio microphone bars (`Quiet` / `Speaking` / `Loud Shed`), per-utterance parse latency (`ms`) in ASR Probe, and a copyable/WhatsApp-ready farmer slip (with net `Milk Payout - Balance`) on voice query or row click.
- Multilingual number normalizer (`src/lib/numberNormalizer.ts`): converts Telugu digits/number words, Devanagari digits/Hindi number words, English words, currency strings (`₹644`), and common ASR homophones (`lighters`, `fact`) into numbers and canonical units.
- Fuzzy roster matcher (`src/lib/fuzzyMatch.ts`): Levenshtein matching across English, Telugu, and Hindi spellings in `src/lib/roster.ts`, prompting when two names score close (`Ramaiah` and `Rama Rao`) and auto-adding genuinely new spoken names during a shift.
- Sample fat-only rate card, fat guard, and anomaly alert (`src/lib/rateCard.ts`): computes `15 + fat * 5` INR/L as a sample pricing card, rejects fat outside `2.5%` to `11.0%` with decimal suggestions (`62` -> `6.2`), and flags >=1.5% fat drops/spikes against a farmer's prior pours.
- Voice feedback and echo guard (`src/lib/earcons.ts`, `src/App.tsx`): Web Audio tones, Web Speech API TTS under 3 seconds, and a speaking window guard so speaker output is not re-transcribed by the mic.
- Ledger persistence and export (`src/lib/storage.ts`, `src/lib/csvExport.ts`): saves active shifts, closed shift history, and custom farmers in browser `localStorage`, with CSV and JSON backup downloads.
- Server and optional cloud proxy (`server/index.mjs`): serves the built Vite app and exposes `/api/health` and `/api/asr/transcribe`.

## Third-party dependencies and risks

- Browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`): zero API cost, but requires an internet connection, works reliably only in Chrome or Edge, accepts one language per session, and has no uptime SLA.
- Render free tier (used for the live link): spins down after idle periods, causing a 30–50 second cold start on the first request.
- Optional Sarvam AI (`saaras:v2`) and OpenAI (`whisper-1`) adapters: routed through `/api/asr/transcribe`; when `SARVAM_API_KEY` or `OPENAI_API_KEY` is absent or left as a placeholder from `.env.example`, the UI displays `key not set` and the endpoint returns HTTP `503`. Using them in production adds per-minute audio billing and rural network latency risk.

## Known limitations

- Sample roster: 10 pre-loaded sample farmers exist in `src/lib/roster.ts`; any new spoken name is auto-added locally during the shift.
- Sample fat-only rate card: pricing uses a sample formula (`15 + fat * 5`) and ignores SNF, because the target user does not have an electronic SNF analyzer. Real dairy procurement tables would replace this in production.
- One language per shift: the Web Speech API takes a single `lang` tag per session, so mixing Telugu and Hindi in the same session is not supported.
- Tested vs untested speech paths: `en-IN` and `te-IN` were tested on a real Edge microphone in a quiet room (where we saw and patched mishearings like `"Lighters"`, TTS echo `"₹644"`, and transient `network` notices). Live speech in a noisy dairy shed and `hi-IN` live microphone speech are untested (`hi-IN` is verified with typed text and Vitest unit tests). Upstream `saaras:v2` and `whisper-1` requests with real API keys are untested.

## Run tests

```bash
npm install
npm test
npm run build
```

`src/lib/__tests__/parser.test.ts` runs 24 unit tests covering rate math, Telugu/Hindi/English normalization, fat-range reprompts, anomaly alerts, voice overwrites, multi-clause balance notes, voice queries, noise filtering, close shift, and CSV escaping.

`src/lib/__tests__/benchmark.test.ts` runs a 45-utterance code-mixed benchmark (`en-IN`, `te-IN`, `hi-IN`, commands, guards, noise/echo rejection). Measured results: `97.2%` farmer match (`35/36`, 1 auto-added Telugu name stays in Telugu script), `100%` slot extraction (`35/35`), `100%` outcome/payout accuracy (`45/45`), and `0.65 ms` average parse latency.

## Team

- Team name: Code flow
- Members: Ishrath Banu, TODO: confirm second teammate name

## Security notes

The main app has no login gate so judges can open it directly. `server/index.mjs` disables `x-powered-by`, sets CSP, `X-Frame-Options: DENY`, `nosniff`, and `Permissions-Policy: microphone=(self)`, rate-limits `/api/asr/transcribe` (20 req/min per IP, 1.5 MB clip limit, MIME/language allowlists, 20s timeout), and checks `ASR_PROXY_SECRET` if configured. `src/lib/csvExport.ts` prefixes leading `=`, `+`, `-`, `@`, tab, and carriage return characters with `'` to prevent CSV formula injection, and `src/lib/storage.ts` validates JSON read back from `localStorage`.
