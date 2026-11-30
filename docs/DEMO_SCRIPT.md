# KsheerVani — 2.5-Minute YouTube Demo Script

> **Requirements:** Public or unlisted YouTube video, **max 3 minutes**, showing **live voice interaction**.
> Every payout number below matches KsheerVani's deterministic fat-only rate card (`₹15 + 5 × Fat%`).

---

## Pre-Recording Checklist (30 Seconds Before Recording)
1. Open **http://localhost:3000** in Chrome or Edge (allow Microphone permission).
2. Click **Reset** if there are old test rows, and make sure **Earpiece TTS On** is enabled.
3. Have a screen recorder (OBS / Windows Xbox Game Bar `Win+G` / Loom) recording both **screen + microphone audio** (and speaker audio so the chimes and TTS confirmation are audible).

---

## Shot-by-Shot Script (~2 min 30 sec)

### 0:00 – 0:25 | Hook & Problem
- **Show:** KsheerVani main screen on `http://localhost:3000`, briefly open **Roster** and **Rate Card** drawers.
- **Say:**
  > "At rural village milk collection points, informal collectors handle 50 to 100 farmers in a 2-hour morning rush with wet, milky hands. Writing numbers into soggy paper registers causes errors and payout arguments. We built **KsheerVani**, a hands-free voice-first milk ledger."

### 0:25 – 0:55 | Live Voice Entry #1 (English `en-IN`)
- **Action:** Select `English India (en-IN)`, click **Start Shift**.
- **Speak live into mic:** `"Subba Rao, 14 liters, 6.2 fat"`
- **Expected Result:** High-contrast **Green card** (`Subba Rao — 14 L @ 6.2% fat`, `₹644`), success chime, spoken reply `"Subba Rao, 14 liters, 644 rupees"`.

### 0:55 – 1:25 | Live Voice Correction + Fat-Range Guard
- **Speak live into mic:** `"Wrong entry, make it 12 liters"`
- **Expected Result:** Single edit chime, **Blue card** updates Subba Rao to `12 L @ 6.2% fat`, `₹552`, spoken reply `"Updated to 12 liters, 552 rupees"`.
- **Speak live into mic:** `"Lakshmi Devi, 8.5 liters, 62 fat"` *(simulating ASR dropping the decimal)*
- **Expected Result:** **Double-beep**, **Amber guard card** (`Say fat again for Lakshmi Devi` / `Fat 62% out of range. Did you mean 6.2%?`).
- **Speak live into mic:** `"5.4"`
- **Expected Result:** **Green card** completes `Lakshmi Devi — 8.5 L @ 5.4% fat = ₹357`.

### 1:25 – 1:55 | Regional Language Mode (`te-IN` Telugu) + Noise Ignore
- **Action:** Switch Shift Language dropdown to **`Telugu (te-IN)`** (or show **ASR Probe** tab briefly).
- **Speak live into mic:** `"వెంకటేష్ పది లీటర్లు ఆరు పాయింట్ సున్నా ఫ్యాట్"` *(or `"Venkatesh 10 liters 6.0 fat"`)*
- **Expected Result:** Logs `Venkatesh — 10 L @ 6.0% fat = ₹450`.
- **Speak random shed chatter:** `"Bring the steel can over here"` → Safely ignored without adding a row.

### 1:55 – 2:30 | Close Shift, Totals & Zero-Key Architecture
- **Speak live into mic:** `"Close shift"` *(or click Close Shift)*.
- **Expected Result:** Closing chime, ledger locks & archives into **Past Shifts**, TTS reads `"Shift closed. 3 entries, 30.5 liters, total payable 1359 rupees"`. Click **Export CSV**.
- **Show:** Switch **ASR Engine** briefly to **Sarvam Saaras** to show `"key not set"` cleanly without crashing.
- **Say:**
  > "KsheerVani runs in a single Docker container with zero API keys required, stores shifts locally in the browser, and exports clean CSV ledgers. Thank you."
