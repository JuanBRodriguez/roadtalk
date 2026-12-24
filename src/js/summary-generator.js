import { DEFAULT_STANDARD_MODELS } from './config.js';
import { buildSummaryPrompt } from './prompts.js';

/**
 * Generates a structured post-drive review using Gemini REST API,
 * with fallback model retries and an honest local fallback when offline or in Demo mode.
 */
export async function generatePostDriveReport(
  transcript,
  settings,
  durationSec,
  usedEngine = settings.engine
) {
  const apiKey = (settings.apiKey || '').trim();
  const isDemo = usedEngine === 'demo';
  const hasRealSession = Boolean(apiKey && !isDemo && transcript.length > 0);

  let lastError = '';

  if (hasRealSession) {
    const candidateModels = Array.from(
      new Set([
        settings.standardModel,
        ...(settings.discoveredStandardModels || []),
        ...DEFAULT_STANDARD_MODELS,
      ])
    )
      .filter(Boolean)
      .map((m) => m.replace(/^models\//, ''));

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
                parts: [{ text: buildSummaryPrompt(transcript, settings) }],
              },
            ],
            generationConfig: {
              temperature: 0.4,
              maxOutputTokens: 2048,
              responseMimeType: 'application/json',
            },
          }),
        });

        if (!res.ok) {
          let detail = `HTTP ${res.status}`;
          try {
            const errJson = await res.json();
            detail = errJson?.error?.message || detail;
          } catch {}
          lastError = `${modelId}: ${detail}`;
          continue;
        }

        const data = await res.json();
        const parts = data?.candidates?.[0]?.content?.parts || [];
        // Exclude internal thinking parts returned by Gemini 2.5+ models
        const rawText = parts
          .filter((p) => !p.thought && typeof p.text === 'string')
          .map((p) => p.text)
          .join('')
          .trim();

        const parsed = extractJsonObject(rawText);
        if (parsed) {
          return normalizeReport(parsed, settings, modelId);
        }
        lastError = `${modelId}: respuesta JSON inválida`;
      } catch (err) {
        lastError = `${modelId}: ${err?.message || 'error de red'}`;
        console.warn(`Error generando resumen con ${modelId}:`, err);
      }
    }
  }

  return buildFallbackReport(transcript, settings, durationSec, {
    isDemo,
    hasApiKey: Boolean(apiKey),
    lastError,
  });
}

function extractJsonObject(rawText) {
  if (!rawText) return null;
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {}

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    } catch {}
  }
  return null;
}

function normalizeReport(parsed, settings, modelId = '') {
  return {
    overallScore:
      typeof parsed.overallScore === 'number'
        ? Math.max(0, Math.min(100, Math.round(parsed.overallScore)))
        : 78,
    levelEstimate: parsed.levelEstimate || `${settings.level} en progreso`,
    praise:
      parsed.praise ||
      'Mantuviste el ritmo de la conversación en inglés sin desconcentrarte del camino.',
    summary:
      parsed.summary ||
      'Practicaste conversación hablada manos libres adaptada a tu nivel objetivo.',
    corrections: Array.isArray(parsed.corrections) ? parsed.corrections.slice(0, 6) : [],
    vocabulary: Array.isArray(parsed.vocabulary) ? parsed.vocabulary.slice(0, 8) : [],
    nextChallenge:
      parsed.nextChallenge ||
      'En tu próximo trayecto intenta conectar dos ideas seguidas usando conectores como "actually" o "on top of that".',
    source: 'gemini',
    modelUsed: modelId,
  };
}

