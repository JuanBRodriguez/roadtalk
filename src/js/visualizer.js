/**
 * Automotive cockpit acoustic waveform & horizon visualizer.
 * Renders a smooth, low-glare, 60fps reactive wave on Canvas.
 */
export class CockpitVisualizer {
  constructor(canvas, getEnergyFn, getThemeFn) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.getEnergy = getEnergyFn;
    this.getTheme = getThemeFn;
    this.rafId = null;
    this.phase = 0;
    this.smoothLevel = 0.08;
    this.currentState = 'idle';
  }

  setState(state) {
    this.currentState = state;
  }

  start() {
    this.stop();
    const render = () => {
      this._draw();
      this.rafId = requestAnimationFrame(render);
    };
    this.rafId = requestAnimationFrame(render);
  }

  stop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  _draw() {
    const canvas = this.canvas;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);

    const w = rect.width;
    const h = rect.height;
    const cx = w / 2;
    const cy = h / 2;

    ctx.clearRect(0, 0, w, h);

    const { source, level } = this.getEnergy ? this.getEnergy() : { source: 'idle', level: 0 };
    const target = this.currentState === 'thinking' ? 0.25 : Math.max(0.05, level || 0);
    this.smoothLevel += (target - this.smoothLevel) * 0.14;
    this.phase += 0.045 + this.smoothLevel * 0.06;

    const isLight = this.getTheme?.() === 'light';

    // Palette aligned with cockpit instrumentation (warm amber for AI, emerald for Driver, slate for thinking)
    let primary = '#F59E0B';
    let secondary = 'rgba(245, 158, 11, 0.22)';
    if (this.currentState === 'listening' || source === 'user') {
      primary = isLight ? '#059669' : '#34D399';
      secondary = isLight ? 'rgba(5, 150, 105, 0.18)' : 'rgba(52, 211, 153, 0.2)';
    } else if (this.currentState === 'speaking' || source === 'ai') {
      primary = isLight ? '#D97706' : '#F59E0B';
      secondary = isLight ? 'rgba(217, 119, 6, 0.2)' : 'rgba(245, 158, 11, 0.24)';
    } else if (this.currentState === 'thinking' || this.currentState === 'connecting') {
      primary = isLight ? '#0284C7' : '#38BDF8';
      secondary = isLight ? 'rgba(2, 132, 199, 0.18)' : 'rgba(56, 189, 248, 0.2)';
    } else if (this.currentState === 'paused') {
      primary = isLight ? '#64748B' : '#73828E';
      secondary = isLight ? 'rgba(100, 116, 139, 0.14)' : 'rgba(115, 130, 142, 0.16)';
    }

    // Subtle acoustic halo behind bars
    const haloRadius = Math.min(w, h) * (0.28 + this.smoothLevel * 0.16);
    const radial = ctx.createRadialGradient(cx, cy, 4, cx, cy, haloRadius * 1.4);
    radial.addColorStop(0, secondary);
    radial.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = radial;
    ctx.beginPath();
    ctx.arc(cx, cy, haloRadius * 1.4, 0, Math.PI * 2);
    ctx.fill();

    // Horizon road arc
    ctx.strokeStyle = isLight ? 'rgba(17, 20, 23, 0.12)' : 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(w * 0.08, cy + 16);
    ctx.quadraticCurveTo(cx, cy - 10, w * 0.92, cy + 16);
    ctx.stroke();

    // Precision tactile EQ bars (29 bars across width, mirrored taper)
    const barCount = 29;
    const usableW = Math.min(w * 0.84, 380);
    const startX = cx - usableW / 2;
    const step = usableW / (barCount - 1);
    const maxBarH = h * 0.62;

    for (let i = 0; i < barCount; i++) {
      const norm = i / (barCount - 1); // 0..1
      const distCenter = Math.abs(norm - 0.5) * 2; // 0 at center, 1 at edges
      const envelope = Math.pow(Math.cos(distCenter * Math.PI * 0.5), 1.35);

      const wave1 = Math.sin(this.phase * 1.5 + i * 0.45);
      const wave2 = Math.cos(this.phase * 0.9 - i * 0.32);
      const organic = (wave1 * 0.6 + wave2 * 0.4) * 0.5 + 0.5;

      const baseIdle = this.currentState === 'paused' ? 0.06 : 0.12;
      const barH = Math.max(
        5,
        maxBarH * envelope * (baseIdle + this.smoothLevel * (0.45 + organic * 0.72))
      );

      const x = startX + i * step;
      const y = cy - barH / 2;
      const barW = 4;

      ctx.fillStyle = primary;
      ctx.globalAlpha = 0.32 + envelope * 0.68;
      ctx.beginPath();
      ctx.roundRect(x - barW / 2, y, barW, barH, 3);
      ctx.fill();
    }

    ctx.restore();
  }
}
