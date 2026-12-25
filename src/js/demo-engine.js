import { PACE_OPTIONS } from './config.js';

const DEMO_SCRIPTS = {
  free: [
    "Hey! Welcome to RoadTalk. Keep your eyes on the road and let's warm up. How is your day going so far?",
    "That sounds great! A quick tip: instead of saying 'I am driving to my work', you can say 'I'm heading to work'. What's one thing you're looking forward to today?",
    "Nice phrasing! You sound really confident. If you could take a road trip anywhere this weekend, where would you go?",
    "Awesome choice! Try using the phrase 'I'd love to explore' next time. What kind of music or podcasts do you usually enjoy while driving?",
  ],
  roleplay: [
    "Good morning, thanks for joining the interview today! Tell me briefly about a project you're really proud of.",
    "Impressive! A natural way to highlight impact is saying 'That led to a twenty percent improvement.' What was the hardest challenge on that project?",
    "Well explained! How do you usually collaborate when priorities change suddenly?",
    "Great answer. You kept it clear and structured. Do you have any questions for me about the team?",
  ],
  shadowing: [
    "Welcome to Shadowing mode! Today's first phrase is: 'I'm running a few minutes behind.' Use it when traffic slows you down. Repeat after me: I'm running a few minutes behind.",
    "Nice rhythm! Notice how 'running a' links smoothly. Next phrase: 'Could we circle back to that tomorrow?' Repeat after me: Could we circle back to that tomorrow?",
    "Clean pronunciation! Let's try one more: 'That makes total sense to me.' Repeat after me: That makes total sense to me.",
    "Spot on! Try building your own short sentence using 'circle back' whenever you're ready.",
  ],
  mixed: [
    "Welcome to your guided drive! Warm-up phrase one of three: 'To be honest, it's been a busy week.' Repeat after me: To be honest, it's been a busy week.",
    "Great job! Phrase two: 'I'm trying to get the hang of it.' Repeat after me: I'm trying to get the hang of it.",
    "Awesome! Now let's chat for real: what's something new at work or in life that you're trying to get the hang of lately?",
    "I love that! You used the expression naturally. Keep going—what's been the most rewarding part of it?",
  ],
  interview: [
    "Thanks for taking the time to interview with us today! Based on the role, could you briefly walk me through your most relevant recent experience?",
    "Great example! Un tip rápido: para sonar más impactante puedes decir 'I led the initiative end to end'. Tell me about a tough challenge you solved in that role.",
    "That's very clear. How do you prioritize when deadlines are tight and requirements change at the last minute?",
    "Solid answer! Before we wrap up, what excites you most about this position and what questions do you have for me?",
  ],
};

/**
 * Interactive offline/demo engine so the user can test the full driving UX
 * and post-drive report immediately before pasting their Gemini API key.
 */
