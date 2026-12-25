import { DEFAULT_LIVE_MODELS, DEFAULT_STANDARD_MODELS } from './config.js';

/**
 * Keep the phone screen awake during hands-free driving sessions.
 */
export class WakeLockManager {
  constructor() {
    this.sentinel = null;
    this.active = false;
    this._onVisibilityChange = this._handleVisibilityChange.bind(this);
  }

  async enable() {
    this.active = true;
    document.addEventListener('visibilitychange', this._onVisibilityChange);
    return this._request();
  }

  async _request() {
    if (!('wakeLock' in navigator)) return false;
    try {
      this.sentinel = await navigator.wakeLock.request('screen');
      this.sentinel.addEventListener('release', () => {
        this.sentinel = null;
      });
      return true;
    } catch {
      return false;
    }
  }

  async _handleVisibilityChange() {
    if (this.active && document.visibilityState === 'visible' && !this.sentinel) {
      await this._request();
    }
  }

  async disable() {
    this.active = false;
    document.removeEventListener('visibilitychange', this._onVisibilityChange);
    if (this.sentinel) {
      try {
        await this.sentinel.release();
      } catch {}
      this.sentinel = null;
    }
  }
}

/**
 * Connect steering wheel / car Bluetooth media buttons to hands-free actions.
 */
export function setupMediaSession({ onTogglePause, onRepeatSlower, onEndTrip, title }) {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: title || 'RoadTalk — Sesión de Inglés',
      artist: 'Gemini Coach Manos Libres',
      album: 'Práctica en ruta',
      artwork: [
        { src: './icons/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: './icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      ],
    });
    navigator.mediaSession.playbackState = 'playing';
    navigator.mediaSession.setActionHandler('play', () => onTogglePause?.(false));
    navigator.mediaSession.setActionHandler('pause', () => onTogglePause?.(true));
    navigator.mediaSession.setActionHandler('previoustrack', () => onRepeatSlower?.());
    navigator.mediaSession.setActionHandler('nexttrack', () => onRepeatSlower?.());
    navigator.mediaSession.setActionHandler('stop', () => onEndTrip?.());
  } catch {
    // Some browsers throw on unsupported actions; safe to ignore
  }
}

export function clearMediaSession() {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.playbackState = 'none';
    ['play', 'pause', 'previoustrack', 'nexttrack', 'stop'].forEach((action) => {
      try {
        navigator.mediaSession.setActionHandler(action, null);
      } catch {}
    });
  } catch {}
}

/**
 * Play an English phrase aloud when reviewing post-drive corrections or vocabulary.
 */
export function speakEnglishSample(text, rate = 0.9) {
  if (!('speechSynthesis' in window) || !text) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'en-US';
    utter.rate = rate;
    const voices = window.speechSynthesis.getVoices();
    const preferred =
      voices.find((v) => v.lang.startsWith('en-US') && /natural|google|samantha|aria/i.test(v.name)) ||
      voices.find((v) => v.lang.startsWith('en'));
    if (preferred) utter.voice = preferred;
    window.speechSynthesis.speak(utter);
  } catch {}
}

/**
 * Discover available Live (bidiGenerateContent) and Standard (generateContent) models
 * using the user's Gemini API key.
 */
