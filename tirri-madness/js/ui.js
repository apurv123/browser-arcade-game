// HUD, Tirri-style circular minimap, shift transitions and overlays.
// Rendering is driven by main.js each frame; this module only touches DOM and
// the minimap canvas.

import {
  WORLD, CENTER, ROUNDABOUT, ROAD, OUTER_LOOP, SHIFTS, COMBO, PASSENGER, LEAF, ENDLESS, TAU,
} from './constants.js';

// ---------------------------------------------------------------------------
// Sound manager (MP3 loops/one-shots + tiny WebAudio cue synth)
// ---------------------------------------------------------------------------

const SFX_FILES = ['horn', 'kick', 'scratch', 'siren'];

export class SoundManager {
  constructor() {
    this.enabled = true;
    this.unlocked = false;
    this.loops = { scratch: false, siren: false };
    this.elements = {};
    this.loopVolumes = { scratch: 0.42, siren: 0.34 };
    this.ctx = null;
  }

  /** Call from a user gesture (Play / Play Again / Resume). */
  unlock() {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    this.unlocked = true;
    for (const name of SFX_FILES) {
      const audio = new Audio(`assets/sfx/${name}.mp3`);
      audio.preload = 'auto';
      if (name === 'scratch' || name === 'siren') {
        audio.loop = true;
        audio.volume = this.loopVolumes[name];
      }
      this.elements[name] = audio;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      try { this.ctx = new AudioCtx(); } catch { this.ctx = null; }
    }
    this.applyLoops();
  }

  setEnabled(enabled) {
    this.enabled = !!enabled;
    if (!this.enabled) {
      // Silence everything immediately, including one-shots that are mid-play.
      for (const name of Object.keys(this.elements)) {
        try { this.elements[name].pause(); } catch { /* ignore */ }
      }
    } else {
      this.applyLoops();
    }
  }

  applyLoops() {
    for (const name of Object.keys(this.loops)) {
      const audio = this.elements[name];
      if (!audio) continue;
      if (this.loops[name] && this.enabled && this.unlocked) {
        const promise = audio.play();
        if (promise && promise.catch) promise.catch(() => {});
      } else {
        try { audio.pause(); } catch { /* ignore */ }
      }
    }
  }

  /** Start or stop a looping track. Safe to call every frame. */
  setLoop(name, active) {
    if (!(name in this.loops)) return;
    if (this.loops[name] === active) return;
    this.loops[name] = active;
    this.applyLoops();
  }

  /** One-shot MP3 sound. */
  play(name, { volume = 0.72, rate = 1 } = {}) {
    if (!this.enabled || !this.unlocked) return;
    const audio = this.elements[name];
    if (!audio) return;
    try {
      audio.pause();
      audio.currentTime = 0;
      audio.volume = Math.max(0, Math.min(1, volume));
      audio.playbackRate = rate;
      const promise = audio.play();
      if (promise && promise.catch) promise.catch(() => {});
    } catch { /* ignore */ }
  }

