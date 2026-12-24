import { NOISE_FILTER_OPTIONS, VOICE_SENSITIVITY_OPTIONS } from './config.js';

/**
 * Web Audio engine for Gemini Live API:
 * - Captures mic at native rate, downsamples to 16kHz 16-bit PCM mono little-endian.
 * - Plays back streaming 24kHz 16-bit PCM mono audio seamlessly with instant barge-in flush.
 * - Exposes live input/output RMS levels for the driving cockpit visualizer.
 */

const WORKLET_CODE = `
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.buffer = [];
    this.phase = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const channel = input[0];

    let sumSq = 0;
    for (let i = 0; i < channel.length; i++) {
      const s = channel[i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / channel.length);

    // Linear interpolation resample to 16kHz
    while (this.phase < channel.length) {
      const idx = Math.floor(this.phase);
      const frac = this.phase - idx;
      const s0 = channel[idx];
      const s1 = idx + 1 < channel.length ? channel[idx + 1] : s0;
      const sample = s0 + (s1 - s0) * frac;
      const clamped = Math.max(-1, Math.min(1, sample));
      this.buffer.push(clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff);
      this.phase += this.ratio;
    }
    this.phase -= channel.length;

    // Emit ~100ms chunks (1600 samples at 16kHz)
    while (this.buffer.length >= 1600) {
      const chunk = new Int16Array(this.buffer.splice(0, 1600));
      this.port.postMessage({ pcm: chunk.buffer, rms }, [chunk.buffer]);
    }
    return true;
  }
}
registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
`;

export function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToInt16Array(base64) {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

/**
 * Measures ambient microphone noise over a short window (default 3 seconds)
 * and recommends the ideal RoadTalk audio preset and noise gate threshold.
 */
export async function measureAmbientNoise(durationMs = 3000, onSample = null) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Tu navegador no permite acceso al micrófono (se requiere HTTPS).');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
    video: false,
  });

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const ctx = new AudioCtx();
  if (ctx.state === 'suspended') {
    await ctx.resume();
  }

  const source = ctx.createMediaStreamSource(stream);
  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 100;

  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  const timeData = new Float32Array(analyser.fftSize);

  source.connect(highpass);
  highpass.connect(analyser);

  const samples = [];
  const start = performance.now();

  try {
    await new Promise((resolve) => {
      const tick = () => {
        const elapsed = performance.now() - start;
        analyser.getFloatTimeDomainData(timeData);
        let sumSq = 0;
        for (let i = 0; i < timeData.length; i++) {
          sumSq += timeData[i] * timeData[i];
        }
        const rms = Math.sqrt(sumSq / timeData.length);
        // Ignore the very first 200ms while mic AGC settles
        if (elapsed >= 200) {
          samples.push(rms);
        }
        const progress = Math.min(1, elapsed / durationMs);
        onSample?.({ rms, progress });

        if (elapsed >= durationMs) {
          resolve();
        } else {
          setTimeout(tick, 60);
        }
      };
      tick();
    });
  } finally {
    try {
      source.disconnect();
      highpass.disconnect();
      analyser.disconnect();
    } catch {}
    stream.getTracks().forEach((t) => t.stop());
    try {
      await ctx.close();
    } catch {}
  }

  const sorted = [...samples].sort((a, b) => a - b);
  const avgRms = sorted.length
    ? sorted.reduce((acc, v) => acc + v, 0) / sorted.length
    : 0.012;
  const p90Rms = sorted.length
    ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))]
    : avgRms;

  let recommendedPreset = 'car_city';
  let noiseLabel = 'Moderado (ciudad / cabina normal)';
  if (avgRms < 0.0085) {
    recommendedPreset = 'headphones';
    noiseLabel = 'Bajo (entorno silencioso)';
  } else if (avgRms >= 0.023) {
    recommendedPreset = 'car_highway';
    noiseLabel = 'Alto (motor fuerte, ruta o viento)';
  }

  const calibratedGateThreshold = Number(
    Math.min(0.055, Math.max(0.006, p90Rms * 1.45)).toFixed(4)
  );

  return {
    avgRms,
    p90Rms,
    noiseLabel,
    recommendedPreset,
    calibratedGateThreshold,
  };
}

