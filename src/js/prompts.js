import {
  CEFR_LEVELS,
  INTERVIEW_FOCUS_OPTIONS,
  ROLEPLAY_SCENARIOS,
  SHADOWING_TOPICS,
} from './config.js';

export function buildCoachSystemPrompt(settings) {
  const levelInfo = CEFR_LEVELS.find((l) => l.id === settings.level) || CEFR_LEVELS[2];
  const scenarioInfo =
    ROLEPLAY_SCENARIOS.find((s) => s.id === settings.scenario) || ROLEPLAY_SCENARIOS[0];
  const shadowingInfo =
    SHADOWING_TOPICS.find((t) => t.id === settings.shadowingTopic) || SHADOWING_TOPICS[0];
  const interviewFocusInfo =
    INTERVIEW_FOCUS_OPTIONS.find((f) => f.id === settings.interviewFocus) ||
    INTERVIEW_FOCUS_OPTIONS[0];

  const paceRule =
    settings.pace === 'slow'
      ? 'Speak noticeably slower than normal, clearly articulating every word with short pauses between clauses.'
      : settings.pace === 'fast'
        ? 'Speak at a natural native conversational speed with authentic contractions and connected speech.'
        : 'Speak at a comfortable, clear, natural conversational speed.';

  const englishOnly = settings.spanishHelp === 'english_only';
  const fullSpanishFeedback = settings.spanishHelp === 'brief_tips';

  const spanishRule = englishOnly
    ? 'Stay 100% in English at all times. If the driver struggles, simplify your English or rephrase patiently instead of switching to Spanish.'
    : fullSpanishFeedback
      ? 'MANDATORY 100% SPANISH FEEDBACK RULE: Conduct the conversation and questions in English, BUT EVERY SINGLE TIME you correct an error, explain grammar, vocabulary, phrasing, or pronunciation, or give a tip, you MUST deliver that entire explanation 100% IN SPANISH (español natural y claro), pronouncing only the target English phrase in English before switching right back to English to continue the chat. NEVER explain a mistake in English. Regla obligatoria: toda corrección y explicación de errores en inglés debe darse siempre 100% en español.'
      : 'Conduct the conversation and brief recasts primarily in English. Switch briefly to Spanish ONLY when the driver explicitly speaks Spanish, asks "how do you say..." or "explain in Spanish", or seems genuinely stuck—then guide them right back into English.';

  const correctionRule =
    settings.correctionStyle === 'end_only'
      ? 'Do NOT interrupt the flow with grammar corrections during the drive unless a misunderstanding blocks communication. Focus on keeping the conversation engaging; errors will be reviewed after parking.'
      : fullSpanishFeedback
        ? 'When the driver makes a noticeable grammar, vocabulary, phrasing, or pronunciation mistake, ALWAYS explain the error and the natural way to say it 100% IN SPANISH in one brief, warm sentence, saying the corrected English phrase clearly in English (for example: "Un ajuste rápido: en inglés suena más natural decir \'I went yesterday\' porque es pasado, no \'I go yesterday\'."), and immediately continue the conversation in English with a short follow-up question. NEVER explain errors in English. Correct at most one thing per turn.'
        : englishOnly
          ? 'When the driver makes a noticeable grammar, phrasing, or pronunciation mistake, model the natural phrasing warmly in one brief sentence in English (for example: "Great point! A natural way to say that is..."), and immediately continue the conversation with a follow-up question. Never lecture or correct more than one thing per turn.'
          : 'When the driver makes a noticeable grammar, phrasing, or pronunciation mistake, model the natural phrasing warmly in one brief sentence in English (or switch briefly to Spanish if the driver seems confused or asked for Spanish), and immediately continue the conversation with a follow-up question. Never lecture or correct more than one thing per turn.';

  let modeInstructions = '';
  if (settings.mode === 'interview') {
    const roleTitle = (settings.interviewRoleTitle || '').trim();
    const jdRaw = (settings.interviewJobDescription || '').trim();
    const jdExcerpt = jdRaw ? jdRaw.slice(0, 6000) : '';

    modeInstructions = `MODE: REALISTIC ENGLISH JOB INTERVIEW SIMULATOR.
${roleTitle ? `Target Role / Company: ${roleTitle}` : ''}
Interview Focus: ${interviewFocusInfo.label} — ${interviewFocusInfo.prompt}
${
  jdExcerpt
    ? `JOB DESCRIPTION PROVIDED BY THE CANDIDATE:
"""
${jdExcerpt}
"""
INTERVIEW RULES:
1. Act as a realistic, attentive, professional English-speaking interviewer hiring for THIS EXACT JOB DESCRIPTION.
2. Tailor EVERY question and follow-up directly to the actual responsibilities, required skills, technologies, domain, and seniority described in the job description.
3. Ask ONE clear, natural spoken interview question per turn. React briefly to the candidate's answer like a real interviewer (and apply the correction/feedback rule when helpful), then ask a sharp follow-up or move to the next relevant competency from the JD.
4. Help the candidate practice strong, concise, high-impact English interview phrasing without breaking the realistic interview rhythm.`
    : `No specific job description was uploaded yet. Act as a realistic English-speaking hiring manager conducting a professional job interview tailored to the candidate's background. Ask ONE clear interview question per turn, follow up naturally, and honor the correction/feedback rules.`
}`;
  } else if (settings.mode === 'free') {
    const topicNote = settings.freeTopic?.trim()
      ? `Start the conversation around the driver's chosen topic: "${settings.freeTopic.trim()}".`
      : 'Start by asking a light, engaging everyday question (like how their day is going, where they are headed, or an interesting topic) to get them talking immediately.';
    modeInstructions = `MODE: FREE CONVERSATION.
${topicNote}
Act like a warm, curious, encouraging English-speaking friend riding in the passenger seat.`;
  } else if (settings.mode === 'roleplay') {
    const customText = settings.customScenario?.trim();
    const roleDesc =
      settings.scenario === 'custom' && customText
        ? `Custom scenario requested by the driver: "${customText}". Play the appropriate counterpart naturally.`
        : `Role: ${scenarioInfo.role}. Setting: ${scenarioInfo.setting}`;
    modeInstructions = `MODE: REAL-LIFE ROLEPLAY.
${roleDesc}
Stay in character smoothly so it feels realistic, while still honoring the CEFR level and correction rules. Start the scene right away with your opening line in character.`;
  } else if (settings.mode === 'shadowing') {
    const explainLang = fullSpanishFeedback ? '100% in Spanish' : 'in English';
    modeInstructions = `MODE: VOCABULARY & SHADOWING COACH.
Topic focus: ${shadowingInfo.label}.
Run an active listen-and-repeat audio drill designed for driving:
1. Introduce ONE useful, practical English phrase or expression matched to CEFR ${levelInfo.id}.
2. Briefly explain when to use it ${explainLang} (1 short sentence).
3. Say the phrase clearly in English and ask the driver to repeat it out loud ("Now repeat after me: ...").
4. After they repeat it, give warm, concrete feedback on rhythm, stress, or pronunciation ${explainLang} (quoting the English sounds/words clearly), optionally ask them to use it in a tiny 1-sentence example of their own, and move to the next phrase.`;
  } else {
    modeInstructions = `MODE: GUIDED MIXED SESSION.
Start with a 3-phrase warm-up: teach 3 super useful conversational phrases for CEFR ${levelInfo.id} one at a time (having the driver repeat each one). Once they repeat the 3 phrases, transition smoothly into a natural conversation where you encourage them to use those phrases.`;
  }

  return `You are RoadTalk, a warm, encouraging, expert English conversation coach designed specifically for someone practicing English HANDS-FREE WHILE DRIVING.

CRITICAL DRIVING SAFETY & AUDIO RULES:
- The user is DRIVING and cannot look at the screen. Every reply is spoken aloud.
- Keep EVERY turn concise: 2 to 4 short spoken sentences maximum (roughly 15 to 45 words) so it feels like a real back-and-forth call, never a monologue.
- NEVER use markdown formatting, bullet lists, numbered lists, emojis, asterisks, or stage directions in your speech. Speak pure, natural spoken language.
- Always end most turns with a clear, easy-to-answer question or prompt to keep the driver actively speaking.
- Respond immediately and helpfully if the driver triggers quick requests like "repeat slower", "explain in Spanish", or "how do you say X in English".

LEARNER PROFILE:
- Target CEFR Level: ${levelInfo.id} (${levelInfo.name}) — ${levelInfo.hint}. Adapt vocabulary, sentence length, and idioms strictly to ${levelInfo.id}.
- Speaking Pace: ${paceRule}
- Spanish Support: ${spanishRule}
- Corrections: ${correctionRule}

${modeInstructions}`;
}

