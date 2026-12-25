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
  {
    id: 'interview',
    title: 'Entrevista con Job Description',
    shortTitle: 'Entrevista',
    description: 'Carga o pega la descripción de un puesto y simula la entrevista real en inglés.',
    icon: 'briefcase',
    fullWidth: true,
  },
];

export const INTERVIEW_FOCUS_OPTIONS = [
  {
    id: 'general',
    label: 'Completa',
    prompt: 'Run a balanced realistic interview covering introduction, role fit based on the job description, one behavioral question, and one role-specific challenge.',
  },
  {
    id: 'hr_screening',
    label: 'HR / Screening',
    prompt: 'Act as a Recruiter doing an initial 15-minute phone screening: background overview, motivation for this exact role, key qualifications from the JD, and availability/expectations.',
  },
  {
    id: 'behavioral',
    label: 'Conductual (STAR)',
    prompt: 'Focus on behavioral interview questions tied directly to the responsibilities in the JD, encouraging concise STAR answers (Situation, Task, Action, Result) and probing for impact.',
  },
  {
    id: 'technical',
    label: 'Técnica / Rol',
    prompt: 'Focus on hands-on role-specific and technical scenario questions derived directly from the skills, tools, and responsibilities listed in the job description.',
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
  {
    id: 'brief_tips',
    label: 'Feedback español',
    hint: 'Charla en inglés, pero toda corrección o explicación de errores se da 100% en español.',
  },
  {
    id: 'when_stuck',
    label: 'Parcial (si trabo)',
    hint: 'Charla y correcciones ligeras en inglés; explica en español solo si lo pides o te trabas.',
  },
  {
    id: 'english_only',
    label: '100% inglés',
    hint: 'Inmersión total en inglés; nunca cambia a español.',
  },
];

export const CORRECTION_STYLES = [
  { id: 'gentle_live', label: 'Suaves al hablar', hint: 'Corrige 1 detalle importante por turno sin cortar el ritmo.' },
  { id: 'end_only', label: 'Solo al final', hint: 'No interrumpe por errores; los guarda para el resumen post-manejo.' },
];

export const PACE_OPTIONS = [
  { id: 'slow', label: 'Pausada', ttsRate: 0.84 },
  { id: 'natural', label: 'Natural', ttsRate: 0.98 },
  { id: 'fast', label: 'Nativa', ttsRate: 1.1 },
];

export const NOISE_FILTER_OPTIONS = [
  {
    id: 'off',
    label: 'Apagado',
    hint: 'Sin filtro adicional; ideal para lugares silenciosos.',
    highpassHz: 0,
    lowpassHz: 0,
    gateThreshold: 0,
    hangoverMs: 0,
  },
  {
    id: 'low',
    label: 'Suave',
    hint: 'Reduce zumbidos suaves y ruido de fondo ligero.',
    highpassHz: 85,
    lowpassHz: 0,
    gateThreshold: 0.008,
    hangoverMs: 520,
  },
  {
    id: 'medium',
    label: 'Medio',
    hint: 'Recomendado para manejo en ciudad: filtra motor y tránsito.',
    highpassHz: 140,
    lowpassHz: 6500,
    gateThreshold: 0.018,
    hangoverMs: 480,
  },
  {
    id: 'high',
    label: 'Alto',
    hint: 'Filtro fuerte para autopista, viento o cabina muy ruidosa.',
    highpassHz: 220,
    lowpassHz: 4200,
    gateThreshold: 0.035,
    hangoverMs: 420,
  },
];

export const VOICE_SENSITIVITY_OPTIONS = [
  {
    id: 'high',
    label: 'Alta',
    hint: 'Capta voz suave y pausas largas sin cortar; ideal con auriculares o silencio.',
    thresholdMultiplier: 0.65,
    hangoverOffsetMs: 140,
  },
  {
    id: 'balanced',
    label: 'Equilibrada',
    hint: 'Balance natural entre sensibilidad de voz y rechazo de ruido.',
    thresholdMultiplier: 1,
    hangoverOffsetMs: 0,
  },
  {
    id: 'low',
    label: 'Baja',
    hint: 'Ignora ruidos y voces lejanas; requiere hablar más claro y cerca.',
    thresholdMultiplier: 1.45,
    hangoverOffsetMs: -80,
  },
];

export const AUDIO_PRESETS = [
  {
    id: 'headphones',
    label: 'Auriculares',
    hint: 'Silencio o auriculares: puedes interrumpir libremente con voz suave y baja filtración.',
    values: {
      noiseFilterLevel: 'low',
      voiceSensitivity: 'high',
      echoCancellation: true,
      carSpeakerMode: false,
    },
  },
  {
    id: 'car_city',
    label: 'Auto ciudad',
    hint: 'Recomendado en ciudad: filtro medio de motor, protección anti-eco y sensibilidad equilibrada.',
    values: {
      noiseFilterLevel: 'medium',
      voiceSensitivity: 'balanced',
      echoCancellation: true,
      carSpeakerMode: true,
    },
  },
  {
    id: 'car_highway',
    label: 'Auto ruta',
    hint: 'Autopista, viento o cabina ruidosa: filtro alto y detección enfocada en tu voz.',
    values: {
      noiseFilterLevel: 'high',
      voiceSensitivity: 'low',
      echoCancellation: true,
      carSpeakerMode: true,
    },
  },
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
  interviewRoleTitle: '',
  interviewJobDescription: '',
  interviewFocus: 'general', // 'general' | 'hr_screening' | 'behavioral' | 'technical'
  spanishHelp: 'brief_tips',
  correctionStyle: 'gentle_live',
  pace: 'natural',
  audioPreset: 'car_city', // 'headphones' | 'car_city' | 'car_highway' | 'custom'
  noiseFilterLevel: 'medium', // 'off' | 'low' | 'medium' | 'high'
  voiceSensitivity: 'balanced', // 'high' | 'balanced' | 'low'
  echoCancellation: true,
  calibratedGateThreshold: null, // optional custom RMS threshold measured by calibration wizard
  carSpeakerMode: true, // Half-duplex echo protection for Bluetooth car audio
  autoFallbackToStandard: true,
  hideSubtitlesWhileDriving: false,
  theme: 'dark',
  discoveredLiveModels: [],
  discoveredStandardModels: [],
};