export class AudioEngine {
  constructor() {
    this.captureCtx = null;
    this.playbackCtx = null;
    this.mediaStream = null;
    this.workletNode = null;
    this.scriptNode = null;
    this.sourceNode = null;
    this.highpassNode = null;
    this.lowpassNode = null;
    this.silentGain = null;
    this.outputAnalyser = null;
    this.outputDataArray = null;
    this.activeSources = new Set();
    this.nextPlayTime = 0;
    this.inputRms = 0;
    this.muted = false;
    this.onPcmChunk = null;
    this.onPlaybackStateChange = null;
    this._isPlaying = false;
    this.noiseFilterLevel = 'medium';
    this.voiceSensitivity = 'balanced';
    this.echoCancellation = true;
    this.calibratedGateThreshold = null;
    this._gateHoldUntil = 0;
  }

  _getFilterPreset(level = this.noiseFilterLevel) {
    return NOISE_FILTER_OPTIONS.find((o) => o.id === level) || NOISE_FILTER_OPTIONS[2];
  }

  _getSensitivityPreset(level = this.voiceSensitivity) {
    return VOICE_SENSITIVITY_OPTIONS.find((o) => o.id === level) || VOICE_SENSITIVITY_OPTIONS[1];
  }

  updateAudioConfig(cfg = {}) {
    if (cfg.noiseFilterLevel !== undefined) {
      this.noiseFilterLevel = cfg.noiseFilterLevel || 'medium';
    }
    if (cfg.voiceSensitivity !== undefined) {
      this.voiceSensitivity = cfg.voiceSensitivity || 'balanced';
    }
    if (cfg.calibratedGateThreshold !== undefined) {
      this.calibratedGateThreshold = cfg.calibratedGateThreshold;
    }
    this.setNoiseFilterLevel(this.noiseFilterLevel);
  }

  setNoiseFilterLevel(level) {
    this.noiseFilterLevel = level || 'medium';
    const preset = this._getFilterPreset(this.noiseFilterLevel);
    if (this.captureCtx && this.highpassNode) {
      this.highpassNode.frequency.setTargetAtTime(
        preset.highpassHz > 0 ? preset.highpassHz : 10,
        this.captureCtx.currentTime,
        0.02
      );
    }
    if (this.captureCtx && this.lowpassNode) {
      const nyquistSafe = Math.min(20000, this.captureCtx.sampleRate * 0.48);
      this.lowpassNode.frequency.setTargetAtTime(
        preset.lowpassHz > 0 ? preset.lowpassHz : nyquistSafe,
        this.captureCtx.currentTime,
        0.02
      );
    }
  }

  _applyNoiseGate(pcmBuffer, rms) {
    const filterPreset = this._getFilterPreset();
    const sensPreset = this._getSensitivityPreset();
    const baseThreshold =
      typeof this.calibratedGateThreshold === 'number' && this.calibratedGateThreshold > 0
        ? this.calibratedGateThreshold
        : filterPreset.gateThreshold;

    if (!baseThreshold || baseThreshold <= 0) {
      return { buffer: pcmBuffer, gatedRms: rms };
    }

    const effectiveThreshold = baseThreshold * (sensPreset.thresholdMultiplier || 1);
    const effectiveHangover = Math.max(
      260,
      (filterPreset.hangoverMs || 450) + (sensPreset.hangoverOffsetMs || 0)
    );

    const now = performance.now();
    if (rms >= effectiveThreshold) {
      this._gateHoldUntil = now + effectiveHangover;
      return { buffer: pcmBuffer, gatedRms: rms };
    }
    if (now <= this._gateHoldUntil) {
      return { buffer: pcmBuffer, gatedRms: rms };
    }
    // Below ambient noise floor: send silence frames so Gemini VAD detects clean end-of-speech
    const silent = new Int16Array(pcmBuffer.byteLength / 2);
    return { buffer: silent.buffer, gatedRms: 0 };
  }

