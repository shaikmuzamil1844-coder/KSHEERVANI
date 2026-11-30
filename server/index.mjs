import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);
const DIST_DIR = path.resolve(__dirname, '..', 'dist');

const ALLOWED_LANGUAGES = new Set(['te-IN', 'en-IN', 'hi-IN']);
const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/wav',
  'audio/mp4',
  'audio/mpeg',
]);
const MAX_AUDIO_BYTES = 1_500_000; // 1.5 MB decoded clip cap
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;
const ipHits = new Map();

app.disable('x-powered-by');
app.set('trust proxy', 1);

/**
 * Security headers applied to every response.
 * Main app remains public without a login wall per hackathon rules.
 */
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'microphone=(self), camera=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self' data:; frame-ancestors 'none'; base-uri 'self'",
  );
  next();
});

app.use(express.json({ limit: '2.5mb' }));

function isConfiguredKey(rawValue) {
  const val = rawValue?.trim() || '';
  if (!val) return false;
  if (val.startsWith('your_') && val.endsWith('_here')) return false;
  return true;
}

function checkRateLimit(ip) {
  const now = Date.now();
  const timestamps = (ipHits.get(ip) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    ipHits.set(ip, timestamps);
    return false;
  }
  timestamps.push(now);
  ipHits.set(ip, timestamps);
  return true;
}

// Periodically prune stale rate-limit buckets to avoid unbounded memory growth
setInterval(() => {
  const now = Date.now();
  for (const [ip, timestamps] of ipHits.entries()) {
    const active = timestamps.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
    if (active.length === 0) ipHits.delete(ip);
    else ipHits.set(ip, active);
  }
}, RATE_LIMIT_WINDOW_MS).unref();

/**
 * Reports server readiness and whether optional cloud ASR keys are configured.
 * The app must boot and operate cleanly even with zero keys set.
 */
app.get('/api/health', (_req, res) => {
  const sarvamConfigured = isConfiguredKey(process.env.SARVAM_API_KEY);
  const openaiConfigured = isConfiguredKey(process.env.OPENAI_API_KEY);
  const proxySecretEnabled = isConfiguredKey(process.env.ASR_PROXY_SECRET);
  res.json({
    ok: true,
    asrModeDefault: 'browser-web-speech',
    proxySecretEnabled,
    optionalCloudAsr: {
      sarvam: sarvamConfigured ? 'configured' : 'key not set',
      openai: openaiConfigured ? 'configured' : 'key not set',
    },
  });
});

/**
 * Optional cloud ASR proxy for Sarvam AI or OpenAI Whisper.
 * Protected against abuse via rate limiting, strict payload validation,
 * timeouts, and optional ASR_PROXY_SECRET when deployed publicly with paid keys.
 */
app.post('/api/asr/transcribe', async (req, res) => {
  const clientIp = req.ip || 'unknown';
  if (!checkRateLimit(clientIp)) {
    return res.status(429).json({ error: 'Rate limit exceeded. Try again in a minute.' });
  }

  if (isConfiguredKey(process.env.ASR_PROXY_SECRET)) {
    const providedSecret = String(req.headers['x-asr-secret'] || '').trim();
    if (providedSecret !== process.env.ASR_PROXY_SECRET.trim()) {
      return res.status(401).json({ error: 'Invalid or missing ASR proxy secret' });
    }
  }

  const provider = String(req.body?.provider || 'sarvam').toLowerCase();
  const languageCode = String(req.body?.language || 'te-IN');
  const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
  const rawMime = String(req.body?.mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();

  if (provider !== 'sarvam' && provider !== 'openai') {
    return res.status(400).json({ error: `Unsupported provider: ${provider}` });
  }
  if (!ALLOWED_LANGUAGES.has(languageCode)) {
    return res.status(400).json({ error: 'Unsupported language code' });
  }
  if (!ALLOWED_AUDIO_MIMES.has(rawMime)) {
    return res.status(400).json({ error: 'Unsupported audio MIME type' });
  }

  if (provider === 'sarvam') {
    const key = isConfiguredKey(process.env.SARVAM_API_KEY) ? process.env.SARVAM_API_KEY.trim() : '';
    if (!key) {
      return res.status(503).json({ error: 'key not set', provider: 'sarvam' });
    }
    if (!audioBase64) {
      return res.status(400).json({ error: 'audioBase64 is required' });
    }
    const buffer = Buffer.from(audioBase64, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_AUDIO_BYTES) {
      return res.status(413).json({ error: 'Audio clip exceeds 1.5 MB limit or is empty' });
    }
    try {
      const form = new FormData();
      form.append('file', new Blob([buffer], { type: rawMime }), 'clip.webm');
      form.append('model', 'saaras:v2');
      form.append('language_code', languageCode);

      const response = await fetch('https://api.sarvam.ai/speech-to-text', {
        method: 'POST',
        headers: { 'api-subscription-key': key },
        body: form,
        signal: AbortSignal.timeout(20_000),
      });
      const data = await response.json();
      if (!response.ok) {
        return res.status(response.status).json({ error: data?.error || 'Sarvam request failed' });
      }
      return res.json({ transcript: data.transcript || '', provider: 'sarvam' });
    } catch (err) {
      console.error('Sarvam proxy error:', err);
      return res.status(502).json({ error: 'Upstream Sarvam ASR request failed' });
    }
  }

  const key = isConfiguredKey(process.env.OPENAI_API_KEY) ? process.env.OPENAI_API_KEY.trim() : '';
  if (!key) {
    return res.status(503).json({ error: 'key not set', provider: 'openai' });
  }
  if (!audioBase64) {
    return res.status(400).json({ error: 'audioBase64 is required' });
  }
  const buffer = Buffer.from(audioBase64, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_AUDIO_BYTES) {
    return res.status(413).json({ error: 'Audio clip exceeds 1.5 MB limit or is empty' });
  }
  try {
    const form = new FormData();
    form.append('file', new Blob([buffer], { type: rawMime }), 'clip.webm');
    form.append('model', 'whisper-1');
    form.append('language', languageCode.split('-')[0] || 'en');

    const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}` },
      body: form,
      signal: AbortSignal.timeout(20_000),
    });
    const data = await response.json();
    if (!response.ok) {
      return res.status(response.status).json({ error: data?.error?.message || 'OpenAI request failed' });
    }
    return res.json({ transcript: data.text || '', provider: 'openai' });
  } catch (err) {
    console.error('OpenAI proxy error:', err);
    return res.status(502).json({ error: 'Upstream OpenAI ASR request failed' });
  }
});

app.use(express.static(DIST_DIR));

app.get('/{*splat}', (_req, res) => {
  res.sendFile(path.join(DIST_DIR, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`KsheerVani listening on http://0.0.0.0:${PORT}`);
});