export async function testAndDiscoverGeminiModels(apiKey) {
  const cleanKey = (apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('Ingresa tu API Key de Google AI Studio primero.');
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cleanKey)}&pageSize=100`;
  const res = await fetch(url);
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      detail = errJson?.error?.message || detail;
    } catch {}
    throw new Error(`No se pudo validar la clave: ${detail}`);
  }

  const data = await res.json();
  const models = Array.isArray(data.models) ? data.models : [];

  const liveModels = models
    .filter((m) => (m.supportedGenerationMethods || []).includes('bidiGenerateContent'))
    .map((m) => m.name.replace(/^models\//, ''))
    .filter((id) => !id.includes('embedding'));

  const standardModels = models
    .filter(
      (m) =>
        (m.supportedGenerationMethods || []).includes('generateContent') &&
        /gemini/i.test(m.name) &&
        !/image|tts|robotics|embedding|vision|audio/i.test(m.name)
    )
    .map((m) => m.name.replace(/^models\//, ''));

  // Sort preferred models to top
  const rankLive = (id) => {
    if (id.includes('native-audio')) return 0;
    if (id.includes('live')) return 1;
    return 2;
  };
  liveModels.sort((a, b) => rankLive(a) - rankLive(b) || b.localeCompare(a));

  const rankStd = (id) => {
    if (id === 'gemini-2.5-flash') return 0;
    if (id.includes('flash') && !id.includes('lite')) return 1;
    if (id.includes('flash')) return 2;
    return 3;
  };
  standardModels.sort((a, b) => rankStd(a) - rankStd(b) || b.localeCompare(a));

  return {
    liveModels: liveModels.length ? liveModels : DEFAULT_LIVE_MODELS,
    standardModels: standardModels.length ? standardModels : DEFAULT_STANDARD_MODELS,
    totalCount: models.length,
  };
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatTripDate(iso) {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('es-ES', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function exportTripAsMarkdown(trip) {
  const r = trip.report || {};
  const transcript = Array.isArray(trip.transcript) ? trip.transcript : [];
  const lines = [
    `# RoadTalk — Resumen de Viaje (${formatTripDate(trip.createdAt)})`,
    '',
    `- **Modo:** ${trip.modeLabel}`,
    `- **Nivel:** ${trip.level}`,
    `- **Duración:** ${formatDuration(trip.durationSec)}`,
    `- **Mensajes registrados:** ${transcript.length}`,
    `- **Puntaje estimado:** ${r.overallScore ?? '—'}/100 (${r.levelEstimate || trip.level})`,
    '',
    '## Lo que hiciste bien',
    r.praise || '',
    '',
    '## Resumen del trayecto',
    r.summary || '',
    '',
    '## Correcciones clave',
    ...((r.corrections || []).length
      ? r.corrections.map(
          (c) => `- **Dijiste:** "${c.original}" → **Mejor:** "${c.improved}" (${c.category || 'Mejora'}: ${c.explanation})`
        )
      : ['- Sin correcciones registradas en este informe.']),
    '',
    '## Vocabulario nuevo',
    ...((r.vocabulary || []).length
      ? r.vocabulary.map((v) => `- **${v.term}** (${v.translation}): *${v.example}*`)
      : ['- Sin vocabulario nuevo registrado.']),
    '',
    '## Próximo reto',
    r.nextChallenge || '',
    '',
    '## Transcripción de la conversación',
    ...(transcript.length
      ? transcript.map((m) => `- **${m.role === 'user' ? 'Tú' : 'Coach'}:** ${m.text}`)
      : ['_No se capturaron mensajes de texto en esta sesión._']),
  ];

  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `roadtalk-viaje-${trip.id}.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const commaIdx = dataUrl.indexOf(',');
      resolve(commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl);
    };
    reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Extracts job description text from a user-uploaded file.
 * - .txt / .md / plain text: read directly offline.
 * - .pdf or screenshot image (.png / .jpg / .webp): extracted via Gemini REST API.
 */
export async function extractJobDescriptionFromFile(file, settings) {
  if (!file) throw new Error('No se seleccionó ningún archivo.');
  const maxBytes = 8 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error('El archivo supera 8 MB. Usa un PDF más liviano, una captura o pega el texto.');
  }

  const nameLower = (file.name || '').toLowerCase();
  const isPlainText =
    file.type.startsWith('text/') ||
    /\.(txt|md|markdown|json|csv|rtf)$/i.test(nameLower);

  if (isPlainText) {
    const raw = (await file.text()).trim();
    if (!raw) throw new Error('El archivo de texto está vacío.');
    const firstLine = raw.split(/\r?\n/).find((l) => l.trim().length > 2) || '';
    return {
      text: raw.slice(0, 12000),
      suggestedTitle: firstLine.replace(/^#+\s*/, '').slice(0, 80),
    };
  }

  const isPdfOrImage =
    file.type === 'application/pdf' ||
    file.type.startsWith('image/') ||
    /\.(pdf|png|jpe?g|webp)$/i.test(nameLower);

  if (!isPdfOrImage) {
    throw new Error(
      'Formato no soportado directamente. Sube un archivo .txt, .md, .pdf o captura (.png/.jpg), o pega el Job Description en el cuadro de texto.'
    );
  }

  const apiKey = (settings?.apiKey || '').trim();
  if (!apiKey) {
    throw new Error(
      'Para leer PDF o capturas automáticamente configura tu Gemini API Key en Ajustes (o sube un .txt / pega el texto abajo).'
    );
  }

  const mimeType =
    file.type ||
    (nameLower.endsWith('.pdf')
      ? 'application/pdf'
      : nameLower.endsWith('.png')
        ? 'image/png'
        : nameLower.endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg');

  const base64Data = await fileToBase64(file);
  const candidateModels = Array.from(
    new Set([
      settings.standardModel,
      ...(settings.discoveredStandardModels || []),
      ...DEFAULT_STANDARD_MODELS,
    ])
  )
    .filter(Boolean)
    .map((m) => m.replace(/^models\//, ''));

  let lastErr = '';
  for (const modelId of candidateModels) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        modelId
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: 'Extract the complete job description text from this document or image cleanly in plain text (preserve role title, company, responsibilities, required skills, and nice-to-haves). Do not add commentary. Return only the extracted job description text.',
                },
                {
                  inlineData: {
                    mimeType,
                    data: base64Data,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 2048,
          },
        }),
      });

      if (!res.ok) {
        let detail = `HTTP ${res.status}`;
        try {
          const errJson = await res.json();
          detail = errJson?.error?.message || detail;
        } catch {}
        lastErr = `${modelId}: ${detail}`;
        continue;
      }

      const data = await res.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const extracted = parts
        .filter((p) => !p.thought && typeof p.text === 'string')
        .map((p) => p.text)
        .join('')
        .trim();

      if (extracted) {
        const firstLine = extracted.split(/\r?\n/).find((l) => l.trim().length > 2) || '';
        return {
          text: extracted.slice(0, 12000),
          suggestedTitle: firstLine.replace(/^#+\s*/, '').slice(0, 80),
        };
      }
      lastErr = `${modelId}: no se pudo extraer texto`;
    } catch (err) {
      lastErr = `${modelId}: ${err?.message || 'error de red'}`;
    }
  }

  throw new Error(
    `No se pudo extraer el texto del archivo (${lastErr || 'error desconocido'}). Puedes copiar y pegar el Job Description en el cuadro de texto.`
  );
}