  /**
   * Must be invoked inside a user gesture handler on mobile Safari/Chrome.
   */
  unlockAudioContexts() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!this.playbackCtx) {
      this.playbackCtx = new AudioCtx({ sampleRate: 24000 });
      this.outputAnalyser = this.playbackCtx.createAnalyser();
      this.outputAnalyser.fftSize = 256;
      this.outputAnalyser.connect(this.playbackCtx.destination);
      this.outputDataArray = new Uint8Array(this.outputAnalyser.frequencyBinCount);
    }
    if (this.playbackCtx.state === 'suspended') {
      this.playbackCtx.resume().catch(() => {});
    }
    if (!this.captureCtx) {
      this.captureCtx = new AudioCtx();
    }
    if (this.captureCtx.state === 'suspended') {
      this.captureCtx.resume().catch(() => {});
    }
  }

  async startCapture(onPcmChunk, options = {}) {
    this.onPcmChunk = onPcmChunk;
    this.noiseFilterLevel = options.noiseFilterLevel || this.noiseFilterLevel || 'medium';
    this.voiceSensitivity = options.voiceSensitivity || this.voiceSensitivity || 'balanced';
    this.echoCancellation = options.echoCancellation !== false;
    this.calibratedGateThreshold =
      typeof options.calibratedGateThreshold === 'number' ? options.calibratedGateThreshold : null;
    this._gateHoldUntil = 0;
    this.unlockAudioContexts();

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Tu navegador no permite acceso al micrófono (se requiere HTTPS o localhost).');
    }

    this.mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: this.echoCancellation,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });

    if (this.captureCtx.state === 'suspended') {
      await this.captureCtx.resume();
    }

    const preset = this._getFilterPreset();
    this.sourceNode = this.captureCtx.createMediaStreamSource(this.mediaStream);

    this.highpassNode = this.captureCtx.createBiquadFilter();
    this.highpassNode.type = 'highpass';
    this.highpassNode.Q.value = 0.7;
    this.highpassNode.frequency.value = preset.highpassHz > 0 ? preset.highpassHz : 10;

    this.lowpassNode = this.captureCtx.createBiquadFilter();
    this.lowpassNode.type = 'lowpass';
    this.lowpassNode.Q.value = 0.7;
    const nyquistSafe = Math.min(20000, this.captureCtx.sampleRate * 0.48);
    this.lowpassNode.frequency.value = preset.lowpassHz > 0 ? preset.lowpassHz : nyquistSafe;

    this.sourceNode.connect(this.highpassNode);
    this.highpassNode.connect(this.lowpassNode);

    this.silentGain = this.captureCtx.createGain();
    this.silentGain.gain.value = 0;

    // Try AudioWorklet first; fall back to ScriptProcessorNode if blocked
    let usedWorklet = false;
    if (this.captureCtx.audioWorklet) {
      try {
        const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' });
        const url = URL.createObjectURL(blob);
        await this.captureCtx.audioWorklet.addModule(url);
        URL.revokeObjectURL(url);

        this.workletNode = new AudioWorkletNode(this.captureCtx, 'pcm-capture-processor');
        this.workletNode.port.onmessage = (event) => {
          const { pcm, rms } = event.data;
          const { buffer, gatedRms } = this._applyNoiseGate(pcm, rms);
          this.inputRms = this.muted ? 0 : gatedRms;
          if (!this.muted && this.onPcmChunk) {
            this.onPcmChunk(buffer, gatedRms);
          }
        };
        this.lowpassNode.connect(this.workletNode);
        this.workletNode.connect(this.silentGain);
        this.silentGain.connect(this.captureCtx.destination);
        usedWorklet = true;
      } catch (err) {
        console.warn('AudioWorklet fallback:', err);
      }
    }

    if (!usedWorklet) {
      const ratio = this.captureCtx.sampleRate / 16000;
      let phase = 0;
      const pending = [];
      this.scriptNode = this.captureCtx.createScriptProcessor(4096, 1, 1);
      this.scriptNode.onaudioprocess = (e) => {
        const channel = e.inputBuffer.getChannelData(0);
        let sumSq = 0;
        for (let i = 0; i < channel.length; i++) sumSq += channel[i] * channel[i];
        const rms = Math.sqrt(sumSq / channel.length);

        while (phase < channel.length) {
          const idx = Math.floor(phase);
          const s = Math.max(-1, Math.min(1, channel[idx]));
          pending.push(s < 0 ? s * 0x8000 : s * 0x7fff);
          phase += ratio;
        }
        phase -= channel.length;

        while (pending.length >= 1600) {
          const chunk = new Int16Array(pending.splice(0, 1600));
          const { buffer, gatedRms } = this._applyNoiseGate(chunk.buffer, rms);
          this.inputRms = this.muted ? 0 : gatedRms;
          if (!this.muted && this.onPcmChunk) {
            this.onPcmChunk(buffer, gatedRms);
          }
        }
      };
      this.lowpassNode.connect(this.scriptNode);
      this.scriptNode.connect(this.silentGain);
      this.silentGain.connect(this.captureCtx.destination);
    }
  }

  enqueuePcm24kBase64(base64) {
    if (!this.playbackCtx || !base64) return;
    if (this.playbackCtx.state === 'suspended') {
      this.playbackCtx.resume().catch(() => {});
    }

    const int16 = base64ToInt16Array(base64);
    if (!int16.length) return;

    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) {
      float32[i] = int16[i] / 32768;
    }

    const buffer = this.playbackCtx.createBuffer(1, float32.length, 24000);
    buffer.copyToChannel(float32, 0);

    const source = this.playbackCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.outputAnalyser);

    const now = this.playbackCtx.currentTime;
    const startAt = Math.max(now + 0.02, this.nextPlayTime);
    this.nextPlayTime = startAt + buffer.duration;

    this.activeSources.add(source);
    if (!this._isPlaying) {
      this._isPlaying = true;
      this.onPlaybackStateChange?.(true);
    }

    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this._isPlaying = false;
        this.onPlaybackStateChange?.(false);
      }
    };

    source.start(startAt);
  }

  flushPlayback() {
    for (const source of this.activeSources) {
      try {
        source.stop();
      } catch {}
    }
    this.activeSources.clear();
    if (this.playbackCtx) {
      this.nextPlayTime = this.playbackCtx.currentTime;
    }
    if (this._isPlaying) {
      this._isPlaying = false;
      this.onPlaybackStateChange?.(false);
    }
  }

  isPlayingOutput() {
    return this._isPlaying;
  }

  getOutputRms() {
    if (!this._isPlaying || !this.outputAnalyser || !this.outputDataArray) return 0;
    this.outputAnalyser.getByteTimeDomainData(this.outputDataArray);
    let sumSq = 0;
    for (let i = 0; i < this.outputDataArray.length; i++) {
      const norm = (this.outputDataArray[i] - 128) / 128;
      sumSq += norm * norm;
    }
    return Math.sqrt(sumSq / this.outputDataArray.length);
  }

  getInputRms() {
    return this.muted ? 0 : this.inputRms;
  }

  setMuted(muted) {
    this.muted = !!muted;
    if (this.muted) this.inputRms = 0;
  }

  stop() {
    this.flushPlayback();
    this.inputRms = 0;
    this.onPcmChunk = null;

    if (this.workletNode) {
      try {
        this.workletNode.disconnect();
      } catch {}
      this.workletNode = null;
    }
    if (this.scriptNode) {
      try {
        this.scriptNode.disconnect();
      } catch {}
      this.scriptNode = null;
    }
    if (this.lowpassNode) {
      try {
        this.lowpassNode.disconnect();
      } catch {}
      this.lowpassNode = null;
    }
    if (this.highpassNode) {
      try {
        this.highpassNode.disconnect();
      } catch {}
      this.highpassNode = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {}
      this.sourceNode = null;
    }
    if (this.silentGain) {
      try {
        this.silentGain.disconnect();
      } catch {}
      this.silentGain = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }
  }
}
