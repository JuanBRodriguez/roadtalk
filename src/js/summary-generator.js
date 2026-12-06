import { buildSummaryPrompt } from './prompts.js';

/**
 * Generates a structured post-drive review using Gemini REST API,
 * with a clean local fallback when offline or running in Demo mode.
 */
export async function generatePostDriveReport(transcript, settings, durationSec) {
  const apiKey = (settings.apiKey || '').trim();
  const hasRealSession = apiKey && settings.engine !== 'demo' && transcript.length > 0;

  if (hasRealSession) {
    try {
      const modelId = (settings.standardModel || 'gemini-2.5-flash').replace(/^models\//, '');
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
            responseMimeType: 'application/json',
          },
        }),
      });

      if (res.ok) {
        const data = await res.json();
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const cleaned = rawText
          .replace(/^```json\s*/i, '')
          .replace(/```$/i, '')
          .trim();
        const parsed = JSON.parse(cleaned);
        return normalizeReport(parsed, settings);
      }
    } catch (err) {
      console.warn('Usando resumen local de respaldo:', err);
    }
  }

  return buildFallbackReport(transcript, settings, durationSec);
}

function normalizeReport(parsed, settings) {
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
  };
}

function buildFallbackReport(transcript, settings, durationSec) {
  const userTurns = transcript.filter((m) => m.role === 'user');
  const wordCount = userTurns.reduce(
    (sum, m) => sum + (m.text ? m.text.trim().split(/\s+/).length : 0),
    0
  );
  const score = Math.min(92, Math.max(68, 70 + userTurns.length * 4 + Math.min(10, Math.floor(wordCount / 8))));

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
    levelEstimate: `${settings.level} constante`,
    praise:
      userTurns.length > 0
        ? `Completaste ${userTurns.length} ${userTurns.length === 1 ? 'intervención hablada' : 'intervenciones habladas'} durante ${Math.max(1, Math.round(durationSec / 60))} min. Mantener el hábito en cada trayecto acelera mucho la fluidez.`
        : 'Exploraste la cabina manos libres de RoadTalk. Con tu Gemini API Key obtendrás análisis detallado de cada frase real que digas.',
    summary:
      'Resumen generado localmente para repaso rápido al estacionar. Configura tu Gemini API Key en Ajustes para recibir correcciones personalizadas basadas en tu audio real.',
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
    source: 'local',
  };
}
