import { PACE_OPTIONS } from './config.js';
import { buildCoachSystemPrompt, buildKickoffPrompt } from './prompts.js';

/**
 * Fallback Standard Engine:
 * Browser Web Speech API (STT + TTS) + Gemini REST generateContent.
 * Works reliably on low bandwidth and avoids Live API quota issues.
 */
export class GeminiStandardEngine {
  constructor(settings, callbacks, initialHistory = []) {
    this.settings = settings;
    this.cb = callbacks;
    this.systemPrompt = buildCoachSystemPrompt(settings);
    this.history = initialHistory.map((m) => ({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: m.text }],
    }));
    this.recognition = null;
    this.isRunning = false;
    this.isPaused = false;
    this.isSpeaking = false;
    this.isBusy = false;
    this.isListening = false;
    this.hasSpeechRec = Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
    this._pulsePhase = 0;
  }

  prepareGesture() {
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
  }

  async start() {
    const apiKey = (this.settings.apiKey || '').trim();
    if (!apiKey) {
      throw new Error('Agrega tu Gemini API Key en Configuración para usar el Modo Estándar.');
    }
    this.isRunning = true;
    this.isPaused = false;

    if (this.hasSpeechRec) {
      this._initRecognition();
    }

    if (this.history.length === 0) {
      await this._askGemini(buildKickoffPrompt(this.settings), false);
    } else {
      this._startListening();
    }
  }

  _initRecognition() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SR();
    rec.lang = 'en-US';
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      this.isListening = true;
      if (!this.isPaused && !this.isSpeaking && !this.isBusy) {
        this.cb.onStateChange?.('listening', 'Escuchándote...');
      }
    };

    rec.onresult = (event) => {
      let interim = '';
      let finalText = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const t = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalText += t;
        } else {
          interim += t;
        }
      }
      if (interim.trim()) {
        this.cb.onCaption?.('user', interim.trim());
      }
      if (finalText.trim()) {
        this.isListening = false;
        this._handleUserUtterance(finalText.trim());
      }
    };

    rec.onerror = (event) => {
      this.isListening = false;
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        this.cb.onError?.(
          'Permiso de micrófono denegado. Actívalo en tu navegador o usa el panel de texto.'
        );
        return;
      }
      if (this.isRunning && !this.isPaused && !this.isSpeaking && !this.isBusy) {
        setTimeout(() => this._startListening(), 450);
      }
    };

    rec.onend = () => {
      this.isListening = false;
      if (this.isRunning && !this.isPaused && !this.isSpeaking && !this.isBusy) {
        setTimeout(() => this._startListening(), 320);
      }
    };

    this.recognition = rec;
  }

  _startListening() {
    if (!this.isRunning || this.isPaused || this.isSpeaking || this.isBusy) return;
    if (!this.recognition) {
      this.cb.onStateChange?.('listening', 'Listo (usa texto o navegador con voz)');
      return;
    }
    try {
      this.recognition.start();
    } catch {
      // Already started
    }
  }

  _stopListening() {
    if (!this.recognition) return;
    try {
      this.recognition.abort();
    } catch {}
    this.isListening = false;
  }

  async _handleUserUtterance(text) {
    if (!this.isRunning || this.isBusy) return;
    this.cb.onTurn?.('user', text);
    this.cb.onCaption?.('user', text);
    await this._askGemini(text, true);
  }

  async _askGemini(promptText, includeInHistory = true) {
    this.isBusy = true;
    this._stopListening();
    this.cb.onStateChange?.('thinking', 'Gemini pensando...');

    const contents = [
      ...this.history,
      { role: 'user', parts: [{ text: promptText }] },
    ];

    try {
      const modelId = this.settings.standardModel.replace(/^models\//, '');
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        modelId
      )}:generateContent?key=${encodeURIComponent(this.settings.apiKey.trim())}`;

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: this.systemPrompt }],
          },
          contents,
          generationConfig: {
            temperature: 0.75,
            maxOutputTokens: 220,
          },
        }),
      });

      if (!res.ok) {
        let detail = `HTTP ${res.status}`;
        try {
          const err = await res.json();
          detail = err?.error?.message || detail;
        } catch {}
        throw new Error(`Error de Gemini (${detail})`);
      }

      const data = await res.json();
      const reply =
        data?.candidates?.[0]?.content?.parts
          ?.map((p) => p.text || '')
          .join(' ')
          .replace(/[*#_`]/g, '')
          .trim() || "Sorry, I didn't catch that. Could you repeat it?";

      if (includeInHistory) {
        this.history.push({ role: 'user', parts: [{ text: promptText }] });
      }
      this.history.push({ role: 'model', parts: [{ text: reply }] });
      if (this.history.length > 26) {
        this.history = this.history.slice(-26);
      }

      this.cb.onTurn?.('ai', reply);
      this.cb.onCaption?.('ai', reply);
      this.isBusy = false;

      await this._speak(reply);
    } catch (err) {
      this.isBusy = false;
      this.cb.onError?.(err.message || 'No se pudo obtener respuesta de Gemini.');
    }
  }

  _speak(text) {
    return new Promise((resolve) => {
      if (!this.isRunning || !('speechSynthesis' in window)) {
        resolve();
        this._startListening();
        return;
      }

      this.isSpeaking = true;
      this.cb.onStateChange?.('speaking', 'Gemini hablando...');
      window.speechSynthesis.cancel();

      const utter = new SpeechSynthesisUtterance(text);
      const pace = PACE_OPTIONS.find((p) => p.id === this.settings.pace) || PACE_OPTIONS[1];
      utter.rate = pace.ttsRate;
      utter.lang = 'en-US';

      const voices = window.speechSynthesis.getVoices();
      const preferred =
        voices.find((v) => v.lang.startsWith('en-US') && /natural|google|samantha|aria/i.test(v.name)) ||
        voices.find((v) => v.lang.startsWith('en'));
      if (preferred) utter.voice = preferred;

      const finish = () => {
        this.isSpeaking = false;
        resolve();
        if (this.isRunning && !this.isPaused) {
          setTimeout(() => this._startListening(), 280);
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
      this._handleUserUtterance(text);
    } else {
      this._askGemini(text, false);
    }
  }

  interrupt() {
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    this.isSpeaking = false;
    if (this.isRunning && !this.isPaused && !this.isBusy) {
      this._startListening();
    }
  }

  setPaused(paused) {
    this.isPaused = !!paused;
    if (this.isPaused) {
      this._stopListening();
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
      this.isSpeaking = false;
      this.cb.onStateChange?.('paused', 'En pausa');
    } else {
      this.cb.onStateChange?.('listening', 'Escuchándote...');
      this._startListening();
    }
  }

  getEnergy() {
    this._pulsePhase += 0.12;
    if (this.isSpeaking) {
      return { source: 'ai', level: 0.42 + Math.abs(Math.sin(this._pulsePhase * 1.4)) * 0.45 };
    }
    if (this.isListening && !this.isPaused) {
      return { source: 'user', level: 0.22 + Math.abs(Math.sin(this._pulsePhase * 0.8)) * 0.26 };
    }
    return { source: 'idle', level: 0 };
  }

  stop() {
    this.isRunning = false;
    this._stopListening();
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
  }
}