  /**
   * Short synthesised cue (no asset needed): pickup, drop, leaf, heat, slam,
   * kick, overheat, crash (wall impact), boom (explosion) and scream (pitched wail).
   * options: { pitch = 1, volume = 1, delay = 0 }.
   */
  cue(kind, { pitch = 1, volume = 1, delay = 0 } = {}) {
    if (!this.enabled || !this.unlocked || !this.ctx) return;
    const ctx = this.ctx;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const now = ctx.currentTime + 0.01 + Math.max(0, delay);

    if (kind === 'scream') {
      // A falling/rising "AAAH!": sawtooth lead + triangle harmonic with vibrato.
      try {
        const dur = 0.4 + Math.random() * 0.14;
        const base = (470 + Math.random() * 240) * pitch;
        const lead = ctx.createOscillator();
        const harm = ctx.createOscillator();
        const gain = ctx.createGain();
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        lead.type = 'sawtooth';
        lead.frequency.setValueAtTime(base * 0.74, now);
        lead.frequency.exponentialRampToValueAtTime(base * 1.34, now + 0.085);
        lead.frequency.exponentialRampToValueAtTime(base * 0.6, now + dur);
        harm.type = 'triangle';
        harm.frequency.setValueAtTime(base * 1.5, now);
        harm.frequency.exponentialRampToValueAtTime(base * 0.92, now + dur);
        lfo.type = 'sine';
        lfo.frequency.setValueAtTime(7.5, now);
        lfoGain.gain.setValueAtTime(base * 0.045, now);
        lfo.connect(lfoGain).connect(lead.frequency);
        const peak = 0.085 * Math.max(0.05, volume);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(peak, now + 0.028);
        gain.gain.setValueAtTime(peak, now + dur * 0.55);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        lead.connect(gain);
        harm.connect(gain);
        gain.connect(ctx.destination);
        lead.start(now);
        harm.start(now);
        lfo.start(now);
        lead.stop(now + dur + 0.03);
        harm.stop(now + dur + 0.03);
        lfo.stop(now + dur + 0.03);
      } catch { /* audio graph unavailable */ }
      return;
    }

    if (kind === 'crash') {
      // Metallic wall crunch: bright band-passed noise + a short square clank.
      try {
        const dur = 0.2;
        const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
        const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < len; i++) {
          const k = 1 - i / len;
          data[i] = (Math.random() * 2 - 1) * k * Math.sqrt(k);
        }
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1350 * pitch, now);
        filter.frequency.exponentialRampToValueAtTime(420 * pitch, now + dur);
        filter.Q.value = 1.4;
        const noiseGain = ctx.createGain();
        noiseGain.gain.setValueAtTime(0.3 * Math.max(0.05, volume), now);
        noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        src.connect(filter).connect(noiseGain).connect(ctx.destination);
        src.start(now);

        const clank = ctx.createOscillator();
        const clankGain = ctx.createGain();
        clank.type = 'square';
        clank.frequency.setValueAtTime(190 * pitch, now);
        clank.frequency.exponentialRampToValueAtTime(74 * pitch, now + 0.15);
        clankGain.gain.setValueAtTime(0.12 * Math.max(0.05, volume), now);
        clankGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);
        clank.connect(clankGain).connect(ctx.destination);
        clank.start(now);
        clank.stop(now + 0.19);
      } catch { /* audio graph unavailable */ }
      return;
    }

    if (kind === 'boom') {
      // Low thump + decaying filtered noise burst for the car explosion.
      try {
        const dur = 0.55;
        const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
        const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < len; i++) {
          const k = 1 - i / len;
          data[i] = (Math.random() * 2 - 1) * k * k;
        }
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(1500, now);
        filter.frequency.exponentialRampToValueAtTime(110, now + dur);
        const noiseGain = ctx.createGain();
        noiseGain.gain.setValueAtTime(0.3 * Math.max(0.05, volume), now);
        noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        src.connect(filter).connect(noiseGain).connect(ctx.destination);
        src.start(now);

        const thump = ctx.createOscillator();
        const thumpGain = ctx.createGain();
        thump.type = 'sine';
        thump.frequency.setValueAtTime(130, now);
        thump.frequency.exponentialRampToValueAtTime(32, now + 0.42);
        thumpGain.gain.setValueAtTime(0.38 * Math.max(0.05, volume), now);
        thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.46);
        thump.connect(thumpGain).connect(ctx.destination);
        thump.start(now);
        thump.stop(now + 0.48);
      } catch { /* audio graph unavailable */ }
      return;
    }

    const notes = {
      pickup: [[660, 0], [880, 0.08]],
      drop: [[523, 0], [659, 0.07], [784, 0.14], [1047, 0.21]],
      leaf: [[392, 0], [523, 0.07], [659, 0.14], [880, 0.21]],
      heat: [[220, 0], [330, 0.1]],
      overheat: [[760, 0], [760, 0.1]],
      slam: [[110, 0], [82, 0.06]],
      kick: [[180, 0]],
    }[kind];
    if (!notes) return;
    for (const [freq, at] of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = ['slam', 'heat', 'kick', 'overheat'].includes(kind) ? 'sawtooth' : 'triangle';
      const f = freq * pitch;
      osc.frequency.setValueAtTime(f, now + at);
      const dur = kind === 'slam' ? 0.16 : 0.13;
      gain.gain.setValueAtTime(0.0001, now + at);
      gain.gain.exponentialRampToValueAtTime(0.15 * Math.max(0.05, volume), now + at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + at + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + at);
      osc.stop(now + at + dur + 0.02);
    }
  }
}

const MINIMAP_SIZE = 140;
const MINIMAP_SCALE = MINIMAP_SIZE / WORLD.width;

const COMPASS_ARROWS = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'];

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function fmt(value) {
  return Math.round(value).toLocaleString('en-US');
}

function byId(id) {
  return document.getElementById(id);
}

