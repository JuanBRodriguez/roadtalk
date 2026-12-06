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

export class AudioEngine {
  constructor() {
    this.captureCtx = null;
    this.playbackCtx = null;
    this.mediaStream = null;
    this.workletNode = null;
    this.scriptNode = null;
    this.sourceNode = null;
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

  async startCapture(onPcmChunk) {
    this.onPcmChunk = onPcmChunk;
    this.unlockAudioContexts();

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Tu navegador no permite acceso al micrófono (se requiere HTTPS o localhost).');
    }

    this.mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });

    if (this.captureCtx.state === 'suspended') {
      await this.captureCtx.resume();
    }

    this.sourceNode = this.captureCtx.createMediaStreamSource(this.mediaStream);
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
          this.inputRms = this.muted ? 0 : rms;
          if (!this.muted && this.onPcmChunk) {
            this.onPcmChunk(pcm, rms);
          }
        };
        this.sourceNode.connect(this.workletNode);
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
        this.inputRms = this.muted ? 0 : rms;

        while (phase < channel.length) {
          const idx = Math.floor(phase);
          const s = Math.max(-1, Math.min(1, channel[idx]));
          pending.push(s < 0 ? s * 0x8000 : s * 0x7fff);
          phase += ratio;
        }
        phase -= channel.length;

        while (pending.length >= 1600) {
          const chunk = new Int16Array(pending.splice(0, 1600));
          if (!this.muted && this.onPcmChunk) {
            this.onPcmChunk(chunk.buffer, rms);
          }
        }
      };
      this.sourceNode.connect(this.scriptNode);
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