function buildFallbackReport(transcript, settings, durationSec, meta = {}) {
  const userTurns = transcript.filter((m) => m.role === 'user');
  const wordCount = userTurns.reduce(
    (sum, m) => sum + (m.text ? m.text.trim().split(/\s+/).length : 0),
    0
  );
  const score = Math.min(
    92,
    Math.max(68, 70 + userTurns.length * 4 + Math.min(10, Math.floor(wordCount / 8)))
  );

  // Only show example corrections/vocab in Demo mode; never fabricate fake mistakes for real sessions
  if (!meta.isDemo) {
    const reasonText = !meta.hasApiKey
      ? 'No hay una Gemini API Key configurada para analizar la transcripción.'
      : transcript.length === 0
        ? 'No se registró texto de la conversación en esta sesión (verifica que el micrófono haya captado tu voz).'
        : `No se pudo contactar a Gemini para generar el análisis automático (${meta.lastError || 'sin conexión'}).`;

    return {
      overallScore: userTurns.length > 0 ? score : null,
      levelEstimate: `${settings.level}`,
      praise:
        userTurns.length > 0
          ? `Se guardaron ${transcript.length} mensajes (${userTurns.length} tuyos) durante ${Math.max(1, Math.round(durationSec / 60))} min.`
          : 'Sesión guardada en el historial.',
      summary: `${reasonText} Tu conversación completa quedó guardada abajo y puedes reintentar el análisis con Gemini cuando tengas conexión.`,
      corrections: [],
      vocabulary: [],
      nextChallenge:
        'Pulsa "Reanalizar con Gemini" en este reporte para obtener correcciones personalizadas sobre tu conversación real.',
      source: 'local',
      errorDetail: meta.lastError || '',
    };
  }

  const modeVocab = {
    roleplay: [
      {
        term: 'That led to a measurable improvement',
        translation: 'Eso llevó a una mejora medible',
        example: 'We automated the report, and that led to a measurable improvement.',
        pronunciationHint: 'dat led tu a me-shu-ra-bol im-pruv-ment',
      },
      {
        term: 'Walk you through',
        translation: 'Explicarte paso a paso',
        example: 'Let me walk you through how I solved that issue.',
        pronunciationHint: 'uok yu zru',
      },
      {
        term: 'Align on priorities',
        translation: 'Alinear prioridades',
        example: 'We had a quick call to align on priorities for the week.',
        pronunciationHint: 'a-lain on prai-o-ri-tis',
      },
    ],
    shadowing: [
      {
        term: "I'm running a few minutes behind",
        translation: 'Voy unos minutos retrasado',
        example: "Hey, traffic is heavy so I'm running a few minutes behind.",
        pronunciationHint: 'aim ra-ning a fiu mi-nits bi-jaind',
      },
      {
        term: 'Circle back to that',
        translation: 'Retomar ese tema más adelante',
        example: 'Could we circle back to that after lunch?',
        pronunciationHint: 'ser-kol bak tu dat',
      },
      {
        term: 'That makes total sense',
        translation: 'Eso tiene todo el sentido',
        example: 'Thanks for clarifying — that makes total sense to me.',
        pronunciationHint: 'dat meiks tou-tal sens',
      },
    ],
    default: [
      {
        term: "I'm heading to work",
        translation: 'Voy camino al trabajo',
        example: "I'm heading to work right now and traffic is pretty light.",
        pronunciationHint: 'aim je-ding tu uerk',
      },
      {
        term: 'Get the hang of it',
        translation: 'Agarrarle la onda / dominarlo',
        example: 'Speaking English while driving feels natural once you get the hang of it.',
        pronunciationHint: 'guet de jeng ov it',
      },
      {
        term: 'Looking forward to',
        translation: 'Tener muchas ganas de / esperar con ilusión',
        example: "I'm really looking forward to the weekend.",
        pronunciationHint: 'lu-king for-uard tu',
      },
    ],
  };

  const vocab = modeVocab[settings.mode] || modeVocab.default;

  return {
    overallScore: score,
    levelEstimate: `${settings.level} (Demo)`,
    praise:
      userTurns.length > 0
        ? `Completaste ${userTurns.length} ${userTurns.length === 1 ? 'intervención hablada' : 'intervenciones habladas'} en modo Demo.`
        : 'Exploraste la cabina manos libres de RoadTalk en modo Demo.',
    summary:
      'Resumen de ejemplo del modo Demo. Usa Gemini Live o Modo Estándar con tu API Key para recibir análisis real de cada frase que digas.',
    corrections: [
      {
        original: 'I am driving to my work',
        improved: "I'm heading to work",
        explanation: 'En inglés hablado natural suena más fluido usar "heading to work" sin el posesivo "my".',
        category: 'Fluidez',
      },
      {
        original: 'I have a meeting for discuss the plan',
        improved: 'I have a meeting to discuss the plan',
        explanation: 'Para indicar propósito antes de un verbo en infinitivo usa "to" en lugar de "for".',
        category: 'Gramática',
      },
    ],
    vocabulary: vocab,
    nextChallenge:
      'En tu próximo trayecto intenta responder usando al menos 2 frases del vocabulario guardado hoy.',
    source: 'demo',
  };
}