function setText(el, text) {
  if (!el) return;
  if (el.__lastText !== text) {
    el.textContent = text;
    el.__lastText = text;
  }
}

export class UI {
  constructor() {
    this.el = {
      score: byId('score-value'),
      comboRow: byId('combo-row'),
      comboValue: byId('combo-value'),
      comboFill: byId('combo-fill'),
      shiftName: byId('shift-name'),
      shiftProgressLabel: byId('shift-progress-label'),
      shiftFill: byId('shift-fill'),
      rideCard: byId('ride-card'),
      rideTitle: byId('ride-title'),
      rideSub: byId('ride-sub'),
      minimap: byId('minimap'),
      toast: byId('toast'),
      leafMeter: byId('leaf-meter'),
      leafFill: byId('leaf-fill'),
      leafTime: byId('leaf-time'),
      gameOver: byId('game-over'),
      finalScore: byId('final-score'),
      finalShift: byId('final-shift'),
      finalCase: byId('final-case'),
      finalBest: byId('final-best'),
      finalBestRow: byId('final-best-row'),
      finalBestLabel: byId('final-best-label'),
      startScreen: byId('start-screen'),
      menuBest: byId('menu-best'),
      pauseScreen: byId('pause-screen'),
      pauseSub: byId('pause-sub'),
      settingsPanel: byId('settings-panel'),
      shiftBanner: byId('shift-banner'),
      bannerKicker: byId('shift-banner-kicker'),
      bannerTitle: byId('shift-banner-title'),
      bannerSub: byId('shift-banner-sub'),
    };
    this.settingRows = Array.from(document.querySelectorAll('[data-setting]'));
    this.minimapCtx = this.el.minimap ? this.el.minimap.getContext('2d') : null;
    this.minimapDpr = 0;
    this._toastTimer = 0;
    this._bannerTimer = 0;
  }

  focusIn(root, selector) {
    if (!root) return;
    const target = selector ? root.querySelector(selector) : root;
    if (target && typeof target.focus === 'function') {
      try { target.focus({ preventScroll: true }); } catch { target.focus(); }
    }
  }

  releaseFocus(root) {
    if (!root) return;
    const active = document.activeElement;
    if (active && root.contains(active) && typeof active.blur === 'function') active.blur();
  }

  setBest(best) {
    setText(this.el.menuBest, fmt(Math.max(0, Math.round(best || 0))));
  }

  /** Show/hide the start menu and mirror the persisted best score. */
  showStart(show, { best = null, focus = true } = {}) {
    const el = this.el.startScreen;
    if (!el) return;
    if (best !== null) this.setBest(best);
    el.hidden = !show;
    if (show && focus) this.focusIn(el, '#btn-start');
    if (!show) this.releaseFocus(el);
  }

  /** Show/hide the pause dialog. */
  showPause(show, { score = 0, shiftLevel = 1, focus = true } = {}) {
    const el = this.el.pauseScreen;
    if (!el) return;
    if (show) {
      setText(
        this.el.pauseSub,
        `Shift ${shiftLevel} · ${fmt(score)} pts banked. Take a chai break — the city can wait.`,
      );
    }
    el.hidden = !show;
    if (show && focus) this.focusIn(el, '#btn-resume');
    if (!show) this.releaseFocus(el);
  }

  /** Show/hide the settings dialog. */
  showSettings(show, { focus = true } = {}) {
    const el = this.el.settingsPanel;
    if (!el) return;
    el.hidden = !show;
    if (show && focus) this.focusIn(el, '#setting-audio');
    if (!show) this.releaseFocus(el);
  }

  /** Reflect the active settings on the three role="switch" rows. */
  syncSettings(settings) {
    for (const row of this.settingRows) {
      const key = row.dataset.setting;
      const on = !!(settings && settings[key]);
      row.setAttribute('aria-checked', on ? 'true' : 'false');
      row.classList.toggle('is-on', on);
    }
  }

  /** Big center-screen shift / endless escalation banner. */
  showShiftBanner({ kicker = 'SHIFT UP', title = '', sub = '', tone = 'shift', duration = 3000 } = {}) {
    const el = this.el.shiftBanner;
    if (!el) return;
    setText(this.el.bannerKicker, kicker);
    setText(this.el.bannerTitle, title);
    setText(this.el.bannerSub, sub);
    el.dataset.tone = tone;
    el.classList.remove('is-visible');
    // Restart the CSS entrance animation on consecutive banners.
    void el.offsetWidth;
    el.classList.add('is-visible');
    window.clearTimeout(this._bannerTimer);
    this._bannerTimer = window.setTimeout(() => {
      el.classList.remove('is-visible');
    }, duration);
  }