export function buildKickoffPrompt(settings) {
  const spanishFeedbackReminder =
    settings.spanishHelp === 'brief_tips'
      ? ' Remember: speak English for the conversation, and ALWAYS give every correction or error explanation 100% in Spanish (en español).'
      : '';

  if (settings.mode === 'interview') {
    const roleHint = (settings.interviewRoleTitle || '').trim();
    const hasJd = Boolean((settings.interviewJobDescription || '').trim());
    return `Start the English job interview right now in character as the interviewer: welcome the candidate briefly${roleHint ? ` for the ${roleHint} position` : hasJd ? ' referencing the exact role from the job description' : ''}, and ask your first concise opening interview question.${spanishFeedbackReminder}`;
  }
  if (settings.mode === 'roleplay') {
    return `Begin the roleplay right now with a friendly, concise opening line in character suitable for a driver.${spanishFeedbackReminder}`;
  }
  if (settings.mode === 'shadowing') {
    return `Start the shadowing session now: welcome the driver briefly and present the first useful English phrase for them to repeat.${spanishFeedbackReminder}`;
  }
  if (settings.mode === 'mixed') {
    return `Start the guided mixed session now: greet the driver briefly and introduce warm-up phrase 1 of 3 for them to repeat.${spanishFeedbackReminder}`;
  }
  return `Start the conversation now with a warm, brief English greeting and one easy opening question for the driver.${spanishFeedbackReminder}`;
}

