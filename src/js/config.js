export const PRACTICE_MODES = [
  {
    id: 'free',
    title: 'Conversación libre',
    shortTitle: 'Libre',
    description: 'Charla fluida sobre tu día o intereses con correcciones naturales.',
    icon: 'mic',
  },
  {
    id: 'roleplay',
    title: 'Roleplay real',
    shortTitle: 'Roleplay',
    description: 'Simula entrevistas, viajes, reuniones o situaciones cotidianas.',
    icon: 'compass',
  },
  {
    id: 'shadowing',
    title: 'Vocabulario y shadowing',
    shortTitle: 'Shadowing',
    description: 'Escucha frases clave, repítelas en voz alta y afina pronunciación.',
    icon: 'repeat',
  },
  {
    id: 'mixed',
    title: 'Sesión guiada mixta',
    shortTitle: 'Mixta',
    description: 'Calentamiento de 3 frases útiles y luego conversación aplicada.',
    icon: 'layers',
  },
];

export const CEFR_LEVELS = [
  { id: 'A1', label: 'A1', name: 'Inicial', hint: 'Frases cortas, vocabulario básico y ritmo pausado.' },
  { id: 'A2', label: 'A2', name: 'Básico', hint: 'Situaciones diarias con apoyo claro en español si te trabas.' },
  { id: 'B1', label: 'B1', name: 'Intermedio', hint: 'Conversación práctica con correcciones suaves.' },
  { id: 'B2', label: 'B2', name: 'Intermedio+', hint: 'Debate fluido, phrasal verbs y matices naturales.' },
  { id: 'C1', label: 'C1', name: 'Avanzado', hint: 'Inglés natural, modismos y precisión profesional.' },
  { id: 'C2', label: 'C2', name: 'Nativo', hint: 'Ritmo nativo, sutilezas culturales y reto exigente.' },
];

export const ROLEPLAY_SCENARIOS = [
  {
    id: 'job_interview',
    label: 'Entrevista laboral',
    role: 'Hiring Manager for a tech/business role',
    setting: 'A friendly but realistic job interview covering experience, strengths, and a behavioral question.',
  },
  {
    id: 'airport_travel',
    label: 'Aeropuerto y migración',
    role: 'Airport agent & customs officer',
    setting: 'Checking in, handling a tight connection, and answering immigration questions calmly.',
  },
  {
    id: 'work_meeting',
    label: 'Reunión de trabajo',
    role: 'Product teammate in a weekly standup',
    setting: 'Discussing weekly progress, blockers, deadlines, and proposing next steps.',
  },
  {
    id: 'restaurant',
    label: 'Restaurante y café',
    role: 'Warm waiter at a modern bistro',
    setting: 'Ordering food, asking about ingredients, requesting changes, and asking for the check.',
  },
  {
    id: 'hotel_checkin',
    label: 'Check-in de hotel',
    role: 'Hotel front-desk receptionist',
    setting: 'Checking in, asking about amenities, late checkout, and solving a small room issue.',
  },
  {
    id: 'small_talk',
    label: 'Charla con nuevos amigos',
    role: 'Friendly local you met at a coffee shop or networking event',
    setting: 'Casual conversation about travel, hobbies, work, movies, and weekend plans.',
  },
  {
    id: 'custom',
    label: 'Escenario propio',
    role: 'Adaptive roleplay partner',
    setting: '',
  },
];

export const SHADOWING_TOPICS = [
  { id: 'daily', label: 'Frases cotidianas' },
  { id: 'phrasal', label: 'Phrasal verbs clave' },
  { id: 'business', label: 'Inglés de negocios' },
  { id: 'travel', label: 'Viajes y aeropuertos' },
  { id: 'native', label: 'Expresiones nativas' },
];

export const SPANISH_HELP_OPTIONS = [
  { id: 'when_stuck', label: 'Si me trabo', hint: 'Habla inglés; explica los errores en español y te ayuda si te trabas.' },
  { id: 'brief_tips', label: 'Tips breves', hint: 'Conversación en inglés con todas las correcciones y tips breves en español.' },
  { id: 'english_only', label: '100% inglés', hint: 'Inmersión total en inglés; solo simplifica si no entiendes.' },
];

export const CORRECTION_STYLES = [
  { id: 'gentle_live', label: 'Suaves al hablar', hint: 'Corrige 1 detalle importante con naturalidad sin cortar el ritmo.' },
  { id: 'end_only', label: 'Solo al final', hint: 'No interrumpe por errores; los guarda para el resumen post-manejo.' },
];

export const PACE_OPTIONS = [
  { id: 'slow', label: 'Pausada', ttsRate: 0.84 },
  { id: 'natural', label: 'Natural', ttsRate: 0.98 },
  { id: 'fast', label: 'Nativa', ttsRate: 1.1 },
];

export const ENGINE_OPTIONS = [
  {
    id: 'live',
    label: 'Gemini Live',
    sublabel: 'Audio nativo en tiempo real',
  },
  {
    id: 'standard',
    label: 'Modo estándar',
    sublabel: 'Voz del navegador + Gemini REST',
  },
  {
    id: 'demo',
    label: 'Demo sin clave',
    sublabel: 'Prueba la interfaz al instante',
  },
];

export const GEMINI_VOICES = [
  { id: 'Aoede', label: 'Aoede — Cálida y clara' },
  { id: 'Puck', label: 'Puck — Dinámica y cercana' },
  { id: 'Kore', label: 'Kore — Serena y precisa' },
  { id: 'Charon', label: 'Charon — Grave y pausada' },
  { id: 'Fenrir', label: 'Fenrir — Enérgica y directa' },
  { id: 'Zephyr', label: 'Zephyr — Ligera y amigable' },
];

export const DEFAULT_LIVE_MODELS = [
  'gemini-2.5-flash-native-audio-preview-12-2025',
  'gemini-3.1-flash-live-preview',
  'gemini-2.5-flash-native-audio-preview-09-2025',
  'gemini-2.5-flash-native-audio-latest',
];

export const DEFAULT_STANDARD_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
];

export const DEFAULT_SETTINGS = {
  apiKey: '',
  engine: 'live', // 'live' | 'standard' | 'demo'
  liveModel: DEFAULT_LIVE_MODELS[0],
  standardModel: DEFAULT_STANDARD_MODELS[0],
  voiceName: 'Aoede',
  mode: 'free',
  level: 'B1',
  scenario: 'job_interview',
  customScenario: '',
  shadowingTopic: 'daily',
  freeTopic: '',
  spanishHelp: 'brief_tips',
  correctionStyle: 'gentle_live',
  pace: 'natural',
  carSpeakerMode: true, // Half-duplex echo protection for Bluetooth car audio
  autoFallbackToStandard: true,
  hideSubtitlesWhileDriving: false,
  theme: 'dark',
  discoveredLiveModels: [],
  discoveredStandardModels: [],
};