  hideShiftBanner() {
    window.clearTimeout(this._bannerTimer);
    if (this.el.shiftBanner) this.el.shiftBanner.classList.remove('is-visible');
  }

  /** Update the top-left score/combo/shift panel and the ride status card. */
  updateHud(game, player) {
    const score = Math.max(0, Math.round(game.score));
    setText(this.el.score, fmt(score));

    // Combo: integer multiplier 1..5 plus a fractional progress toward next x.
    const combo = clamp(game.comboMultiplier || 1, 1, COMBO.max);
    const progress = combo >= COMBO.max ? 1 : clamp(game.comboProgress || 0, 0, 1);
    setText(this.el.comboValue, `x${combo}`);
    if (this.el.comboRow) {
      this.el.comboRow.classList.toggle('is-hot', combo > 1 || progress > 0.02);
    }
    if (this.el.comboFill) {
      const fill = ((combo - 1 + progress) / (COMBO.max - 1)) * 100;
      this.el.comboFill.style.width = `${clamp(fill, 0, 100).toFixed(1)}%`;
    }

    // Shift progress (relative to previous shift's cumulative target).
    const idx = clamp((game.shiftLevel || 1) - 1, 0, SHIFTS.length - 1);
    const shift = SHIFTS[idx];
    const prevTarget = idx > 0 ? SHIFTS[idx - 1].target : 0;
    let progressShift = 1;
    if (Number.isFinite(shift.target)) {
      progressShift = clamp((score - prevTarget) / (shift.target - prevTarget), 0, 1);
    }
    setText(this.el.shiftName, `SHIFT ${shift.level}/4 · ${shift.name}`);
    if (Number.isFinite(shift.target)) {
      setText(this.el.shiftProgressLabel, `${fmt(score)} / ${fmt(shift.target)}`);
    } else {
      const heatTier = Math.floor(Math.max(0, score - SHIFTS[2].target) / ENDLESS.heatStep);
      setText(this.el.shiftProgressLabel, `${fmt(score)} · HEAT ${heatTier + 1}`);
    }
    if (this.el.shiftFill) {
      this.el.shiftFill.style.width = `${(progressShift * 100).toFixed(1)}%`;
      this.el.shiftFill.classList.toggle('is-endless', !Number.isFinite(shift.target));
    }

    // Green Leaf high-state countdown.
    const high = player.highTimer > 0;
    if (this.el.leafMeter) this.el.leafMeter.classList.toggle('is-active', high);
    if (high) {
      const ratio = clamp(player.highTimer / LEAF.duration, 0, 1);
      if (this.el.leafFill) this.el.leafFill.style.width = `${(ratio * 100).toFixed(1)}%`;
      setText(this.el.leafTime, `${player.highTimer.toFixed(1)}s`);
    }

    // Ride card.
    const card = this.el.rideCard;
    if (player.hasPassenger && game.beacon) {
      if (card) card.classList.add('is-drop');
      setText(this.el.rideTitle, 'PASSENGER ON BOARD');
      const dx = game.beacon.x - player.x;
      const dy = game.beacon.y - player.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= PASSENGER.dropoffRadius) {
        setText(this.el.rideSub, 'Drop-off now — hit the red square!');
      } else {
        const dir = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
        const arrow = COMPASS_ARROWS[((dir % 8) + 8) % 8];
        const metres = Math.max(1, Math.round((dist - PASSENGER.dropoffRadius) / 4));
        setText(this.el.rideSub, `${arrow} ${metres} m to the red drop beacon`);
      }
    } else {
      if (card) card.classList.remove('is-drop');
      setText(this.el.rideTitle, 'LOOKING FOR A FARE');
      setText(this.el.rideSub, 'Yellow rings mark passengers at the curb');
    }
  }

  clearToast() {
    window.clearTimeout(this._toastTimer);
    if (this.el.toast) this.el.toast.classList.remove('is-visible');
  }

  /** Reveal the frozen-frame CHAL THANA game-over stamp. */
  showGameOver({ score = 0, shiftLevel = 1, best = 0, newBest = false } = {}) {
    const el = this.el;
    if (!el.gameOver) return;
    const finalScore = Math.max(0, Math.round(score));
    setText(el.finalScore, fmt(finalScore));
    setText(el.finalShift, `${shiftLevel} / 4`);
    setText(el.finalCase, `PCR-${String(finalScore).padStart(4, '0').slice(-5)}`);
    setText(el.finalBest, fmt(Math.max(finalScore, best)));
    setText(el.finalBestLabel, newBest ? 'NEW BEST SCORE!' : 'BEST SCORE');
    if (el.finalBestRow) el.finalBestRow.classList.toggle('is-record', !!newBest);
    el.gameOver.hidden = false;
    this.focusIn(el.gameOver, '#btn-restart');
  }

  hideGameOver() {
    if (this.el.gameOver) {
      this.releaseFocus(this.el.gameOver);
      this.el.gameOver.hidden = true;
    }
  }

  /** Brief centered toast message (also used for shift announcements). */
  showToast(message, tone = 'info', duration = 1800) {
    const el = this.el.toast;
    if (!el) return;
    el.textContent = message;
    el.dataset.tone = tone;
    el.classList.add('is-visible');
    window.clearTimeout(this._toastTimer);
    this._toastTimer = window.setTimeout(() => {
      el.classList.remove('is-visible');
    }, duration);
  }

  /**
   * Draw the 140x140 circular Tirri-style minimap.
   * data: { game, player, time }
   */
  renderMinimap(game, player, time = performance.now()) {
    const canvas = this.el.minimap;
    const ctx = this.minimapCtx;
    if (!canvas || !ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (this.minimapDpr !== dpr) {
      canvas.width = Math.round(MINIMAP_SIZE * dpr);
      canvas.height = Math.round(MINIMAP_SIZE * dpr);
      this.minimapDpr = dpr;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, MINIMAP_SIZE, MINIMAP_SIZE);

    const S = MINIMAP_SCALE;
    const c = MINIMAP_SIZE / 2;
    const mx = (x) => x * S;
    const my = (y) => y * S;

    // Circular clip: ctx.arc(70, 70, 70, 0, PI*2).
    ctx.save();
    ctx.beginPath();
    ctx.arc(70, 70, 70, 0, Math.PI * 2);
    ctx.clip();

    // Background.
    ctx.fillStyle = '#0e181e';
    ctx.fillRect(0, 0, MINIMAP_SIZE, MINIMAP_SIZE);
    // Subtle grid.
    ctx.strokeStyle = 'rgba(255,255,255,0.035)';
    ctx.lineWidth = 1;
    for (let i = 10; i < MINIMAP_SIZE; i += 10) {
      ctx.beginPath();
      ctx.moveTo(i, 0); ctx.lineTo(i, MINIMAP_SIZE);
      ctx.moveTo(0, i); ctx.lineTo(MINIMAP_SIZE, i);
      ctx.stroke();
    }

    // Road network schematic.
    const road = '#5d6f7a';
    const roadLight = 'rgba(216, 230, 236, 0.32)';

    // Outer service loop.
    ctx.strokeStyle = '#334650';
    ctx.lineWidth = OUTER_LOOP.width * S + 4;
    ctx.beginPath();
    ctx.arc(c, c, OUTER_LOOP.radius * S, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = road;
    ctx.lineWidth = OUTER_LOOP.width * S;
    ctx.beginPath();
    ctx.arc(c, c, OUTER_LOOP.radius * S, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = roadLight;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.arc(c, c, OUTER_LOOP.radius * S, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);

    // Cardinal roads.
    ctx.fillStyle = '#334650';
    const halfRoadPx = ROAD.halfWidth * S;
    ctx.fillRect(c - halfRoadPx - 2, 0, halfRoadPx * 2 + 4, MINIMAP_SIZE);
    ctx.fillRect(0, c - halfRoadPx - 2, MINIMAP_SIZE, halfRoadPx * 2 + 4);
    ctx.fillStyle = road;
    ctx.fillRect(c - halfRoadPx, 0, halfRoadPx * 2, MINIMAP_SIZE);
    ctx.fillRect(0, c - halfRoadPx, MINIMAP_SIZE, halfRoadPx * 2);

    // Roundabout ring and green island.
    ctx.fillStyle = '#334650';
    ctx.beginPath();
    ctx.arc(c, c, ROUNDABOUT.outerRadius * S + 2, 0, TAU);
    ctx.fill();
    ctx.fillStyle = road;
    ctx.beginPath();
    ctx.arc(c, c, ROUNDABOUT.outerRadius * S, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#2f7352';
    ctx.beginPath();
    ctx.arc(c, c, ROUNDABOUT.islandRadius * S, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#6fb7c4';
    ctx.beginPath();
    ctx.arc(c, c, 68 * S, 0, TAU);
    ctx.fill();

    // Roundabout lane divider.
    ctx.strokeStyle = roadLight;
    ctx.lineWidth = 1;
    ctx.setLineDash([2.5, 2.5]);
    ctx.beginPath();
    ctx.arc(c, c, 295 * S, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);

    // DMARC barricade markers at the four sealed exits.
    ctx.fillStyle = '#ffb703';
    const bw = 5;
    ctx.fillRect(c - bw / 2, 1, bw, 2.4);
    ctx.fillRect(c - bw / 2, MINIMAP_SIZE - 3.4, bw, 2.4);
    ctx.fillRect(1, c - bw / 2, 2.4, bw);
    ctx.fillRect(MINIMAP_SIZE - 3.4, c - bw / 2, 2.4, bw);

    const pulse = 0.5 + 0.5 * Math.sin(time * 0.006);

    // Waiting passengers: yellow dots.
    for (const p of game.waitingPassengers || []) {
      const px = mx(p.x);
      const py = my(p.y);
      ctx.fillStyle = `rgba(255, 209, 102, ${0.25 + pulse * 0.2})`;
      ctx.beginPath();
      ctx.arc(px, py, 5.2, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#ffd166';
      ctx.beginPath();
      ctx.arc(px, py, 2.7, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(20, 16, 6, 0.9)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Green Leaf power-ups: small leaf-green lozenges.
    for (const leaf of game.leaves || []) {
      if (!leaf.active) continue;
      const lx = mx(leaf.x);
      const ly = my(leaf.y);
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(-0.6);
      ctx.fillStyle = '#b9ff6a';
      ctx.beginPath();
      ctx.ellipse(0, 0, 4.2, 2.5, 0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(8, 44, 18, 0.9)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }

    // Active drop-off beacon: red square.
    if (game.beacon) {
      const bx = mx(game.beacon.x);
      const by = my(game.beacon.y);
      const size = 7 + pulse * 2.2;
      ctx.save();
      ctx.translate(bx, by);
      ctx.fillStyle = `rgba(255, 77, 94, ${0.28 + pulse * 0.26})`;
      ctx.fillRect(-size / 2 - 2, -size / 2 - 2, size + 4, size + 4);
      ctx.fillStyle = '#ff4d5e';
      ctx.fillRect(-size / 2, -size / 2, size, size);
      ctx.strokeStyle = 'rgba(46, 8, 14, 0.95)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(-size / 2, -size / 2, size, size);
      ctx.restore();
    }

    // Rival tirris: cyan dots (their vehicles are teal in the world too).
    for (const r of game.rivals || []) {
      if (!r.active) continue;
      const rx = mx(r.x);
      const ry = my(r.y);
      ctx.fillStyle = '#4de8ff';
      ctx.beginPath();
      ctx.arc(rx, ry, 3, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(4, 24, 34, 0.95)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Police PCR vans: flashing red/blue dots.
    const cops = game.police || [];
    for (let i = 0; i < cops.length; i++) {
      const van = cops[i];
      const vx = mx(van.x);
      const vy = my(van.y);
      const flash = Math.sin(time * 0.014 + i * 1.7) > 0;
      ctx.fillStyle = flash ? '#ff4d5a' : '#4d8bff';
      ctx.beginPath();
      ctx.arc(vx, vy, 5.4, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(vx, vy, 1.6, 0, TAU);
      ctx.fill();
    }

    // Player: white arrow rotated to facing.
    ctx.save();
    ctx.translate(mx(player.x), my(player.y));
    ctx.rotate(player.angle);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.beginPath();
    ctx.arc(1.5, 2, 7.2, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = 'rgba(8, 16, 20, 0.95)';
    ctx.lineWidth = 1.6;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(8.4, 0);
    ctx.lineTo(-5.2, -5.1);
    ctx.lineTo(-2.3, 0);
    ctx.lineTo(-5.2, 5.1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // North marker.
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.font = '800 8px Bahnschrift, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', 70, 11);

    ctx.restore();

    // Rim ring + north tick.
    ctx.strokeStyle = 'rgba(255,255,255,0.42)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(70, 70, 68.6, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(70, 70, 67.2, -Math.PI / 2 - 0.08, -Math.PI / 2 + 0.08);
    ctx.stroke();
  }
}
