import {
  PRACTICE_MODES,
  INTERVIEW_FOCUS_OPTIONS,
  CEFR_LEVELS,
  ROLEPLAY_SCENARIOS,
  SHADOWING_TOPICS,
  SPANISH_HELP_OPTIONS,
  CORRECTION_STYLES,
  PACE_OPTIONS,
  NOISE_FILTER_OPTIONS,
  VOICE_SENSITIVITY_OPTIONS,
  AUDIO_PRESETS,
  ENGINE_OPTIONS,
  GEMINI_VOICES,
  DEFAULT_LIVE_MODELS,
  DEFAULT_STANDARD_MODELS,
} from './config.js';
import {
  loadSettings,
  saveSettings,
  loadTrips,
  saveTrip,
  deleteTrip,
  loadVocab,
  toggleVocabItem,
  isVocabSaved,
  computeStats,
} from './storage.js';
import {
  WakeLockManager,
  setupMediaSession,
  clearMediaSession,
  speakEnglishSample,
  testAndDiscoverGeminiModels,
  formatDuration,
  formatTripDate,
  exportTripAsMarkdown,
  extractJobDescriptionFromFile,
} from './drive-utils.js';
import { measureAmbientNoise } from './audio-engine.js';
import { GeminiLiveEngine } from './gemini-live.js';
import { GeminiStandardEngine } from './gemini-standard.js';
import { DemoCoachEngine } from './demo-engine.js';
import { generatePostDriveReport } from './summary-generator.js';
import { CockpitVisualizer } from './visualizer.js';
import { ICONS } from './icons.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export class RoadTalkApp {
  constructor(root) {
    this.root = root;
    this.settings = loadSettings();
    this.trips = loadTrips();
    this.vocab = loadVocab();

    this.view = 'setup'; // 'setup' | 'history' | 'drive' | 'summary'
    this.historyTab = 'trips'; // 'trips' | 'vocab'
    this.settingsOpen = false;
    this.settingsTestState = null; // { status: 'loading'|'ok'|'err', message }
    this.jdUploadState = null; // { status: 'loading'|'ok'|'err', message }
    this.calibrationOpen = false;
    this.calibrationState = {
      status: 'idle', // 'idle' | 'measuring' | 'done' | 'error'
      progress: 0,
      liveRms: 0,
      result: null,
      error: '',
    };

    // Active drive session state
    this.engine = null;
    this.activeEngineType = 'live';
    this.visualizer = null;
    this.wakeLock = new WakeLockManager();
    this.wakeLockActive = false;
    this.driveTimer = null;
    this.driveStartMs = 0;
    this.driveElapsedSec = 0;
    this.driveState = 'idle'; // connecting | listening | speaking | thinking | paused
    this.driveStateLabel = 'Preparando...';
    this.driveCaption = { role: 'ai', text: 'Conectando con tu coach de inglés...' };
    this.driveError = null;
    this.driveCanFallback = false;
    this.parkedDrawerOpen = false;
    this.transcript = [];

    // Summary view state
    this.summaryLoading = false;
    this.activeTrip = null;

    // PWA install prompt
    this.deferredInstallPrompt = null;

    this._applyTheme();
    this._readUrlShortcut();
    this._bindInstallPrompt();
  }

  _applyTheme() {
    document.documentElement.setAttribute('data-theme', this.settings.theme || 'dark');
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', this.settings.theme === 'light' ? '#f3f2ed' : '#0e1113');
    }
  }

  _readUrlShortcut() {
    const params = new URLSearchParams(window.location.search);
    const mode = params.get('mode');
    if (mode && PRACTICE_MODES.some((m) => m.id === mode)) {
      this.settings.mode = mode;
      saveSettings(this.settings);
    }
  }

  _bindInstallPrompt() {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredInstallPrompt = e;
      if (this.view !== 'drive') this.render();
    });
  }

  applyAudioPreset(presetId, calibratedGateThreshold = null) {
    const preset = AUDIO_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    this.settings = {
      ...this.settings,
      audioPreset: preset.id,
      ...preset.values,
      calibratedGateThreshold,
    };
    saveSettings(this.settings);
    if (this.engine?.audio?.updateAudioConfig) {
      this.engine.audio.updateAudioConfig({
        noiseFilterLevel: this.settings.noiseFilterLevel,
        voiceSensitivity: this.settings.voiceSensitivity,
        calibratedGateThreshold: this.settings.calibratedGateThreshold,
      });
    }
    this.render();
  }

  updateSetting(key, value, rerender = true) {
    const patch = { [key]: value };
    const manualAudioKeys = [
      'noiseFilterLevel',
      'voiceSensitivity',
      'echoCancellation',
      'carSpeakerMode',
    ];
    if (manualAudioKeys.includes(key)) {
      patch.audioPreset = 'custom';
      if (key === 'noiseFilterLevel' || key === 'voiceSensitivity') {
        patch.calibratedGateThreshold = null;
      }
    }
    this.settings = { ...this.settings, ...patch };
    saveSettings(this.settings);
    if (key === 'theme') this._applyTheme();
    if (
      (key === 'noiseFilterLevel' || key === 'voiceSensitivity') &&
      this.engine?.audio?.updateAudioConfig
    ) {
      this.engine.audio.updateAudioConfig({
        noiseFilterLevel: this.settings.noiseFilterLevel,
        voiceSensitivity: this.settings.voiceSensitivity,
        calibratedGateThreshold: this.settings.calibratedGateThreshold,
      });
    }
    if (rerender) this.render();
  }

  openCalibrationWizard() {
    this.settingsOpen = false;
    this.calibrationOpen = true;
    this.calibrationState = {
      status: 'idle',
      progress: 0,
      liveRms: 0,
      result: null,
      error: '',
    };
    this.render();
  }

  async runAudioCalibration() {
    if (this.calibrationState.status === 'measuring') return;
    this.calibrationState = {
      status: 'measuring',
      progress: 0,
      liveRms: 0,
      result: null,
      error: '',
    };
    this.render();

    try {
      const result = await measureAmbientNoise(3000, ({ rms, progress }) => {
        this.calibrationState.progress = progress;
        this.calibrationState.liveRms = rms;
        const fillEl = document.getElementById('cal-meter-fill');
        const progEl = document.getElementById('cal-progress-text');
        if (fillEl) {
          const pct = Math.min(100, Math.round(rms * 2200));
          fillEl.style.width = `${pct}%`;
        }
        if (progEl) {
          const remaining = Math.max(0, Math.ceil((1 - progress) * 3));
          progEl.textContent = `Midiendo ruido ambiente... ${remaining}s`;
        }
      });
      this.calibrationState = {
        status: 'done',
        progress: 1,
        liveRms: result.avgRms,
        result,
        error: '',
      };
    } catch (err) {
      this.calibrationState = {
        status: 'error',
        progress: 0,
        liveRms: 0,
        result: null,
        error: err?.message || 'No se pudo acceder al micrófono para calibrar.',
      };
    }
    this.render();
  }

  async handleJdFileUpload(file) {
    if (!file) return;
    this.jdUploadState = {
      status: 'loading',
      message: `Leyendo "${file.name}"...`,
    };
    this.render();

    try {
      const { text, suggestedTitle } = await extractJobDescriptionFromFile(file, this.settings);
      const patch = { interviewJobDescription: text };
      if (!this.settings.interviewRoleTitle?.trim() && suggestedTitle) {
        patch.interviewRoleTitle = suggestedTitle;
      }
      this.settings = { ...this.settings, ...patch };
      saveSettings(this.settings);
      this.jdUploadState = {
        status: 'ok',
        message: `Job Description cargado desde "${file.name}" (${text.length.toLocaleString('es-ES')} caracteres).`,
      };
    } catch (err) {
      this.jdUploadState = {
        status: 'err',
        message: err?.message || 'No se pudo procesar el archivo.',
      };
    }
    this.render();
  }

  getModeLabel(modeId = this.settings.mode) {
    const m = PRACTICE_MODES.find((x) => x.id === modeId);
    if (!m) return 'Práctica';
    if (modeId === 'interview') {
      const role = (this.settings.interviewRoleTitle || '').trim();
      if (role) return `Entrevista · ${role}`;
      return (this.settings.interviewJobDescription || '').trim()
        ? 'Entrevista laboral (JD)'
        : 'Entrevista laboral';
    }
    if (modeId === 'roleplay') {
      const sc = ROLEPLAY_SCENARIOS.find((s) => s.id === this.settings.scenario);
      return sc && sc.id !== 'custom' ? `Roleplay · ${sc.label}` : 'Roleplay personalizado';
    }
    return m.title;
  }

  /* ============================================================
     SESSION LIFECYCLE
     ============================================================ */
  async startDrive(forceEngine = null) {
    let targetEngine = forceEngine || this.settings.engine;

    // If user hasn't entered an API key yet and didn't choose Demo, open settings with helpful guidance
    if (targetEngine !== 'demo' && !this.settings.apiKey.trim()) {
      this.settingsOpen = true;
      this.settingsTestState = {
        status: 'err',
        message:
          'Pega tu Gemini API Key gratuita para hablar con Gemini, o selecciona "Demo sin clave" para probar la cabina ahora mismo.',
      };
      this.render();
      return;
    }

    this._teardownSession(false);

    this.activeEngineType = targetEngine;
    this.transcript = [];
    this.driveStartMs = Date.now();
    this.driveElapsedSec = 0;
    this.driveState = 'connecting';
    this.driveStateLabel =
      targetEngine === 'live'
        ? 'Conectando con Gemini Live...'
        : targetEngine === 'standard'
          ? 'Iniciando modo estándar...'
          : 'Iniciando cabina demo...';
    this.driveCaption = { role: 'ai', text: 'Mantén la vista en el camino. Tu coach está por saludarte.' };
    this.driveError = null;
    this.driveCanFallback = false;
    this.parkedDrawerOpen = false;
    this.view = 'drive';

    const callbacks = {
      onStateChange: (state, label) => {
        this.driveState = state;
        this.driveStateLabel = label;
        this.visualizer?.setState(state);
        this._patchCockpitLiveUI();
      },
      onCaption: (role, text) => {
        this.driveCaption = { role, text };
        this._patchCockpitLiveUI();
      },
      onTurn: (role, text) => {
        if (!text?.trim()) return;
        this.transcript.push({ role, text: text.trim(), at: Date.now() });
        this._patchParkedTranscript();
      },
      onError: (message, meta = {}) => {
        this.driveError = message;
        this.driveCanFallback = Boolean(meta.canFallback && this.activeEngineType === 'live');
        this._patchCockpitLiveUI();
        if (this.driveCanFallback && this.settings.autoFallbackToStandard) {
          this.switchToStandardFallback();
        }
      },
    };

    if (targetEngine === 'live') {
      this.engine = new GeminiLiveEngine(this.settings, callbacks);
    } else if (targetEngine === 'standard') {
      this.engine = new GeminiStandardEngine(this.settings, callbacks);
    } else {
      this.engine = new DemoCoachEngine(this.settings, callbacks);
    }

    // Unlock audio synchronously within the tap gesture for mobile Safari/Chrome
    this.engine.prepareGesture();

    this.render();
    this._mountVisualizer();

    // Start screen wake lock + Bluetooth media session + timer
    this.wakeLock.enable().then((ok) => {
      this.wakeLockActive = ok;
      this._patchCockpitLiveUI();
    });

    setupMediaSession({
      title: `RoadTalk · ${this.getModeLabel()} (${this.settings.level})`,
      onTogglePause: (pause) => this.togglePause(pause),
      onRepeatSlower: () => this.triggerQuickCommand('repeat'),
      onEndTrip: () => this.endDrive(),
    });

    this.driveTimer = setInterval(() => {
      this.driveElapsedSec = Math.floor((Date.now() - this.driveStartMs) / 1000);
      const timerEl = document.getElementById('cockpit-timer');
      if (timerEl) timerEl.textContent = formatDuration(this.driveElapsedSec);
    }, 1000);

    try {
      await this.engine.start();
    } catch (err) {
      this.driveError = err.message || 'No se pudo iniciar la sesión de voz.';
      this.driveCanFallback = targetEngine === 'live' && Boolean(this.settings.apiKey.trim());
      this.driveState = 'paused';
      this.driveStateLabel = 'Conexión interrumpida';
      this.visualizer?.setState('paused');
      this._patchCockpitLiveUI();
    }
  }

  async switchToStandardFallback() {
    if (!this.settings.apiKey.trim()) return;
    const savedTranscript = [...this.transcript];
    if (this.engine) {
      this.engine.stop();
      this.engine = null;
    }

    this.activeEngineType = 'standard';
    this.driveError = null;
    this.driveCanFallback = false;
    this.driveState = 'connecting';
    this.driveStateLabel = 'Cambiando a Modo Estándar...';
    this._patchCockpitLiveUI();

    const callbacks = {
      onStateChange: (state, label) => {
        this.driveState = state;
        this.driveStateLabel = label;
        this.visualizer?.setState(state);
        this._patchCockpitLiveUI();
      },
      onCaption: (role, text) => {
        this.driveCaption = { role, text };
        this._patchCockpitLiveUI();
      },
      onTurn: (role, text) => {
        if (!text?.trim()) return;
        this.transcript.push({ role, text: text.trim(), at: Date.now() });
        this._patchParkedTranscript();
      },
      onError: (message) => {
        this.driveError = message;
        this.driveCanFallback = false;
        this._patchCockpitLiveUI();
      },
    };

    this.engine = new GeminiStandardEngine(this.settings, callbacks, savedTranscript);
    this.engine.prepareGesture();
    this._patchCockpitLiveUI();
    try {
      await this.engine.start();
    } catch (err) {
      this.driveError = err.message;
      this._patchCockpitLiveUI();
    }
  }

  togglePause(forceState = null) {
    if (!this.engine) return;
    const currentlyPaused = this.driveState === 'paused';
    const nextPaused = forceState !== null ? forceState : !currentlyPaused;

    // If AI is currently speaking and user taps center button, interrupt cleanly so driver can talk
    if (!currentlyPaused && this.driveState === 'speaking' && forceState === null) {
      this.engine.interrupt();
      return;
    }

    this.engine.setPaused(nextPaused);
    this.driveState = nextPaused ? 'paused' : 'listening';
    this.driveStateLabel = nextPaused ? 'En pausa' : 'Escuchándote...';
    this.visualizer?.setState(this.driveState);
    this._patchCockpitLiveUI();
  }

  triggerQuickCommand(kind) {
    if (!this.engine) return;
    if (this.driveState === 'paused') {
      this.togglePause(false);
    }
    if (kind === 'repeat') {
      this.engine.sendTextCommand(
        'Please repeat your last sentence much more slowly and clearly.',
        false
      );
    } else if (kind === 'spanish') {
      this.engine.sendTextCommand(
        'Explain your last phrase very briefly in Spanish in one sentence, then give me a short prompt in English so I can continue.',
        false
      );
    }
  }

  async endDrive() {
    const durationSec = Math.max(
      1,
      this.driveStartMs ? Math.floor((Date.now() - this.driveStartMs) / 1000) : this.driveElapsedSec
    );
    const modeLabel = this.getModeLabel();
    const usedEngine = this.activeEngineType;

    // Teardown first so GeminiLiveEngine.stop() flushes any in-progress user/AI transcript drafts
    this._teardownSession(true);
    const transcriptSnapshot = [...this.transcript];

    this.view = 'summary';
    this.summaryLoading = true;
    this.activeTrip = null;
    this.render();

    const report = await generatePostDriveReport(
      transcriptSnapshot,
      this.settings,
      durationSec,
      usedEngine
    );
    const trip = {
      id: `trip-${Date.now()}`,
      createdAt: new Date().toISOString(),
      mode: this.settings.mode,
      modeLabel,
      level: this.settings.level,
      engine: usedEngine,
      durationSec,
      turnCount: transcriptSnapshot.filter((t) => t.role === 'user').length,
      transcript: transcriptSnapshot,
      report,
    };

    this.trips = saveTrip(trip);
    this.activeTrip = trip;
    this.summaryLoading = false;
    this.render();
  }

  async reanalyzeActiveTrip() {
    const trip = this.activeTrip;
    if (!trip || !Array.isArray(trip.transcript) || !trip.transcript.length) return;
    this.summaryLoading = true;
    this.render();

    const report = await generatePostDriveReport(
      trip.transcript,
      this.settings,
      trip.durationSec,
      trip.engine === 'demo' ? 'live' : trip.engine || 'live'
    );
    const updated = { ...trip, report };
    this.trips = saveTrip(updated);
    this.activeTrip = updated;
    this.summaryLoading = false;
    this.render();
  }

  _teardownSession(releaseWakeLock = true) {
    if (this.driveTimer) {
      clearInterval(this.driveTimer);
      this.driveTimer = null;
    }
    if (this.visualizer) {
      this.visualizer.stop();
      this.visualizer = null;
    }
    if (this.engine) {
      this.engine.stop();
      this.engine = null;
    }
    clearMediaSession();
    if (releaseWakeLock) {
      this.wakeLock.disable();
      this.wakeLockActive = false;
    }
  }

  _mountVisualizer() {
    const canvas = document.getElementById('cockpit-canvas');
    if (!canvas) return;
    this.visualizer?.stop();
    this.visualizer = new CockpitVisualizer(
      canvas,
      () => (this.engine ? this.engine.getEnergy() : { source: 'idle', level: 0 }),
      () => this.settings.theme
    );
    this.visualizer.setState(this.driveState);
    this.visualizer.start();
  }

  _patchCockpitLiveUI() {
    if (this.view !== 'drive') return;

    const stateEl = document.getElementById('cockpit-state-label');
    if (stateEl) {
      stateEl.className = `cockpit-state-label ${this.driveState}`;
      stateEl.textContent = this.driveStateLabel;
    }

    const engineBadge = document.getElementById('cockpit-engine-badge');
    if (engineBadge) {
      engineBadge.className = `mono-badge ${this.activeEngineType}`;
      engineBadge.textContent =
        this.activeEngineType === 'live'
          ? 'LIVE'
          : this.activeEngineType === 'standard'
            ? 'ESTÁNDAR'
            : 'DEMO';
    }

    const wakeEl = document.getElementById('cockpit-wake-badge');
    if (wakeEl) {
      wakeEl.style.display = this.wakeLockActive ? 'inline-flex' : 'none';
    }

    const captionWrap = document.getElementById('cockpit-caption-box');
    if (captionWrap) {
      if (this.settings.hideSubtitlesWhileDriving) {
        captionWrap.innerHTML = `<div class="caption-hidden-note">Subtítulos ocultos para máxima concentración en el camino</div>`;
      } else {
        captionWrap.innerHTML = `
          <div class="caption-speaker">${this.driveCaption.role === 'user' ? 'Tú' : 'RoadTalk Coach'}</div>
          <div class="caption-text">${esc(this.driveCaption.text)}</div>
        `;
      }
    }

    const centerBtn = document.getElementById('btn-center-mic');
    if (centerBtn) {
      const isPaused = this.driveState === 'paused';
      const isSpeaking = this.driveState === 'speaking';
      centerBtn.className = `drive-center-btn ${isPaused ? 'paused' : ''}`;
      centerBtn.innerHTML = isPaused
        ? `${ICONS.play}<span>Reanudar</span>`
        : isSpeaking
          ? `${ICONS.mic}<span>Hablar</span>`
          : `${ICONS.pause}<span>Pausar</span>`;
    }

    const alertSlot = document.getElementById('cockpit-alert-slot');
    if (alertSlot) {
      if (this.driveError) {
        alertSlot.innerHTML = `
          <div class="cockpit-alert">
            <div>${esc(this.driveError)}</div>
            ${
              this.driveCanFallback
                ? `<button id="btn-switch-standard" class="btn-fallback">Cambiar a Modo Estándar ahora</button>`
                : ''
            }
          </div>
        `;
        document.getElementById('btn-switch-standard')?.addEventListener('click', () => {
          this.switchToStandardFallback();
        });
      } else {
        alertSlot.innerHTML = '';
      }
    }
  }

  _patchParkedTranscript() {
    const listEl = document.getElementById('parked-transcript-list');
    if (!listEl) return;
    if (!this.transcript.length) {
      listEl.innerHTML = `<div class="field-help">Aquí aparecerá la conversación en curso.</div>`;
      return;
    }
    listEl.innerHTML = this.transcript
      .map(
        (m) => `
        <div class="msg-row ${m.role}">
          <strong>${m.role === 'user' ? 'Tú' : 'Coach'}:</strong> ${esc(m.text)}
        </div>`
      )
      .join('');
    listEl.scrollTop = listEl.scrollHeight;
  }

  /* ============================================================
     RENDERING
     ============================================================ */
  render() {
    if (this.view === 'drive') {
      this.root.innerHTML = this._renderDriveCockpit();
      this._bindDriveEvents();
      this._patchCockpitLiveUI();
      this._patchParkedTranscript();
      return;
    }

    this.root.innerHTML = `
      ${this._renderTopBar()}
      ${this.view !== 'summary' ? this._renderNavBar() : ''}
      <main class="page-content">
        ${
          this.view === 'setup'
            ? this._renderSetupView()
            : this.view === 'history'
              ? this._renderHistoryView()
              : this._renderSummaryView()
        }
      </main>
      ${this.view === 'setup' ? this._renderStartDock() : ''}
      ${this.settingsOpen ? this._renderSettingsModal() : ''}
      ${this.calibrationOpen ? this._renderCalibrationModal() : ''}
    `;

    this._bindGlobalEvents();
    if (this.view === 'setup') this._bindSetupEvents();
    if (this.view === 'history') this._bindHistoryEvents();
    if (this.view === 'summary') this._bindSummaryEvents();
    if (this.settingsOpen) this._bindSettingsEvents();
    if (this.calibrationOpen) this._bindCalibrationEvents();
  }

  _renderTopBar() {
    const hasKey = Boolean(this.settings.apiKey.trim());
    const chipLabel =
      this.settings.engine === 'demo'
        ? 'Modo Demo'
        : hasKey
          ? 'Gemini conectado'
          : 'Conectar Gemini';
    const dotClass = this.settings.engine === 'demo' ? 'demo' : hasKey ? 'ready' : '';

    return `
      <header class="topbar">
        <div class="brand">
          <div class="brand-mark">
            <img src="./icons/icon-192.png" alt="RoadTalk" />
          </div>
          <div>
            <div class="brand-name">RoadTalk</div>
            <div class="brand-sub">Inglés manos libres · Gemini</div>
          </div>
        </div>
        <div class="topbar-actions">
          ${
            this.deferredInstallPrompt
              ? `<button id="btn-install-pwa" class="status-chip" title="Instalar app en celular">Instalar</button>`
              : ''
          }
          <button id="btn-open-settings" class="status-chip" aria-label="Configuración de Gemini">
            <span class="status-dot ${dotClass}"></span>
            <span>${chipLabel}</span>
          </button>
          <button id="btn-toggle-theme" class="icon-btn" aria-label="Cambiar tema día o noche" title="Modo día / noche">
            ${this.settings.theme === 'dark' ? ICONS.sun : ICONS.moon}
          </button>
        </div>
      </header>
    `;
  }

  _renderNavBar() {
    return `
      <nav class="nav-bar" aria-label="Navegación principal">
        <button id="nav-setup" class="nav-tab ${this.view === 'setup' ? 'active' : ''}">
          ${ICONS.mic}
          <span>Preparar viaje</span>
        </button>
        <button id="nav-history" class="nav-tab ${this.view === 'history' ? 'active' : ''}">
          ${ICONS.history}
          <span>Viajes y vocabulario</span>
        </button>
      </nav>
    `;
  }

  _renderSetupView() {
    const levelObj = CEFR_LEVELS.find((l) => l.id === this.settings.level) || CEFR_LEVELS[2];
    const spanishObj =
      SPANISH_HELP_OPTIONS.find((o) => o.id === this.settings.spanishHelp) ||
      SPANISH_HELP_OPTIONS[0];
    const corrObj =
      CORRECTION_STYLES.find((c) => c.id === this.settings.correctionStyle) ||
      CORRECTION_STYLES[0];
    const presetObj = AUDIO_PRESETS.find((p) => p.id === this.settings.audioPreset);
    const audioHint = presetObj
      ? `${presetObj.hint}${this.settings.calibratedGateThreshold ? ' (Calibrado a tu entorno).' : ''}`
      : 'Ajuste manual activo (puedes modificar ruido, sensibilidad y eco en Configuración).';

    return `
      <section class="hero-header">
        <h1>Practica inglés mientras manejas</h1>
        <p>Configura tu sesión antes de arrancar. Una vez en marcha, todo funciona por voz.</p>
      </section>

      <section class="section-block">
        <div class="section-label">
          <span>Modo de práctica</span>
        </div>
        <div class="mode-grid">
          ${PRACTICE_MODES.map(
            (m) => `
            <button class="mode-card ${this.settings.mode === m.id ? 'selected' : ''} ${m.fullWidth ? 'full-width' : ''}" data-mode="${m.id}" id="mode-${m.id}">
              <div class="mode-card-top">
                <span class="mode-icon">${ICONS[m.icon]}</span>
              </div>
              <div class="mode-card-title">${esc(m.title)}</div>
              <div class="mode-card-desc">${esc(m.description)}</div>
            </button>
          `
          ).join('')}
        </div>

        ${this._renderModeSubPanel()}
      </section>

      <section class="section-block">
        <div class="section-label">
          <span>Nivel de inglés</span>
          <span class="section-hint">${esc(levelObj.name)}</span>
        </div>
        <div class="cefr-grid">
          ${CEFR_LEVELS.map(
            (l) => `
            <button class="cefr-btn ${this.settings.level === l.id ? 'selected' : ''}" data-level="${l.id}" id="level-${l.id}">
              <span class="cefr-code">${l.label}</span>
              <span class="cefr-name">${esc(l.name)}</span>
            </button>
          `
          ).join('')}
        </div>
        <div class="field-help">${esc(levelObj.hint)}</div>
      </section>

      <section class="section-block">
        <div class="section-label"><span>Idioma del feedback y ayuda</span></div>
        <div class="segment-row cols-3">
          ${SPANISH_HELP_OPTIONS.map(
            (o) => `
            <button class="segment-btn ${this.settings.spanishHelp === o.id ? 'selected' : ''}" data-spanish="${o.id}">
              ${esc(o.label)}
            </button>
          `
          ).join('')}
        </div>
        <div class="field-help">${esc(spanishObj.hint)}</div>
      </section>

      <section class="section-block">
        <div class="section-label"><span>Correcciones y ritmo</span></div>
        <div class="segment-row cols-2">
          ${CORRECTION_STYLES.map(
            (c) => `
            <button class="segment-btn ${this.settings.correctionStyle === c.id ? 'selected' : ''}" data-correction="${c.id}">
              ${esc(c.label)}
            </button>
          `
          ).join('')}
        </div>
        <div class="field-help">${esc(corrObj.hint)}</div>
        <div class="segment-row cols-3">
          ${PACE_OPTIONS.map(
            (p) => `
            <button class="segment-btn ${this.settings.pace === p.id ? 'selected' : ''}" data-pace="${p.id}">
              Velocidad ${esc(p.label.toLowerCase())}
            </button>
          `
          ).join('')}
        </div>
      </section>

      <section class="section-block">
        <div class="section-label">
          <span>Entorno de audio${!presetObj ? ' · Personalizado' : ''}</span>
          <button id="btn-open-calibration" class="link-inline" style="font-size:12px;">Calibrar (3 s)</button>
        </div>
        <div class="segment-row cols-3">
          ${AUDIO_PRESETS.map(
            (p) => `
            <button class="segment-btn ${this.settings.audioPreset === p.id ? 'selected' : ''}" data-audio-preset="${p.id}">
              ${esc(p.label)}
            </button>
          `
          ).join('')}
        </div>
        <div class="field-help">${esc(audioHint)}</div>
      </section>

      <section class="section-block">
        <div class="section-label">
          <span>Motor de voz</span>
          <button id="btn-engine-settings" class="link-inline" style="font-size:12px;">Ajustar modelos</button>
        </div>
        <div class="engine-strip">
          ${ENGINE_OPTIONS.map(
            (e) => `
            <button class="engine-btn ${this.settings.engine === e.id ? 'selected' : ''}" data-engine="${e.id}" id="engine-${e.id}">
              <span class="engine-title">${esc(e.label)}</span>
              <span class="engine-sub">${esc(e.sublabel)}</span>
            </button>
          `
          ).join('')}
        </div>
      </section>

      <div class="info-banner">
        ${ICONS.shield}
        <div>
          <strong>Consejo para el auto:</strong> Conecta el celular al Bluetooth del coche antes de iniciar. Al terminar, recibirás tu resumen con correcciones y vocabulario para revisar cuando ya estés estacionado.
          ${
            !this.settings.apiKey.trim() && this.settings.engine !== 'demo'
              ? ` <button id="btn-banner-key" class="link-inline">Configurar Gemini API Key</button>`
              : ''
          }
        </div>
      </div>
    `;
  }

  _renderModeSubPanel() {
    if (this.settings.mode === 'interview') {
      const jdText = this.settings.interviewJobDescription || '';
      const jdLen = jdText.trim().length;
      return `
        <div class="sub-panel">
          <div class="section-label">
            <span>Puesto / Empresa (opcional)</span>
            <span class="section-hint">Ayuda a abrir la entrevista</span>
          </div>
          <input
            id="input-interview-role"
            class="text-input"
            type="text"
            placeholder="Ej. Senior Frontend Engineer en Acme Corp"
            value="${esc(this.settings.interviewRoleTitle)}"
          />

          <div class="section-label" style="margin-top:4px;">
            <span>Tipo de entrevista</span>
          </div>
          <div class="chip-wrap">
            ${INTERVIEW_FOCUS_OPTIONS.map(
              (f) => `
              <button class="choice-chip ${this.settings.interviewFocus === f.id ? 'selected' : ''}" data-interview-focus="${f.id}">
                ${esc(f.label)}
              </button>
            `
            ).join('')}
          </div>

          <div class="section-label" style="margin-top:4px;">
            <span>Job Description</span>
            <span id="jd-char-count" class="section-hint">${jdLen ? `${jdLen.toLocaleString('es-ES')} caracteres` : 'Pega o sube un archivo'}</span>
          </div>

          <div class="jd-upload-row">
            <label class="jd-upload-btn" for="input-jd-file">
              ${ICONS.upload}
              <span>${this.jdUploadState?.status === 'loading' ? 'Extrayendo...' : 'Subir archivo (TXT, PDF o captura)'}</span>
              <input
                id="input-jd-file"
                type="file"
                accept=".txt,.md,.pdf,image/png,image/jpeg,image/webp,text/plain"
                style="display:none;"
              />
            </label>
            ${
              jdLen
                ? `<button id="btn-clear-jd" class="link-inline" style="font-size:12px;">Limpiar JD</button>`
                : ''
            }
          </div>

          ${
            this.jdUploadState && this.jdUploadState.status !== 'loading'
              ? `<div class="test-result ${this.jdUploadState.status}">${esc(this.jdUploadState.message)}</div>`
              : ''
          }

          <textarea
            id="input-interview-jd"
            class="jd-textarea"
            placeholder="Pega aquí la descripción del puesto (requisitos, responsabilidades, stack, experiencia)... Gemini adaptará todas las preguntas de la entrevista en inglés a esta vacante."
          >${esc(jdText)}</textarea>
        </div>
      `;
    }

    if (this.settings.mode === 'roleplay') {
      return `
        <div class="sub-panel">
          <div class="section-label"><span>Elige el escenario</span></div>
          <div class="chip-wrap">
            ${ROLEPLAY_SCENARIOS.map(
              (s) => `
              <button class="choice-chip ${this.settings.scenario === s.id ? 'selected' : ''}" data-scenario="${s.id}">
                ${esc(s.label)}
              </button>
            `
            ).join('')}
          </div>
          ${
            this.settings.scenario === 'custom'
              ? `<input id="input-custom-scenario" class="text-input" type="text" placeholder="Ej. Negociar un aumento con mi jefe en inglés..." value="${esc(this.settings.customScenario)}" />`
              : ''
          }
        </div>
      `;
    }

    if (this.settings.mode === 'shadowing') {
      return `
        <div class="sub-panel">
          <div class="section-label"><span>Tema de frases y vocabulario</span></div>
          <div class="chip-wrap">
            ${SHADOWING_TOPICS.map(
              (t) => `
              <button class="choice-chip ${this.settings.shadowingTopic === t.id ? 'selected' : ''}" data-shadowing="${t.id}">
                ${esc(t.label)}
              </button>
            `
            ).join('')}
          </div>
        </div>
      `;
    }

    if (this.settings.mode === 'free') {
      return `
        <div class="sub-panel">
          <div class="section-label">
            <span>Tema inicial (opcional)</span>
            <span class="section-hint">Déjalo vacío para charla libre</span>
          </div>
          <input id="input-free-topic" class="text-input" type="text" placeholder="Ej. tecnología, mi viaje, películas, deportes..." value="${esc(this.settings.freeTopic)}" />
        </div>
      `;
    }

    return '';
  }

  _renderStartDock() {
    const label =
      this.settings.engine === 'demo'
        ? this.settings.mode === 'interview'
          ? 'Iniciar entrevista (Modo Demo)'
          : 'Iniciar viaje (Modo Demo)'
        : this.settings.mode === 'interview'
          ? 'Iniciar entrevista en inglés'
          : 'Iniciar viaje manos libres';
    return `
      <div class="start-dock">
        <button id="btn-start-drive" class="btn-primary-drive">
          ${ICONS.mic}
          <span>${label}</span>
        </button>
      </div>
    `;
  }

  _renderDriveCockpit() {
    return `
      <div class="cockpit">
        <header class="cockpit-header">
          <div class="cockpit-meta">
            <span id="cockpit-engine-badge" class="mono-badge ${this.activeEngineType}">
              ${this.activeEngineType.toUpperCase()}
            </span>
            <span class="mono-badge">${esc(this.settings.level)}</span>
            <span class="mono-badge">${esc(this.getModeLabel())}</span>
            <span id="cockpit-wake-badge" class="mono-badge" style="display:${this.wakeLockActive ? 'inline-flex' : 'none'}">
              Pantalla activa
            </span>
          </div>
          <div id="cockpit-timer" class="trip-timer">${formatDuration(this.driveElapsedSec)}</div>
        </header>

        <section class="cockpit-stage">
          <div class="visualizer-wrap">
            <canvas id="cockpit-canvas" aria-label="Visualizador de voz en tiempo real"></canvas>
          </div>
          <div id="cockpit-state-label" class="cockpit-state-label ${this.driveState}">
            ${esc(this.driveStateLabel)}
          </div>
          <div id="cockpit-caption-box" class="caption-card"></div>
          <div id="cockpit-alert-slot" style="width:100%;"></div>
        </section>

        <section class="cockpit-controls" aria-label="Controles manos libres">
          <button id="btn-repeat-slow" class="drive-quick-btn">
            ${ICONS.repeat}
            <span>Repetir más lento</span>
          </button>

          <button id="btn-center-mic" class="drive-center-btn" aria-label="Pausar o hablar">
            ${ICONS.pause}
            <span>Pausar</span>
          </button>

          <button id="btn-help-spanish" class="drive-quick-btn">
            ${ICONS.translate}
            <span>Ayuda en español</span>
          </button>
        </section>

        ${
          this.parkedDrawerOpen
            ? `
          <section class="parked-drawer">
            <div class="section-label">
              <span>Modo estacionado · Transcripción y texto</span>
              <button id="btn-close-drawer" class="link-inline" style="font-size:12px;">Cerrar</button>
            </div>
            <div id="parked-transcript-list" class="transcript-mini"></div>
            <form id="parked-text-form" class="parked-form">
              <input id="parked-text-input" class="text-input" type="text" placeholder="Escribe en inglés o español (solo estacionado)..." autocomplete="off" />
              <button type="submit" class="btn-send" aria-label="Enviar mensaje">${ICONS.send}</button>
            </form>
          </section>
        `
            : ''
        }

        <footer class="cockpit-footer">
          <div class="cockpit-sub-actions">
            <button id="btn-toggle-captions" class="ghost-pill">
              ${this.settings.hideSubtitlesWhileDriving ? ICONS.eye : ICONS.eyeOff}
              <span>${this.settings.hideSubtitlesWhileDriving ? 'Mostrar texto' : 'Solo audio'}</span>
            </button>
            <button id="btn-toggle-drawer" class="ghost-pill">
              ${ICONS.keyboard}
              <span>${this.parkedDrawerOpen ? 'Ocultar chat' : 'Chat (estacionado)'}</span>
            </button>
          </div>

          <button id="btn-end-drive" class="btn-end-drive">
            ${ICONS.stop}
            <span>Terminar viaje y ver resumen</span>
          </button>
        </footer>
      </div>
    `;
  }

  _renderSummaryView() {
    if (this.summaryLoading || !this.activeTrip) {
      return `
        <div class="loading-box">
          <div class="spinner"></div>
          <h2 style="margin:0; font-size:19px;">Analizando tu trayecto...</h2>
          <p style="margin:0; color:var(--text-secondary); font-size:14px;">
            Gemini está preparando tus correcciones, vocabulario nuevo y puntaje de fluidez.
          </p>
        </div>
      `;
    }

    const trip = this.activeTrip;
    const r = trip.report || {};

    return `
      <div style="display:flex; align-items:center; justify-content:space-between; gap:10px;">
        <button id="btn-back-from-summary" class="btn-secondary" style="height:38px; padding:0 12px;">
          ${ICONS.arrowLeft}
          <span>Volver</span>
        </button>
        <div style="display:flex; gap:8px;">
          <button id="btn-export-md" class="btn-secondary" style="height:38px; padding:0 12px;">
            ${ICONS.download}
            <span>Exportar</span>
          </button>
        </div>
      </div>

      <section class="summary-hero">
        <div class="score-ring" style="--score:${r.overallScore ?? 75};">
          <div class="score-ring-inner">
            <span class="score-val">${r.overallScore ?? '—'}</span>
            <span class="score-sub">FLUIDEZ</span>
          </div>
        </div>
        <div class="summary-hero-text">
          <h2>${esc(r.levelEstimate || trip.level)} · ${formatDuration(trip.durationSec)}</h2>
          <p>${esc(r.praise || '')}</p>
        </div>
      </section>

      <section class="report-card">
        <div class="section-label">
          <span>Resumen del trayecto</span>
          <span class="section-hint">${esc(trip.modeLabel)}</span>
        </div>
        <div style="font-size:14px; color:var(--text-secondary); line-height:1.5;">
          ${esc(r.summary || '')}
        </div>
      </section>

      <section class="report-card">
        <div class="section-label">
          <span>Correcciones clave</span>
          <span class="section-hint">${(r.corrections || []).length} mejoras</span>
        </div>
        ${
          (r.corrections || []).length
            ? r.corrections
                .map(
                  (c, idx) => `
              <div class="correction-item">
                <span class="correction-cat">${esc(c.category || 'Mejora')}</span>
                <div class="correction-orig">"${esc(c.original)}"</div>
                <div class="correction-better-row">
                  <div class="correction-better">"${esc(c.improved)}"</div>
                  <button class="mini-icon-btn" data-speak="${esc(c.improved)}" id="speak-corr-${idx}" title="Escuchar pronunciación">
                    ${ICONS.volume}
                  </button>
                </div>
                <div class="correction-exp">${esc(c.explanation)}</div>
              </div>
            `
                )
                .join('')
            : `<div class="field-help">No se registraron correcciones críticas en este viaje.</div>`
        }
      </section>

      <section class="report-card">
        <div class="section-label">
          <span>Vocabulario y frases útiles</span>
          <span class="section-hint">Toca para escuchar o guardar</span>
        </div>
        ${
          (r.vocabulary || []).length
            ? r.vocabulary
                .map((v, idx) => {
                  const saved = isVocabSaved(v.term, this.vocab);
                  return `
                  <div class="vocab-item">
                    <div class="vocab-top">
                      <div>
                        <div class="vocab-term">${esc(v.term)}</div>
                        <div class="vocab-trans">${esc(v.translation)}</div>
                      </div>
                      <div class="mini-action-group">
                        <button class="mini-icon-btn" data-speak="${esc(v.term)}" title="Escuchar frase">
                          ${ICONS.volume}
                        </button>
                        <button class="mini-icon-btn ${saved ? 'saved' : ''}" data-save-vocab="${idx}" title="Guardar en Mi Vocabulario">
                          ${saved ? ICONS.bookmarkFilled : ICONS.bookmark}
                        </button>
                      </div>
                    </div>
                    ${v.pronunciationHint ? `<div class="vocab-phonetic">Pronunciación: ${esc(v.pronunciationHint)}</div>` : ''}
                    ${v.example ? `<div class="vocab-example">"${esc(v.example)}"</div>` : ''}
                  </div>
                `;
                })
                .join('')
            : `<div class="field-help">Sin vocabulario nuevo registrado.</div>`
        }
      </section>

      ${
        r.nextChallenge
          ? `
        <section class="report-card">
          <div class="section-label"><span>Próximo reto en el auto</span></div>
          <div style="font-size:14.5px; font-weight:600; color:var(--text-primary);">
            ${esc(r.nextChallenge)}
          </div>
        </section>
      `
          : ''
      }

      ${
        r.source === 'local' && (trip.transcript || []).length > 0 && this.settings.apiKey.trim()
          ? `
        <div class="action-row">
          <button id="btn-reanalyze-trip" class="btn-secondary" style="width:100%; height:46px;">
            ${ICONS.repeat}
            <span>Reanalizar conversación con Gemini</span>
          </button>
        </div>
      `
          : ''
      }

      <section class="report-card">
        <div class="section-label">
          <span>Transcripción de la conversación</span>
          <span class="section-hint">${(trip.transcript || []).length} mensajes</span>
        </div>
        ${
          (trip.transcript || []).length
            ? `
          <div class="summary-transcript">
            ${trip.transcript
              .map(
                (m) => `
              <div class="msg-row ${m.role === 'user' ? 'user' : 'ai'}">
                <strong>${m.role === 'user' ? 'Tú' : 'Coach'}:</strong> ${esc(m.text)}
              </div>
            `
              )
              .join('')}
          </div>
        `
            : `<div class="field-help">No se capturaron mensajes de texto en esta sesión.</div>`
        }
      </section>

      <div class="action-row">
        <button id="btn-new-trip" class="btn-primary-drive" style="height:54px;">
          ${ICONS.mic}
          <span>Preparar nuevo viaje</span>
        </button>
      </div>
    `;
  }

  _renderHistoryView() {
    const stats = computeStats(this.trips);

    return `
      <section class="stats-row">
        <div class="stat-tile">
          <div class="stat-num">${stats.totalTrips}</div>
          <div class="stat-label">Viajes</div>
        </div>
        <div class="stat-tile">
          <div class="stat-num">${stats.totalMinutes}m</div>
          <div class="stat-label">Practicados</div>
        </div>
        <div class="stat-tile">
          <div class="stat-num">${stats.avgScore ?? '—'}</div>
          <div class="stat-label">Fluidez prom.</div>
        </div>
      </section>

      <div class="segment-row cols-2">
        <button id="tab-trips" class="segment-btn ${this.historyTab === 'trips' ? 'selected' : ''}">
          Viajes guardados (${this.trips.length})
        </button>
        <button id="tab-vocab" class="segment-btn ${this.historyTab === 'vocab' ? 'selected' : ''}">
          Mi vocabulario (${this.vocab.length})
        </button>
      </div>

      ${
        this.historyTab === 'trips'
          ? this._renderTripsList()
          : this._renderVocabBank()
      }
    `;
  }

  _renderTripsList() {
    if (!this.trips.length) {
      return `
        <div class="empty-state">
          Aún no tienes viajes guardados. Inicia tu primera sesión manos libres y aquí aparecerán tus reportes post-manejo.
        </div>
      `;
    }
    return `
      <div style="display:flex; flex-direction:column; gap:10px;">
        ${this.trips
          .map(
            (t) => `
          <div class="trip-row">
            <button class="trip-row-main" data-open-trip="${esc(t.id)}">
              <div class="trip-row-title">${esc(t.modeLabel)} · ${esc(t.level)}</div>
              <div class="trip-row-meta">${formatTripDate(t.createdAt)} · ${formatDuration(t.durationSec)} · ${(t.transcript || []).length} mensajes · Puntaje ${t.report?.overallScore ?? '—'}/100</div>
            </button>
            <div class="mini-action-group">
              <button class="mini-icon-btn" data-delete-trip="${esc(t.id)}" title="Eliminar viaje" aria-label="Eliminar viaje">
                ${ICONS.trash}
              </button>
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    `;
  }

  _renderVocabBank() {
    if (!this.vocab.length) {
      return `
        <div class="empty-state">
          Tu banco de vocabulario está vacío. Guarda frases desde cualquier resumen post-manejo para repasarlas con audio.
        </div>
      `;
    }
    return `
      <div style="display:flex; flex-direction:column; gap:10px;">
        ${this.vocab
          .map(
            (v) => `
          <div class="vocab-item" style="background:var(--bg-surface); border:1px solid var(--border-hairline);">
            <div class="vocab-top">
              <div>
                <div class="vocab-term">${esc(v.term)}</div>
                <div class="vocab-trans">${esc(v.translation)}</div>
              </div>
              <div class="mini-action-group">
                <button class="mini-icon-btn" data-speak="${esc(v.term)}" title="Escuchar">
                  ${ICONS.volume}
                </button>
                <button class="mini-icon-btn saved" data-remove-vocab="${esc(v.term)}" title="Quitar de guardados">
                  ${ICONS.bookmarkFilled}
                </button>
              </div>
            </div>
            ${v.pronunciationHint ? `<div class="vocab-phonetic">${esc(v.pronunciationHint)}</div>` : ''}
            ${v.example ? `<div class="vocab-example">"${esc(v.example)}"</div>` : ''}
          </div>
        `
          )
          .join('')}
      </div>
    `;
  }

  _renderSettingsModal() {
    const liveModels = Array.from(
      new Set([
        this.settings.liveModel,
        ...(this.settings.discoveredLiveModels || []),
        ...DEFAULT_LIVE_MODELS,
      ])
    ).filter(Boolean);

    const stdModels = Array.from(
      new Set([
        this.settings.standardModel,
        ...(this.settings.discoveredStandardModels || []),
        ...DEFAULT_STANDARD_MODELS,
      ])
    ).filter(Boolean);

    return `
      <div id="settings-backdrop" class="modal-backdrop">
        <div class="modal-sheet" role="dialog" aria-modal="true" aria-labelledby="settings-title">
          <div class="modal-header">
            <h2 id="settings-title">Configuración de Gemini</h2>
            <button id="btn-close-settings" class="icon-btn" aria-label="Cerrar">${ICONS.close}</button>
          </div>

          <div class="field-group">
            <label class="field-label" for="input-api-key">Gemini API Key (Google AI Studio)</label>
            <div class="field-row">
              <input
                id="input-api-key"
                class="text-input"
                type="password"
                placeholder="AIzaSy..."
                value="${esc(this.settings.apiKey)}"
                autocomplete="off"
              />
              <button id="btn-test-key" class="btn-secondary">
                ${this.settingsTestState?.status === 'loading' ? 'Probando...' : 'Probar'}
              </button>
            </div>
            <div class="field-help">
              Se guarda únicamente en este dispositivo (localStorage). Obtén tu clave gratis en
              <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" class="link-inline">aistudio.google.com/apikey</a>.
            </div>
            ${
              this.settingsTestState && this.settingsTestState.status !== 'loading'
                ? `<div class="test-result ${this.settingsTestState.status}">${esc(this.settingsTestState.message)}</div>`
                : ''
            }
          </div>

          <div class="field-group">
            <label class="field-label" for="select-voice">Voz de Gemini Live</label>
            <select id="select-voice" class="select-input">
              ${GEMINI_VOICES.map(
                (v) =>
                  `<option value="${v.id}" ${this.settings.voiceName === v.id ? 'selected' : ''}>${esc(v.label)}</option>`
              ).join('')}
            </select>
          </div>

          <div class="field-group">
            <label class="field-label" for="select-live-model">Modelo Gemini Live (audio en tiempo real)</label>
            <select id="select-live-model" class="select-input">
              ${liveModels
                .map(
                  (m) =>
                    `<option value="${esc(m)}" ${this.settings.liveModel === m ? 'selected' : ''}>${esc(m)}</option>`
                )
                .join('')}
            </select>
          </div>

          <div class="field-group">
            <label class="field-label" for="select-std-model">Modelo Estándar / Resúmenes post-manejo</label>
            <select id="select-std-model" class="select-input">
              ${stdModels
                .map(
                  (m) =>
                    `<option value="${esc(m)}" ${this.settings.standardModel === m ? 'selected' : ''}>${esc(m)}</option>`
                )
                .join('')}
            </select>
          </div>

          <div class="field-group">
            <label class="field-label">Ajuste rápido de audio</label>
            <div class="segment-row cols-3">
              ${AUDIO_PRESETS.map(
                (p) => `
                <button class="segment-btn ${this.settings.audioPreset === p.id ? 'selected' : ''}" data-settings-preset="${p.id}">
                  ${esc(p.label)}
                </button>
              `
              ).join('')}
            </div>
            <button id="btn-settings-calibrate" class="btn-secondary" style="width:100%; height:42px; margin-top:8px;">
              ${ICONS.mic}
              <span>Asistente de calibración rápida (3 s)</span>
            </button>
          </div>

          <details class="advanced-audio-details" ${this.settings.audioPreset === 'custom' ? 'open' : ''}>
            <summary>
              <span>Audio avanzado (eco, ruido y sensibilidad)</span>
              <span class="section-hint">${this.settings.audioPreset === 'custom' ? 'Personalizado' : 'Opcional'}</span>
            </summary>
            <div class="advanced-audio-body">
              <div class="field-group">
                <label class="field-label" for="select-noise-filter">Filtro de ruido ambiente</label>
                <select id="select-noise-filter" class="select-input">
                  ${NOISE_FILTER_OPTIONS.map(
                    (n) =>
                      `<option value="${esc(n.id)}" ${this.settings.noiseFilterLevel === n.id ? 'selected' : ''}>${esc(n.label)} — ${esc(n.hint)}</option>`
                  ).join('')}
                </select>
              </div>

              <div class="field-group">
                <label class="field-label" for="select-voice-sensitivity">Sensibilidad de detección de voz</label>
                <select id="select-voice-sensitivity" class="select-input">
                  ${VOICE_SENSITIVITY_OPTIONS.map(
                    (s) =>
                      `<option value="${esc(s.id)}" ${this.settings.voiceSensitivity === s.id ? 'selected' : ''}>${esc(s.label)} — ${esc(s.hint)}</option>`
                  ).join('')}
                </select>
              </div>

              <div class="toggle-row">
                <div>
                  <div class="field-label">Cancelación de eco del micrófono</div>
                  <div class="field-help">Reduce el eco de tu voz y del altavoz del auto. Mantener activo salvo con micrófonos externos dedicados.</div>
                </div>
                <button id="toggle-echo-cancel" class="switch ${this.settings.echoCancellation !== false ? 'on' : ''}" role="switch" aria-checked="${this.settings.echoCancellation !== false}"></button>
              </div>

              <div class="toggle-row">
                <div>
                  <div class="field-label">Modo altavoz del auto (anti-eco)</div>
                  <div class="field-help">Pausa el micrófono mientras Gemini habla por el Bluetooth del coche. Desactívalo con auriculares para interrumpir libremente.</div>
                </div>
                <button id="toggle-car-speaker" class="switch ${this.settings.carSpeakerMode ? 'on' : ''}" role="switch" aria-checked="${this.settings.carSpeakerMode}"></button>
              </div>
            </div>
          </details>

          <div class="toggle-row">
            <div>
              <div class="field-label">Respaldo automático a Modo Estándar</div>
              <div class="field-help">Si Gemini Live pierde señal en carretera, cambia automáticamente a voz estándar sin perder el hilo.</div>
            </div>
            <button id="toggle-auto-fallback" class="switch ${this.settings.autoFallbackToStandard ? 'on' : ''}" role="switch" aria-checked="${this.settings.autoFallbackToStandard}"></button>
          </div>

          <button id="btn-save-settings" class="btn-primary-drive" style="height:52px;">
            ${ICONS.check}
            <span>Guardar y listo</span>
          </button>
        </div>
      </div>
    `;
  }

  _renderCalibrationModal() {
    const st = this.calibrationState;
    const recPreset = st.result
      ? AUDIO_PRESETS.find((p) => p.id === st.result.recommendedPreset) || AUDIO_PRESETS[1]
      : null;
    const meterPct = Math.min(100, Math.round((st.liveRms || 0) * 2200));

    return `
      <div id="calibration-backdrop" class="modal-backdrop">
        <div class="modal-sheet" role="dialog" aria-modal="true" aria-labelledby="calibration-title">
          <div class="modal-header">
            <h2 id="calibration-title">Calibración rápida de audio</h2>
            <button id="btn-close-calibration" class="icon-btn" aria-label="Cerrar">${ICONS.close}</button>
          </div>

          <p style="margin:0; font-size:14px; color:var(--text-secondary); line-height:1.45;">
            Quédate en silencio 3 segundos para medir el ruido real de tu entorno y ajustar automáticamente el filtro y la sensibilidad de voz.
          </p>

          <div class="field-group">
            <div style="display:flex; justify-content:space-between; font-size:12.5px; color:var(--text-secondary); margin-bottom:6px;">
              <span id="cal-progress-text">
                ${
                  st.status === 'measuring'
                    ? 'Midiendo ruido ambiente... 3s'
                    : st.status === 'done'
                      ? 'Medición completada'
                      : 'Nivel de micrófono'
                }
              </span>
              <span>${st.status === 'done' ? 'Listo' : st.status === 'measuring' ? 'En curso' : '3 s'}</span>
            </div>
            <div class="calibration-meter">
              <div id="cal-meter-fill" class="calibration-fill" style="width:${meterPct}%;"></div>
            </div>
          </div>

          ${
            st.status === 'error'
              ? `<div class="test-result err">${esc(st.error)}</div>`
              : ''
          }

          ${
            st.status === 'done' && st.result && recPreset
              ? `
            <div class="calibration-result">
              <div><strong>Ruido detectado:</strong> ${esc(st.result.noiseLabel)}</div>
              <div><strong>Perfil recomendado:</strong> ${esc(recPreset.label)}</div>
              <div style="color:var(--text-secondary); font-size:13px;">${esc(recPreset.hint)}</div>
            </div>
            <button id="btn-apply-calibration" class="btn-primary-drive" style="height:50px;">
              ${ICONS.check}
              <span>Aplicar "${esc(recPreset.label)}"</span>
            </button>
            <button id="btn-start-calibration" class="btn-secondary" style="width:100%; height:44px;">
              <span>Medir de nuevo</span>
            </button>
          `
              : `
            <button id="btn-start-calibration" class="btn-primary-drive" style="height:52px;" ${st.status === 'measuring' ? 'disabled' : ''}>
              ${ICONS.mic}
              <span>${st.status === 'measuring' ? 'Midiendo silencio...' : 'Medir ruido ambiente (3 s)'}</span>
            </button>
          `
          }
        </div>
      </div>
    `;
  }

  /* ============================================================
     EVENT BINDING
     ============================================================ */
  _bindGlobalEvents() {
    document.getElementById('btn-open-settings')?.addEventListener('click', () => {
      this.settingsOpen = true;
      this.settingsTestState = null;
      this.render();
    });

    document.getElementById('btn-toggle-theme')?.addEventListener('click', () => {
      this.updateSetting('theme', this.settings.theme === 'dark' ? 'light' : 'dark');
    });

    document.getElementById('btn-install-pwa')?.addEventListener('click', async () => {
      if (!this.deferredInstallPrompt) return;
      this.deferredInstallPrompt.prompt();
      await this.deferredInstallPrompt.userChoice;
      this.deferredInstallPrompt = null;
      this.render();
    });

    document.getElementById('nav-setup')?.addEventListener('click', () => {
      this.view = 'setup';
      this.render();
    });

    document.getElementById('nav-history')?.addEventListener('click', () => {
      this.view = 'history';
      this.trips = loadTrips();
      this.vocab = loadVocab();
      this.render();
    });
  }

  _bindSetupEvents() {
    this.root.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => this.updateSetting('mode', btn.dataset.mode));
    });
    this.root.querySelectorAll('[data-scenario]').forEach((btn) => {
      btn.addEventListener('click', () => this.updateSetting('scenario', btn.dataset.scenario));
    });
    this.root.querySelectorAll('[data-shadowing]').forEach((btn) => {
      btn.addEventListener('click', () =>
        this.updateSetting('shadowingTopic', btn.dataset.shadowing)
      );
    });
    this.root.querySelectorAll('[data-level]').forEach((btn) => {
      btn.addEventListener('click', () => this.updateSetting('level', btn.dataset.level));
    });
    this.root.querySelectorAll('[data-spanish]').forEach((btn) => {
      btn.addEventListener('click', () =>
        this.updateSetting('spanishHelp', btn.dataset.spanish)
      );
    });
    this.root.querySelectorAll('[data-correction]').forEach((btn) => {
      btn.addEventListener('click', () =>
        this.updateSetting('correctionStyle', btn.dataset.correction)
      );
    });
    this.root.querySelectorAll('[data-pace]').forEach((btn) => {
      btn.addEventListener('click', () => this.updateSetting('pace', btn.dataset.pace));
    });
    this.root.querySelectorAll('[data-audio-preset]').forEach((btn) => {
      btn.addEventListener('click', () => this.applyAudioPreset(btn.dataset.audioPreset));
    });
    document.getElementById('btn-open-calibration')?.addEventListener('click', () => {
      this.openCalibrationWizard();
    });
    this.root.querySelectorAll('[data-engine]').forEach((btn) => {
      btn.addEventListener('click', () => this.updateSetting('engine', btn.dataset.engine));
    });

    document.getElementById('input-custom-scenario')?.addEventListener('input', (e) => {
      this.updateSetting('customScenario', e.target.value, false);
    });
    document.getElementById('input-free-topic')?.addEventListener('input', (e) => {
      this.updateSetting('freeTopic', e.target.value, false);
    });

    this.root.querySelectorAll('[data-interview-focus]').forEach((btn) => {
      btn.addEventListener('click', () =>
        this.updateSetting('interviewFocus', btn.dataset.interviewFocus)
      );
    });
    document.getElementById('input-interview-role')?.addEventListener('input', (e) => {
      this.updateSetting('interviewRoleTitle', e.target.value, false);
    });
    document.getElementById('input-interview-jd')?.addEventListener('input', (e) => {
      const val = e.target.value;
      this.updateSetting('interviewJobDescription', val, false);
      const countEl = document.getElementById('jd-char-count');
      if (countEl) {
        const len = val.trim().length;
        countEl.textContent = len
          ? `${len.toLocaleString('es-ES')} caracteres`
          : 'Pega o sube un archivo';
      }
    });
    document.getElementById('input-jd-file')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) this.handleJdFileUpload(file);
    });
    document.getElementById('btn-clear-jd')?.addEventListener('click', () => {
      this.jdUploadState = null;
      this.settings = {
        ...this.settings,
        interviewJobDescription: '',
        interviewRoleTitle: '',
      };
      saveSettings(this.settings);
      this.render();
    });

    document.getElementById('btn-engine-settings')?.addEventListener('click', () => {
      this.settingsOpen = true;
      this.render();
    });
    document.getElementById('btn-banner-key')?.addEventListener('click', () => {
      this.settingsOpen = true;
      this.render();
    });

    document.getElementById('btn-start-drive')?.addEventListener('click', () => {
      this.startDrive();
    });
  }

  _bindDriveEvents() {
    document.getElementById('btn-center-mic')?.addEventListener('click', () => {
      this.togglePause();
    });
    document.getElementById('btn-repeat-slow')?.addEventListener('click', () => {
      this.triggerQuickCommand('repeat');
    });
    document.getElementById('btn-help-spanish')?.addEventListener('click', () => {
      this.triggerQuickCommand('spanish');
    });
    document.getElementById('btn-end-drive')?.addEventListener('click', () => {
      this.endDrive();
    });
    document.getElementById('btn-toggle-captions')?.addEventListener('click', () => {
      this.updateSetting(
        'hideSubtitlesWhileDriving',
        !this.settings.hideSubtitlesWhileDriving,
        false
      );
      this.render();
      this._mountVisualizer();
    });
    document.getElementById('btn-toggle-drawer')?.addEventListener('click', () => {
      this.parkedDrawerOpen = !this.parkedDrawerOpen;
      this.render();
      this._mountVisualizer();
    });
    document.getElementById('btn-close-drawer')?.addEventListener('click', () => {
      this.parkedDrawerOpen = false;
      this.render();
      this._mountVisualizer();
    });

    document.getElementById('parked-text-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = document.getElementById('parked-text-input');
      const val = input?.value?.trim();
      if (!val || !this.engine) return;
      input.value = '';
      this.engine.sendTextCommand(val, true);
    });
  }

  _bindSummaryEvents() {
    document.getElementById('btn-back-from-summary')?.addEventListener('click', () => {
      this.view = 'setup';
      this.render();
    });
    document.getElementById('btn-new-trip')?.addEventListener('click', () => {
      this.view = 'setup';
      this.render();
    });
    document.getElementById('btn-export-md')?.addEventListener('click', () => {
      if (this.activeTrip) exportTripAsMarkdown(this.activeTrip);
    });
    document.getElementById('btn-reanalyze-trip')?.addEventListener('click', () => {
      this.reanalyzeActiveTrip();
    });

    this.root.querySelectorAll('[data-speak]').forEach((btn) => {
      btn.addEventListener('click', () => speakEnglishSample(btn.dataset.speak, 0.88));
    });

    this.root.querySelectorAll('[data-save-vocab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.saveVocab);
        const item = this.activeTrip?.report?.vocabulary?.[idx];
        if (!item) return;
        const { list } = toggleVocabItem(item);
        this.vocab = list;
        this.render();
      });
    });
  }

  _bindHistoryEvents() {
    document.getElementById('tab-trips')?.addEventListener('click', () => {
      this.historyTab = 'trips';
      this.render();
    });
    document.getElementById('tab-vocab')?.addEventListener('click', () => {
      this.historyTab = 'vocab';
      this.render();
    });

    this.root.querySelectorAll('[data-open-trip]').forEach((row) => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('[data-delete-trip]')) return;
        const trip = this.trips.find((t) => t.id === row.dataset.openTrip);
        if (!trip) return;
        this.activeTrip = trip;
        this.summaryLoading = false;
        this.view = 'summary';
        this.render();
      });
    });

    this.root.querySelectorAll('[data-delete-trip]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.trips = deleteTrip(btn.dataset.deleteTrip);
        this.render();
      });
    });

    this.root.querySelectorAll('[data-speak]').forEach((btn) => {
      btn.addEventListener('click', () => speakEnglishSample(btn.dataset.speak, 0.88));
    });

    this.root.querySelectorAll('[data-remove-vocab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const { list } = toggleVocabItem({ term: btn.dataset.removeVocab });
        this.vocab = list;
        this.render();
      });
    });
  }

  _bindSettingsEvents() {
    const close = () => {
      this.settingsOpen = false;
      this.render();
    };

    document.getElementById('btn-close-settings')?.addEventListener('click', close);
    document.getElementById('settings-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'settings-backdrop') close();
    });

    document.getElementById('input-api-key')?.addEventListener('input', (e) => {
      this.updateSetting('apiKey', e.target.value.trim(), false);
    });
    document.getElementById('select-voice')?.addEventListener('change', (e) => {
      this.updateSetting('voiceName', e.target.value, false);
    });
    document.getElementById('select-live-model')?.addEventListener('change', (e) => {
      this.updateSetting('liveModel', e.target.value, false);
    });
    document.getElementById('select-std-model')?.addEventListener('change', (e) => {
      this.updateSetting('standardModel', e.target.value, false);
    });
    this.root.querySelectorAll('[data-settings-preset]').forEach((btn) => {
      btn.addEventListener('click', () => this.applyAudioPreset(btn.dataset.settingsPreset));
    });
    document.getElementById('btn-settings-calibrate')?.addEventListener('click', () => {
      this.openCalibrationWizard();
    });
    document.getElementById('select-noise-filter')?.addEventListener('change', (e) => {
      this.updateSetting('noiseFilterLevel', e.target.value);
    });
    document.getElementById('select-voice-sensitivity')?.addEventListener('change', (e) => {
      this.updateSetting('voiceSensitivity', e.target.value);
    });
    document.getElementById('toggle-echo-cancel')?.addEventListener('click', () => {
      this.updateSetting('echoCancellation', this.settings.echoCancellation === false);
    });
    document.getElementById('toggle-car-speaker')?.addEventListener('click', () => {
      this.updateSetting('carSpeakerMode', !this.settings.carSpeakerMode);
    });
    document.getElementById('toggle-auto-fallback')?.addEventListener('click', () => {
      this.updateSetting('autoFallbackToStandard', !this.settings.autoFallbackToStandard);
    });

    document.getElementById('btn-test-key')?.addEventListener('click', async () => {
      const keyInput = document.getElementById('input-api-key');
      const key = keyInput ? keyInput.value.trim() : this.settings.apiKey;
      this.updateSetting('apiKey', key, false);
      this.settingsTestState = { status: 'loading', message: 'Validando clave...' };
      this.render();

      try {
        const result = await testAndDiscoverGeminiModels(key);
        this.settings = {
          ...this.settings,
          discoveredLiveModels: result.liveModels,
          discoveredStandardModels: result.standardModels,
          liveModel: result.liveModels[0] || this.settings.liveModel,
          standardModel: result.standardModels[0] || this.settings.standardModel,
        };
        saveSettings(this.settings);
        this.settingsTestState = {
          status: 'ok',
          message: `Conexión exitosa. Detectados ${result.liveModels.length} modelos Live y ${result.standardModels.length} modelos estándar. Seleccionado: ${this.settings.liveModel}.`,
        };
      } catch (err) {
        this.settingsTestState = {
          status: 'err',
          message: err.message,
        };
      }
      this.render();
    });

    document.getElementById('btn-save-settings')?.addEventListener('click', () => {
      const keyInput = document.getElementById('input-api-key');
      if (keyInput) this.updateSetting('apiKey', keyInput.value.trim(), false);
      this.settingsOpen = false;
      this.render();
    });
  }

  _bindCalibrationEvents() {
    const close = () => {
      if (this.calibrationState.status === 'measuring') return;
      this.calibrationOpen = false;
      this.render();
    };

    document.getElementById('btn-close-calibration')?.addEventListener('click', close);
    document.getElementById('calibration-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'calibration-backdrop') close();
    });
    document.getElementById('btn-start-calibration')?.addEventListener('click', () => {
      this.runAudioCalibration();
    });
    document.getElementById('btn-apply-calibration')?.addEventListener('click', () => {
      const res = this.calibrationState.result;
      if (!res) return;
      this.calibrationOpen = false;
      this.applyAudioPreset(res.recommendedPreset, res.calibratedGateThreshold);
    });
  }
}
