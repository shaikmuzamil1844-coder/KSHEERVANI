# KsheerVani — Hands-Free Voice Milk-Collection Ledger

> **Build for Bharat (Scaler × Wispr Flow) — Round 2 Prototype (Team: Code flow)**
> **Theme:** Livelihoods and Small Business

KsheerVani is a mobile-web, voice-first milk collection ledger built for **small and informal village milk collectors** in India who use standalone manual lactometers/fat meters (not automated ₹40k+ AMCU/Milkoscan PC terminals) and currently write into soggy paper registers with wet hands.

---

## Core Flow (Voice-First + Manual Fallback)

1. **Select Shift Language (`te-IN`, `en-IN`, or `hi-IN`) & Tap `Start Shift`**
   - Browser Web Speech API runs **one recognition language per shift** for reliable native-script & digit output.
2. **Speak an Entry Hands-Free**
   - English: `"Subba Rao, 14 liters, 6.2 fat"`
   - Telugu: `"సుబ్బారావు పద్నాలుగు లీటర్లు ఆరు పాయింట్ రెండు ఫ్యాట్"`
   - **Result:** Normalizes native digits/number words, fuzzy-matches the pre-loaded village farmer roster (sample data), computes payout from the fat-only rate card (`₹15 + 5 × fat%`, so `6.2% = ₹46/L` → `14 L = ₹644`), shows a high-contrast green card, and speaks back in `<3s`: `"Subba Rao, 14 liters, 644 rupees"`.
3. **Code-Switched Number & Fat-Range Guard + Voice Edit**
   - **Out-of-range fat guard:** If ASR drops a decimal (e.g. `62` instead of `6.2`), KsheerVani holds the entry, plays a double-beep, and prompts `"Say fat again for Subba Rao"` (with a `Did you mean 6.2%?` hint).
   - **Ambiguous farmer disambiguation:** Similar roster names (`Ramaiah` vs `Rama Rao`) trigger a double-beep and clarification prompt.
   - **Hands-free overwrite:** `"wrong entry, make it 12 liters"` plays a single edit chime, updates the last row (`12 L × ₹46 = ₹552`), and confirms `"Updated to 12 liters, 552 rupees"`.
   - **Noise filtering:** Short background chatter lacking a farmer name or dairy unit is ignored.
4. **Manual Typing & Fallback Controls**
   - **Utterance Simulator:** Type or paste any spoken phrase (`"Ramaiah 10 liters 6.0 fat"`) or click quick presets.
   - **Manual Entry Form:** Toggle **Manual Entry Form** to pick a farmer from the dropdown, type liters and fat %, and submit directly.
   - **Row Delete & Quick-Add Farmer:** Delete individual mistakes while shift is open, add new farmers in **Roster**, or use **+ Add & Log** if an unknown spoken farmer name is held.
5. **Close Shift, Archive & Export**
   - Saying `"close shift"` (or tapping **Close Shift**) locks the ledger, archives the shift into **Past Shifts**, speaks total entries, liters, and cash payable, and unlocks sanitized CSV export.

---

## Data Storage, Authentication & Security Model

- **No Login Wall (Round 2 Compliant):** Publicly reachable prototype URL without login gates, while still hardening HTTP headers and optional API proxies.
- **Single Source of Truth (`localStorage`):** Active shift entries (`ksheervani_shift_v1`), archived closed shifts (`ksheervani_shift_history_v1`), and custom farmer roster additions (`ksheervani_roster_v1`) are validated on load and stored locally in the browser. Download a full **JSON Backup** anytime from **Data & Security**.
- **Audio Privacy:** Default Browser Web Speech API streams directly from your browser. The Node server stores **zero** audio recordings or farmer ledgers.
- **Server & Export Hardening:**
  - HTTP security headers (`Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy: microphone=(self)`).
  - Optional `/api/asr/transcribe` proxy enforces language/MIME allowlists, a `1.5 MB` clip cap, `20 req/min/IP` rate limiting, `20s` upstream timeouts, and optional `ASR_PROXY_SECRET`.
  - CSV exports neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`, tab, CR prefixes).

---

## Design Decisions & Scope Honesty

- **Target User:** Small/informal collectors without automated Milkoscan-to-PC integration.
- **Fat-Only Pricing (By Design):** Uses `₹15 + 5 × Fat%` because informal collectors typically test fat only without SNF analyzers.
- **Sample Farmer Roster:** The pre-loaded 10-farmer roster (`F01`–`F10`) is sample data for demonstration; custom farmers can be added anytime.
- **Zero-Key Boot:** Starts cleanly with `docker compose up` and no `.env` file. Optional `SARVAM_API_KEY` / `OPENAI_API_KEY` show `"key not set"` when absent or set to placeholders.

---

## Quick Start (Docker Compose)

No `.env` file or API keys are required:

```bash
docker compose up --build
```

Open **http://localhost:3000** in Chrome or Edge.

### Optional Environment Variables

See `.env.example` for optional keys (`PORT`, `SARVAM_API_KEY`, `OPENAI_API_KEY`, `ASR_PROXY_SECRET`).

---

## Local Development & Verification

```bash
npm install
npm test        # Runs Vitest unit tests (normalizer, fuzzy match, fat guard, edits, CSV safety)
npm run build   # Typechecks and builds production bundle
npm start       # Serves built app on http://localhost:3000
```

- Pitch Deck PDF: [docs/KsheerVani_Pitch_Deck.pdf](docs/KsheerVani_Pitch_Deck.pdf)
- YouTube Demo Script: [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md)
