/* Royal 21 — audio.js
   All sound is synthesised with the Web Audio API: no audio files needed.
   Sound effects and the background music loop are controlled independently. */
(function (global) {
  'use strict';

  let ctx = null, master = null, sfxBus = null, musicGain = null, musicBus = null, noiseBuf = null;
  let sfxOn = true, wantMusic = false, volume = 0.7;
  let musicTimer = null, step = 0, nextTime = 0;

  const BPM = 84, BEAT = 60 / BPM, EIGHTH = BEAT / 2;
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

  function ensure() {
    if (ctx) return ctx;
    const AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) return null;
    try { ctx = new AC(); } catch (e) { return null; }
    master = ctx.createGain();
    master.gain.value = volume;
    master.connect(ctx.destination);
    sfxBus = ctx.createGain();
    sfxBus.gain.value = 0.9;
    sfxBus.connect(master);
    musicGain = ctx.createGain();
    musicGain.gain.value = 0;
    musicGain.connect(master);
    musicBus = ctx.createBiquadFilter();
    musicBus.type = 'lowpass';
    musicBus.frequency.value = 2600;
    musicBus.connect(musicGain);
    const len = ctx.sampleRate;
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return ctx;
  }

  const when = (o) => (o.at !== undefined ? o.at : ctx.currentTime) + (o.start || 0);

  function tone(o) {
    const t = when(o);
    const dur = o.dur || 0.2, attack = o.attack || 0.005, release = o.release || 0.1;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.freq, t);
    if (o.slideTo) osc.frequency.exponentialRampToValueAtTime(o.slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.gain || 0.2, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + release);
    osc.connect(g);
    g.connect(o.dest || sfxBus);
    osc.start(t);
    osc.stop(t + dur + release + 0.03);
  }

  function noise(o) {
    const t = when(o);
    const dur = o.dur || 0.08;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = o.filter || 'bandpass';
    f.frequency.setValueAtTime(o.freq || 2000, t);
    if (o.slideTo) f.frequency.exponentialRampToValueAtTime(o.slideTo, t + dur);
    f.Q.value = o.q || 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(o.gain || 0.2, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(o.dest || sfxBus);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.03);
  }

  /* ---------- sound effects ---------- */
  const SFX = {
    deal() {
      noise({ dur: 0.07, gain: 0.55, freq: 3200, slideTo: 1200, q: 0.8 });
      tone({ freq: 150, type: 'sine', dur: 0.05, gain: 0.12, slideTo: 70 });
    },
    flip() {
      noise({ dur: 0.11, gain: 0.45, freq: 1800, slideTo: 5200, q: 0.6 });
    },
    shuffle() {
      for (let i = 0; i < 6; i++) noise({ start: i * 0.07, dur: 0.06, gain: 0.35, freq: 2500, slideTo: 900, q: 0.7 });
    },
    chip() {
      tone({ freq: 2400, type: 'triangle', dur: 0.04, gain: 0.18, release: 0.08 });
      tone({ freq: 3300, type: 'sine', start: 0.025, dur: 0.03, gain: 0.1, release: 0.07 });
      noise({ dur: 0.03, gain: 0.15, filter: 'highpass', freq: 4000 });
    },
    click() {
      tone({ freq: 900, type: 'square', dur: 0.015, gain: 0.035, release: 0.03 });
    },
    win() {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
        tone({ freq: f, type: 'triangle', start: i * 0.09, dur: 0.16, gain: 0.2, release: 0.28 }));
    },
    blackjack() {
      [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568].forEach((f, i) =>
        tone({ freq: f, type: 'triangle', start: i * 0.08, dur: 0.18, gain: 0.2, release: 0.4 }));
      [1568, 2093, 2637].forEach((f, i) =>
        tone({ freq: f, type: 'sine', start: 0.55 + i * 0.07, dur: 0.1, gain: 0.08, release: 0.35 }));
    },
    lose() {
      tone({ freq: 330, type: 'sawtooth', dur: 0.2, gain: 0.07, slideTo: 200, release: 0.2 });
      tone({ freq: 247, type: 'sawtooth', start: 0.18, dur: 0.3, gain: 0.07, slideTo: 130, release: 0.3 });
    },
    bust() {
      tone({ freq: 160, type: 'sawtooth', dur: 0.28, gain: 0.1, slideTo: 70, release: 0.25 });
      noise({ dur: 0.2, gain: 0.18, freq: 400, q: 0.5 });
    },
    push() {
      tone({ freq: 440, type: 'triangle', dur: 0.12, gain: 0.15, release: 0.15 });
      tone({ freq: 440, type: 'triangle', start: 0.16, dur: 0.12, gain: 0.15, release: 0.2 });
    }
  };

  function play(name) {
    if (!sfxOn || !SFX[name]) return;
    if (!ensure()) return;
    if (ctx.state === 'suspended') ctx.resume();
    try { SFX[name](); } catch (e) { /* audio must never break the game */ }
  }

  /* ---------- background music: a relaxed lounge loop ---------- */
  const PROG = [
    { root: 38, chord: [53, 57, 60, 62], mel: [69, 72, 74, 76, 77] },   // Dm7
    { root: 43, chord: [53, 59, 62, 67], mel: [67, 71, 74, 77, 79] },   // G7
    { root: 36, chord: [52, 55, 59, 64], mel: [67, 71, 72, 74, 76, 79] }, // Cmaj7
    { root: 45, chord: [55, 61, 64, 69], mel: [69, 71, 73, 76, 79] }    // A7
  ];

  function scheduleStep(s, t) {
    const ch = PROG[Math.floor(s / 8) % PROG.length];
    const inBar = s % 8, beat = inBar >> 1, off = inBar & 1;
    const dest = musicBus;

    if (!off) {
      const m = ch.root + [0, 7, 12, 7][beat];
      tone({ freq: mtof(m), type: 'sine', at: t, dur: BEAT * 0.85, gain: 0.3, attack: 0.01, release: 0.12, dest });
      tone({ freq: mtof(m) * 2, type: 'triangle', at: t, dur: BEAT * 0.5, gain: 0.05, release: 0.1, dest });
    }
    if (inBar === 0) {
      ch.chord.forEach((m, i) => {
        tone({ freq: mtof(m), type: 'triangle', at: t + i * 0.012, dur: BEAT * 3.4, gain: 0.032, attack: 0.25, release: 1.1, dest });
        tone({ freq: mtof(m) * 1.004, type: 'sine', at: t + i * 0.012, dur: BEAT * 3.4, gain: 0.028, attack: 0.3, release: 1.1, dest });
      });
    }
    if (inBar === 3 || inBar === 7) {
      ch.chord.forEach((m) =>
        tone({ freq: mtof(m), type: 'triangle', at: t, dur: 0.12, gain: 0.04, attack: 0.004, release: 0.25, dest }));
    }
    // soft brushes
    noise({ at: t, dur: 0.04, gain: off ? 0.012 : 0.02, filter: 'highpass', freq: 7000, dest: musicGain });
    if (inBar === 2 || inBar === 6) noise({ at: t, dur: 0.12, gain: 0.025, freq: 2400, q: 0.6, dest: musicGain });
    // sparse melody
    if (Math.random() < (off ? 0.2 : 0.28)) {
      const m = ch.mel[Math.floor(Math.random() * ch.mel.length)];
      const d = EIGHTH * (1 + Math.floor(Math.random() * 3));
      tone({ freq: mtof(m), type: 'sine', at: t, dur: d, gain: 0.07, attack: 0.01, release: 0.35, dest });
      tone({ freq: mtof(m) * 2, type: 'triangle', at: t, dur: d * 0.6, gain: 0.012, release: 0.25, dest });
    }
  }

  function pump() {
    if (!ctx) return;
    while (nextTime < ctx.currentTime + 0.3) {
      const swing = (step % 2 === 1) ? EIGHTH * 0.28 : 0;
      scheduleStep(step, nextTime + swing);
      nextTime += EIGHTH;
      step++;
    }
  }

  function startMusic() {
    if (musicTimer || !ctx) return;
    step = 0;
    nextTime = ctx.currentTime + 0.1;
    musicGain.gain.cancelScheduledValues(ctx.currentTime);
    musicGain.gain.setTargetAtTime(1, ctx.currentTime, 0.4);
    musicTimer = setInterval(pump, 60);
  }

  function stopMusic() {
    if (musicTimer) { clearInterval(musicTimer); musicTimer = null; }
    if (ctx) {
      musicGain.gain.cancelScheduledValues(ctx.currentTime);
      musicGain.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
    }
  }

  /* ---------- public API ---------- */

  /** Must be called from a user gesture at least once (browsers block audio otherwise). */
  function unlock() {
    if (!ensure()) return;
    if (ctx.state === 'suspended') {
      const p = ctx.resume();
      if (p && p.then) p.then(() => { if (wantMusic) startMusic(); });
    } else if (wantMusic) {
      startMusic();
    }
  }

  function setMusic(on) {
    wantMusic = !!on;
    if (!wantMusic) { stopMusic(); return; }
    if (ensure()) {
      if (ctx.state === 'running') startMusic();
      else if (ctx.state === 'suspended') ctx.resume().then(() => { if (wantMusic) startMusic(); }).catch(() => {});
    }
  }

  function setSfx(on) { sfxOn = !!on; }

  function setVolume(v) {
    volume = Math.max(0, Math.min(1, v));
    if (master) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.02);
  }

  // Pause everything while the tab is hidden.
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend();
    else if (sfxOn || wantMusic) ctx.resume();
  });

  // First interaction unlocks audio.
  ['pointerdown', 'keydown', 'touchstart'].forEach((ev) =>
    global.addEventListener(ev, unlock, { passive: true }));

  global.BJ = global.BJ || {};
  global.BJ.Sound = { play, unlock, setMusic, setSfx, setVolume };
})(window);