export class DemoCoachEngine {
  constructor(settings, callbacks) {
    this.settings = settings;
    this.cb = callbacks;
    this.step = 0;
    this.isRunning = false;
    this.isPaused = false;
    this.isSpeaking = false;
    this.isListening = false;
    this.recognition = null;
    this._pulsePhase = 0;
    this._lastAiText = '';
    this.hasSpeechRec = Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  prepareGesture() {
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
  }

  async start() {
    this.isRunning = true;
    this.isPaused = false;
    if (this.hasSpeechRec) this._initRecognition();
    const lines = DEMO_SCRIPTS[this.settings.mode] || DEMO_SCRIPTS.free;
    const first = lines[0];
    this.step = 1;
    await this._deliverAi(first);
  }

  _initRecognition() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SR();
    rec.lang = 'en-US';
    rec.continuous = false;
    rec.interimResults = true;

    rec.onstart = () => {
      this.isListening = true;
      if (!this.isPaused && !this.isSpeaking) {
        this.cb.onStateChange?.('listening', 'Escuchándote (Demo)...');
      }
    };
    rec.onresult = (event) => {
      let finalText = '';
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const t = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalText += t;
        else interim += t;
      }
      if (interim.trim()) this.cb.onCaption?.('user', interim.trim());
      if (finalText.trim()) {
        this.isListening = false;
        this.sendTextCommand(finalText.trim(), true);
      }
    };
    rec.onerror = () => {
      this.isListening = false;
    };
    rec.onend = () => {
      this.isListening = false;
      if (this.isRunning && !this.isPaused && !this.isSpeaking) {
        setTimeout(() => this._startListening(), 400);
      }
    };
    this.recognition = rec;
  }

  _startListening() {
    if (!this.isRunning || this.isPaused || this.isSpeaking) return;
    if (!this.recognition) {
      this.cb.onStateChange?.('listening', 'Modo Demo listo (habla o escribe)');
      return;
    }
    try {
      this.recognition.start();
    } catch {}
  }

  async _deliverAi(text, rateOverride = null) {
    if (!this.isRunning) return;
    this._lastAiText = text;
    this.cb.onTurn?.('ai', text);
    this.cb.onCaption?.('ai', text);

    if (!('speechSynthesis' in window)) {
      this.cb.onStateChange?.('listening', 'Escuchándote (Demo)...');
      return;
    }

    this.isSpeaking = true;
    this.cb.onStateChange?.('speaking', 'Coach Demo hablando...');
    window.speechSynthesis.cancel();

    await new Promise((resolve) => {
      const utter = new SpeechSynthesisUtterance(text);
      const pace = PACE_OPTIONS.find((p) => p.id === this.settings.pace) || PACE_OPTIONS[1];
      utter.rate = rateOverride || pace.ttsRate;
      utter.lang = /español|significa|puedes decir/i.test(text) ? 'es-ES' : 'en-US';
      const finish = () => {
        this.isSpeaking = false;
        resolve();
        if (this.isRunning && !this.isPaused) {
          this._startListening();
        }
      };
      utter.onend = finish;
      utter.onerror = finish;
      window.speechSynthesis.speak(utter);
    });
  }

  sendTextCommand(text, recordUserTurn = true) {
    if (!this.isRunning) return;
    this.interrupt();
    if (recordUserTurn) {
      this.cb.onTurn?.('user', text);
      this.cb.onCaption?.('user', text);
    }

    const lower = text.toLowerCase();
    if (lower.includes('repeat') && lower.includes('slow')) {
      this._deliverAi(this._lastAiText || 'Let me repeat that slowly for you.', 0.76);
      return;
    }
    if (lower.includes('spanish') || lower.includes('español')) {
      this._deliverAi(
        "En español: te pregunté cómo va tu día o qué frase practicar ahora. Puedes responder corto en inglés, por ejemplo: 'My day is going well, thanks!'",
        0.95
      );
      return;
    }

    const lines = DEMO_SCRIPTS[this.settings.mode] || DEMO_SCRIPTS.free;
    const reply = lines[this.step % lines.length];
    this.step += 1;
    setTimeout(() => this._deliverAi(reply), 450);
  }

  interrupt() {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    this.isSpeaking = false;
  }

  setPaused(paused) {
    this.isPaused = !!paused;
    if (this.isPaused) {
      try {
        this.recognition?.abort();
      } catch {}
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
      this.isSpeaking = false;
      this.cb.onStateChange?.('paused', 'En pausa');
    } else {
      this.cb.onStateChange?.('listening', 'Escuchándote (Demo)...');
      this._startListening();
    }
  }

  getEnergy() {
    this._pulsePhase += 0.11;
    if (this.isSpeaking) {
      return { source: 'ai', level: 0.4 + Math.abs(Math.sin(this._pulsePhase * 1.3)) * 0.42 };
    }
    if (!this.isPaused) {
      return { source: 'user', level: 0.18 + Math.abs(Math.sin(this._pulsePhase * 0.7)) * 0.22 };
    }
    return { source: 'idle', level: 0 };
  }

  stop() {
    this.isRunning = false;
    try {
      this.recognition?.abort();
    } catch {}
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  }
}
