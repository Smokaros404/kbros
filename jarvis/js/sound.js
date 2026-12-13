/* =========================================================
   SFX - synthesized interface sounds (Web Audio, no files)
   ========================================================= */
const SFX = (() => {
  let ctx = null;
  let master = null;
  let enabled = true;

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.22;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  // One shaped oscillator note with an optional pitch glide.
  function tone({ f = 880, f2 = null, dur = 0.08, type = 'sine', vol = 0.5, delay = 0, attack = 0.005 } = {}) {
    if (!enabled || !ensure()) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f, t0);
    if (f2) osc.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  function noise(dur = 0.3, vol = 0.15, delay = 0, freq = 2000) {
    if (!enabled || !ensure()) return;
    const t0 = ctx.currentTime + delay;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(bp).connect(g).connect(master);
    src.start(t0);
  }

  return {
    get ctx() { return ensure(); },
    setEnabled(v) { enabled = !!v; },
    unlock() { ensure(); },
    blip() { tone({ f: 1500, dur: 0.05, vol: 0.25 }); },
    click() { tone({ f: 2400, dur: 0.03, type: 'square', vol: 0.06 }); },
    listenOn() { tone({ f: 620, f2: 1240, dur: 0.12, vol: 0.35 }); tone({ f: 1860, dur: 0.08, vol: 0.18, delay: 0.1 }); },
    listenOff() { tone({ f: 1240, f2: 520, dur: 0.14, vol: 0.3 }); },
    think() { tone({ f: 900, dur: 0.04, vol: 0.12 }); tone({ f: 1350, dur: 0.04, vol: 0.12, delay: 0.07 }); },
    error() { tone({ f: 180, dur: 0.25, type: 'sawtooth', vol: 0.18 }); tone({ f: 140, dur: 0.3, type: 'sawtooth', vol: 0.15, delay: 0.12 }); },
    alert() {
      for (let i = 0; i < 3; i++) {
        tone({ f: 880, dur: 0.18, type: 'square', vol: 0.12, delay: i * 0.4 });
        tone({ f: 660, dur: 0.18, type: 'square', vol: 0.12, delay: i * 0.4 + 0.2 });
      }
    },
    alarm() {
      for (let i = 0; i < 4; i++) {
        [0, 0.12, 0.24].forEach((d) => tone({ f: 1760, dur: 0.08, type: 'square', vol: 0.12, delay: i * 0.8 + d }));
      }
    },
    boot() {
      // Low power-up hum, shimmer, then a confirmation chord.
      tone({ f: 55, f2: 220, dur: 2.2, type: 'sawtooth', vol: 0.12, attack: 0.4 });
      tone({ f: 110, f2: 440, dur: 2.2, type: 'sine', vol: 0.2, attack: 0.5 });
      noise(1.6, 0.06, 0.2, 3000);
      for (let i = 0; i < 10; i++) tone({ f: 1200 + i * 180, dur: 0.05, vol: 0.08, delay: 0.3 + i * 0.16 });
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone({ f, dur: 1.4, vol: 0.12, delay: 2.1 + i * 0.05, attack: 0.02 }));
    },
    whoosh() { noise(0.4, 0.12, 0, 1200); },
  };
})();