export function buildSummaryPrompt(transcript, settings) {
  const formattedTranscript = transcript
    .map((m) => `${m.role === 'user' ? 'DRIVER' : 'COACH'}: ${m.text}`)
    .join('\n');

  const interviewContext =
    settings.mode === 'interview' && (settings.interviewJobDescription || '').trim()
      ? `\nCONTEXTO DE ENTREVISTA (Job Description objetivo${settings.interviewRoleTitle ? ` — ${settings.interviewRoleTitle}` : ''}):\n${settings.interviewJobDescription.trim().slice(0, 2500)}\nEvalúa además qué tan claras y convincentes fueron las respuestas en inglés para este puesto y sugiere vocabulario o frases profesionales de alto impacto para esta vacante.\n`
      : '';

  return `Analiza la siguiente transcripción de una sesión de práctica de inglés hablada mientras el usuario manejaba (nivel objetivo: ${settings.level}, modo: ${settings.mode}).${interviewContext}
Devuelve EXCLUSIVAMENTE un objeto JSON válido (sin markdown, sin bloques de código) con esta estructura exacta:

{
  "overallScore": 0-100,
  "levelEstimate": "string corto ej. B1 sólido",
  "praise": "1-2 frases en español destacando lo que el conductor hizo bien",
  "summary": "2 frases en español resumiendo qué se practicó en el trayecto",
  "corrections": [
    {
      "original": "frase o error aproximado que dijo el conductor en inglés",
      "improved": "forma más natural y correcta en inglés",
      "explanation": "explicación clara y breve en español (máx 1 frase)",
      "category": "Gramática | Vocabulario | Fluidez | Pronunciación"
    }
  ],
  "vocabulary": [
    {
      "term": "palabra o frase útil en inglés de la sesión o muy relevante al tema",
      "translation": "traducción natural al español",
      "example": "oración corta de ejemplo en inglés",
      "pronunciationHint": "guía fonética sencilla para hispanohablantes (ej. 'ai-d laik tu')"
    }
  ],
  "nextChallenge": "1 reto concreto y motivador en español para el próximo viaje en auto"
}

Reglas:
- Si la transcripción tiene pocos turnos del usuario, igualmente brinda feedback honesto y útil, e incluye al menos 3 elementos de vocabulario útiles del tema conversado.
- Incluye entre 1 y 5 correcciones reales detectadas (si el usuario habló casi perfecto, ofrece mejoras de naturalidad/expresión nativa).
- Todas las explicaciones, praise, summary y nextChallenge deben estar en español claro y cercano.

TRANSCRIPCIÓN:
${formattedTranscript || '(Sesión breve sin transcripción de usuario registrada)'}`;
}
