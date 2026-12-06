import { AudioEngine, arrayBufferToBase64 } from './audio-engine.js';
import { buildCoachSystemPrompt, buildKickoffPrompt } from './prompts.js';

const LIVE_WS_BASE =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

/**
 * Gemini Live API bidirectional real-time audio session.
 */
export class GeminiLiveEngine {
  constructor(settings, callbacks) {
    this.settings = settings;
    this.cb = callbacks;
    this.audio = new AudioEngine();
    this.ws = null;
    this.isConnected = false;
    this.isSetupDone = false;
    this.isPaused = false;
    this.currentUserText = '';
    this.currentAiText = '';
    this._closingIntentionally = false;
    this._setupTimeout = null;
  }

  prepareGesture() {
    this.audio.unlockAudioContexts();
  }

  async start() {
    const apiKey = (this.settings.apiKey || '').trim();
    if (!apiKey) {
      throw new Error('Necesitas agregar tu Gemini API Key en Configuración para usar Gemini Live.');
    }

    this._closingIntentionally = false;
    this.cb.onStateChange?.('connecting', 'Conectando con Gemini Live...');

    // Start mic capture first so permission issues surface immediately
    await this.audio.startCapture((pcmBuffer) => {
      if (!this.isSetupDone || this.isPaused || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
        return;
      }
      // In Car Speaker Mode (half-duplex), avoid sending speaker echo while AI talks
      if (this.settings.carSpeakerMode && this.audio.isPlayingOutput()) {
        return;
      }
      this._sendJson({
        realtimeInput: {
          audio: {
            mimeType: 'audio/pcm;rate=16000',
            data: arrayBufferToBase64(pcmBuffer),
          },
        },
      });
    });

    this.audio.onPlaybackStateChange = (playing) => {
      if (this.isPaused) return;
      if (playing) {
        this.cb.onStateChange?.('speaking', 'Gemini hablando...');
      } else if (this.isSetupDone) {
        this.cb.onStateChange?.('listening', 'Escuchándote...');
      }
    };

    const wsUrl = `${LIVE_WS_BASE}?key=${encodeURIComponent(apiKey)}`;

    await new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      this._setupTimeout = setTimeout(() => {
        if (!this.isSetupDone) {
          ws.close();
          reject(new Error('Tiempo agotado al conectar con Gemini Live API.'));
        }
      }, 12000);

      ws.onopen = () => {
        this.isConnected = true;
        const modelName = this.settings.liveModel.startsWith('models/')
          ? this.settings.liveModel
          : `models/${this.settings.liveModel}`;

        this._sendJson({
          setup: {
            model: modelName,
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: this.settings.voiceName || 'Aoede',
                  },
                },
              },
            },
            systemInstruction: {
              parts: [{ text: buildCoachSystemPrompt(this.settings) }],
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
          },
        });
      };

      ws.onmessage = async (event) => {
        try {
          const text = event.data instanceof Blob ? await event.data.text() : event.data;
          const msg = JSON.parse(text);
          if (msg.setupComplete && !this.isSetupDone) {
            this.isSetupDone = true;
            clearTimeout(this._setupTimeout);
            this.cb.onStateChange?.('thinking', 'Iniciando sesión...');
            // Kick off the coach greeting immediately
            this.sendTextCommand(buildKickoffPrompt(this.settings), false);
            resolve();
            return;
          }
          this._handleServerMessage(msg);
        } catch (err) {
          console.warn('Error procesando mensaje Live API:', err);
        }
      };

      ws.onerror = () => {
        clearTimeout(this._setupTimeout);
        if (!this.isSetupDone) {
          reject(new Error('No se pudo abrir la conexión WebSocket con Gemini Live.'));
        }
      };

      ws.onclose = (ev) => {
        clearTimeout(this._setupTimeout);
        this.isConnected = false;
        const wasSetup = this.isSetupDone;
        this.isSetupDone = false;

        if (!wasSetup && !this._closingIntentionally) {
          const reason = ev.reason || `código ${ev.code}`;
          reject(
            new Error(
              `Gemini Live cerró la conexión (${reason}). Verifica tu API Key o prueba otro modelo Live en Configuración.`
            )
          );
          return;
        }

        if (!this._closingIntentionally) {
          this.audio.stop();
          const reason = ev.reason ? ` (${ev.reason})` : ` (código ${ev.code})`;
          this.cb.onError?.(
            `La sesión Gemini Live se desconectó${reason}. Puedes cambiar al Modo Estándar sin perder la conversación.`,
            { canFallback: true }
          );
        }
      };
    });
  }

  _handleServerMessage(msg) {
    const sc = msg.serverContent;
    if (!sc) return;

    if (sc.interrupted) {
      this.audio.flushPlayback();
      this._commitAiDraft();
      if (!this.isPaused) {
        this.cb.onStateChange?.('listening', 'Escuchándote...');
      }
    }

    if (sc.inputTranscription?.text) {
      const piece = sc.inputTranscription.text;
      this.currentUserText = this._mergeTranscript(this.currentUserText, piece);
      this.cb.onCaption?.('user', this.currentUserText);
    }

    if (sc.outputTranscription?.text) {
      // User turn finished if AI started speaking
      this._commitUserDraft();
      const piece = sc.outputTranscription.text;
      this.currentAiText = this._mergeTranscript(this.currentAiText, piece);
      this.cb.onCaption?.('ai', this.currentAiText);
    }

    if (sc.modelTurn?.parts) {
      this._commitUserDraft();
      for (const part of sc.modelTurn.parts) {
        if (part.inlineData?.data && part.inlineData?.mimeType?.includes('audio/pcm')) {
          this.audio.enqueuePcm24kBase64(part.inlineData.data);
        } else if (part.text && !sc.outputTranscription?.text) {
          this.currentAiText = this._mergeTranscript(this.currentAiText, part.text);
          this.cb.onCaption?.('ai', this.currentAiText);
        }
      }
    }

    if (sc.turnComplete) {
      this._commitUserDraft();
      this._commitAiDraft();
      if (!this.audio.isPlayingOutput() && !this.isPaused) {
        this.cb.onStateChange?.('listening', 'Escuchándote...');
      }
    }
  }

  _mergeTranscript(existing, incoming) {
    if (!incoming) return existing;
    if (!existing) return incoming.trimStart();
    // Avoid doubling whitespace while handling chunked subwords cleanly
    if (/^[,.;:!?']/.test(incoming) || existing.endsWith(' ') || incoming.startsWith(' ')) {
      return existing + incoming;
    }
    return existing + incoming;
  }

  _commitUserDraft() {
    const clean = this.currentUserText.trim();
    if (clean) {
      this.cb.onTurn?.('user', clean);
      this.currentUserText = '';
    }
  }

  _commitAiDraft() {
    const clean = this.currentAiText.trim();
    if (clean) {
      this.cb.onTurn?.('ai', clean);
      this.currentAiText = '';
    }
  }

  sendTextCommand(text, recordUserTurn = true) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.isSetupDone) return;
    this.audio.flushPlayback();
    this._commitAiDraft();
    if (recordUserTurn) {
      this.cb.onTurn?.('user', text);
      this.cb.onCaption?.('user', text);
    }
    this.cb.onStateChange?.('thinking', 'Gemini respondiendo...');
    this._sendJson({
      clientContent: {
        turns: [
          {
            role: 'user',
            parts: [{ text }],
          },
        ],
        turnComplete: true,
      },
    });
  }

  interrupt() {
    this.audio.flushPlayback();
    this._commitAiDraft();
    if (!this.isPaused) {
      this.cb.onStateChange?.('listening', 'Escuchándote...');
    }
  }

  setPaused(paused) {
    this.isPaused = !!paused;
    this.audio.setMuted(this.isPaused);
    if (this.isPaused) {
      this.audio.flushPlayback();
      this.cb.onStateChange?.('paused', 'En pausa');
    } else {
      this.cb.onStateChange?.('listening', 'Escuchándote...');
    }
  }

  getEnergy() {
    if (this.audio.isPlayingOutput()) {
      return { source: 'ai', level: Math.min(1, this.audio.getOutputRms() * 3.4) };
    }
    if (!this.isPaused) {
      return { source: 'user', level: Math.min(1, this.audio.getInputRms() * 4.2) };
    }
    return { source: 'idle', level: 0 };
  }

  _sendJson(obj) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj));
    }
  }

  stop() {
    this._closingIntentionally = true;
    clearTimeout(this._setupTimeout);
    this._commitUserDraft();
    this._commitAiDraft();
    this.audio.stop();
    if (this.ws) {
      try {
        this.ws.close(1000, 'Session ended by driver');
      } catch {}
      this.ws = null;
    }
    this.isConnected = false;
    this.isSetupDone = false;
  }
}
