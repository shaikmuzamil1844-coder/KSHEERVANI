# KsheerVani — 2m 40s YouTube Demo Script (Live Voice)

> **Rules:** Public or unlisted YouTube video, **max 3 minutes**, showing **live voice interaction**.
> Every number below matches KsheerVani's sample fat-only rate card (`₹15 + 5 × Fat%`).

---

## Before Recording (30 Seconds)
1. Open **https://ksheervani.onrender.com** (or **http://localhost:3000**) in Chrome or Edge at `100%` zoom.
2. Click **Reset** so the ledger starts at `0`, keep **Earpiece TTS On**, and select **English India (`en-IN`)** first (or switch to `Telugu (te-IN)` at 1:45).
3. Start recording screen + microphone + system audio (OBS / Windows `Win+G`).

---

## Shot-by-Shot Teleprompter (~2m 40s)

### 0:00 – 0:25 | Problem & Setup
- **On Screen:** Main KsheerVani screen. Briefly click **Roster** and **Rate Card** to show the 10-farmer sample roster and sample fat-only pricing card, then close them.
- **Say (Narration):**
  > "Informal village milk collectors in India handle 50 to 100 farmers in a two-hour rush with wet, milky hands and manual fat meters—they don't have ₹40,000 automated PC terminals. Typing on a phone slows down the queue and causes payout errors. We built **KsheerVani**, a hands-free voice-first milk ledger."

### 0:25 – 0:50 | Live Voice Entry + Live Mic Waveform
- **Action:** Click **Start Shift** (point out the green **Listening Continuously…** button and live **Mic Waveform** bars moving as you talk).
- **Speak live into mic:** `"Subba Rao, 14 liters, 6.2 fat"`
- **Result on Screen:** Green card (`Subba Rao — 14 L @ 6.2% fat`, **₹644**) + spoken confirmation `"Subba Rao, 14 liters, 644 rupees"`.

### 0:50 – 1:20 | Hands-Free Correction & Fat-Range Guard
- **Speak live into mic:** `"Wrong entry, make it 12 liters"`
- **Result on Screen:** Single edit chime, Blue card updates Subba Rao to `12 L @ 6.2% fat` (**₹552**).
- **Speak live into mic:** `"Lakshmi Devi, 8.5 liters, 62 fat"` *(simulates ASR dropping a decimal)*
- **Result on Screen:** Double-beep + Amber Guard card (`Fat 62% out of range. Did you mean 6.2%?` / `"Say fat again for Lakshmi Devi"`).
- **Speak live into mic:** `"5.4"`
- **Result on Screen:** Green card logs `Lakshmi Devi — 8.5 L @ 5.4% fat` (**₹357**).

### 1:20 – 1:45 | Fat % Anomaly Alert
- **Speak live into mic:** `"Subba Rao, 10 liters, 3.4 fat"`
- **Result on Screen:** Green card + **`Fat Drop (avg 6.2%)`** alert badge (**₹320**), warning the collector that Subba Rao's fat dropped sharply from his `6.2%` baseline.

### 1:45 – 2:10 | Multi-Clause Notes + Telugu Mode
- **Speak live into mic:** `"Venkatesh 15 liters and Suresh 200 balance"`
- **Result on Screen:** Splits on `and` — logs `Venkatesh (15 L, Fat Pending)` and auto-adds `Suresh (₹200 Balance)`.
- **Action:** Switch Shift Language to **`Telugu (te-IN)`** and speak: `"వెంకటేష్ ఆరు పాయింట్ సున్నా ఫ్యాట్"` *(or `"6.0 fat"`)* → prices Venkatesh's pending `15 L` pour at `6.0%` (**₹675**) and replies in **Telugu**.

### 2:10 – 2:40 | Voice Query + WhatsApp Slip + Close Shift
- **Action:** Switch back to `en-IN` and speak: `"Total for Subba Rao"`
- **Result on Screen:** Speaks `"Subba Rao: 22 liters, 872 rupees"` and opens the **Farmer Payout Slip** card (point out **Copy Slip** and **WhatsApp Slip** buttons).
- **Speak live into mic:** `"Close shift"`
- **Result on Screen:** Closing chime, locks ledger (`5 entries, 45.5 liters, ₹1,904 milk payable, ₹200 balance notes`), archives into **Past Shifts**, click **Export CSV**.
- **Action (Final 5s):** Switch **ASR Engine** dropdown to **Sarvam Saaras** to show `Status: key not set` cleanly.
- **Say (Narration):**
  > "KsheerVani runs in a single Docker container with zero API keys required and stores all shifts locally. Thank you."
