/* =========================================================
   HUD renderer - arc reactor core, heading tape, holo globe
   and voice waveform. Everything is drawn live on canvas.
   ========================================================= */
const HUD = (() => {
  const TAU = Math.PI * 2;
  const D2R = Math.PI / 180;

  const S = {
    mode: 'idle',            // idle | listening | thinking | speaking | alert | standby
    level: 0,                // smoothed audio energy 0..1
    analyser: null,
    freq: new Uint8Array(128),
    wave: new Uint8Array(256),
    speakEnergy: 0,
    rgb: [0, 212, 255],
    rgb2: [140, 240, 255],
    home: null,              // { lat, lon }
  };

  const canvases = {};
  const sizes = {};
  let rot = 0;
  let globeRot = 0;
  let heading = 0;
  let last = performance.now();
  const stats = { fps: 60, load: 0 };
  let fpsAcc = 0, fpsN = 0, loadAcc = 0;

  const col = (a) => `rgba(${S.rgb[0]},${S.rgb[1]},${S.rgb[2]},${a})`;
  const hot = (a) => `rgba(${S.rgb2[0]},${S.rgb2[1]},${S.rgb2[2]},${a})`;

  // ---------- canvas sizing ----------
  function register(id) {
    const el = document.getElementById(id);
    if (!el) return;
    canvases[id] = { el, ctx: el.getContext('2d') };
    const measure = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const r = el.getBoundingClientRect();
      const w = Math.max(1, Math.round(r.width * dpr));
      const h = Math.max(1, Math.round(r.height * dpr));
      if (el.width !== w || el.height !== h) { el.width = w; el.height = h; }
      sizes[id] = { w, h, dpr };
    };
    measure();
    if ('ResizeObserver' in window) new ResizeObserver(measure).observe(el);
    else window.addEventListener('resize', measure);
  }

  function readTheme() {
    const cs = getComputedStyle(document.body);
    const parse = (v) => v.split(',').map((n) => parseInt(n, 10) || 0);
    S.rgb = parse(cs.getPropertyValue('--c'));
    S.rgb2 = parse(cs.getPropertyValue('--c2'));
  }

  // ---------- audio ----------
  function updateAudio(dt, t) {
    let target = 0;
    if (S.analyser && (S.mode === 'listening' || S.mode === 'idle' || S.mode === 'standby')) {
      S.analyser.getByteFrequencyData(S.freq);
      S.analyser.getByteTimeDomainData(S.wave);
      let sum = 0;
      for (let i = 2; i < 64; i++) sum += S.freq[i];
      target = Math.min(1, (sum / 62 / 255) * 2.2);
    } else if (S.mode === 'speaking') {
      S.speakEnergy = Math.max(0.25, S.speakEnergy - dt * 1.2);
      const e = S.speakEnergy * (0.6 + 0.4 * Math.sin(t * 17) * Math.sin(t * 5.3));
      for (let i = 0; i < S.freq.length; i++) {
        const fall = Math.max(0, 1 - i / 70);
        S.freq[i] = Math.min(255, 255 * e * fall * (0.55 + 0.45 * Math.abs(Math.sin(t * 9 + i * 0.7) * Math.cos(t * 3.1 + i * 0.23))) + Math.random() * 25);
      }
      for (let i = 0; i < S.wave.length; i++) {
        const x = i / S.wave.length;
        const v = Math.sin(x * 40 + t * 30) * 0.5 + Math.sin(x * 97 - t * 22) * 0.3 + (Math.random() - 0.5) * 0.4;
        S.wave[i] = 128 + v * 90 * e;
      }
      target = e;
    } else {
      // idle shimmer
      for (let i = 0; i < S.freq.length; i++) S.freq[i] *= 0.9;
      for (let i = 0; i < S.wave.length; i++) S.wave[i] = 128 + Math.sin(i / 9 + t * 3) * 3;
      target = S.mode === 'thinking' ? 0.25 + 0.15 * Math.sin(t * 8) : 0.04;
    }
    S.level += (target - S.level) * Math.min(1, dt * 10);
  }

  // ---------- reactor ----------
  function lineRing(c, R1, R2, count, every, phase = 0) {
    c.beginPath();
    for (let i = 0; i < count; i++) {
      if (every && i % every !== 0) continue;
      const a = (i / count) * TAU + phase;
      const cs = Math.cos(a), sn = Math.sin(a);
      c.moveTo(cs * R1, sn * R1);
      c.lineTo(cs * R2, sn * R2);
    }
    c.stroke();
  }

  function drawReactor(dt, t) {
    const cv = canvases.reactor; if (!cv) return;
    const { w, h, dpr } = sizes.reactor;
    const c = cv.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, w, h);
    const R = Math.min(w, h) / 2 * 0.97;
    const lv = S.level;
    const m = S.mode;
    const spd = { thinking: 4.5, listening: 1.8, speaking: 1.5, standby: 0.2, alert: 2.5 }[m] || 1;
    rot += dt * spd;
    c.translate(w / 2, h / 2);
    c.globalAlpha = m === 'standby' ? 0.45 : 1;
    c.lineCap = 'butt';

    // A - outer tick ring (rotates slowly)
    c.save();
    c.rotate(rot * 0.03);
    c.strokeStyle = col(0.28); c.lineWidth = 1 * dpr;
    lineRing(c, R, R - R * 0.018, 180);
    c.strokeStyle = col(0.6); c.lineWidth = 1.3 * dpr;
    lineRing(c, R, R - R * 0.032, 180, 5);
    c.strokeStyle = hot(0.95); c.lineWidth = 2 * dpr;
    lineRing(c, R + R * 0.012, R - R * 0.05, 180, 15);
    // degree labels
    c.fillStyle = col(0.75);
    c.font = `${Math.round(R * 0.032)}px "Share Tech Mono", monospace`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let d = 0; d < 360; d += 30) {
      const a = d * D2R;
      c.save();
      c.rotate(a);
      c.translate(0, -R * 0.905);
      c.fillText(String(d).padStart(3, '0'), 0, 0);
      c.restore();
    }
    c.restore();

    // B - thin ring + orbiting markers
    c.strokeStyle = col(0.35); c.lineWidth = 1 * dpr;
    c.beginPath(); c.arc(0, 0, R * 0.865, 0, TAU); c.stroke();
    for (let k = 0; k < 3; k++) {
      const a = -rot * 0.25 + k * TAU / 3;
      c.save(); c.rotate(a); c.translate(R * 0.865, 0);
      c.fillStyle = hot(0.95);
      c.beginPath(); c.moveTo(-R * 0.018, 0); c.lineTo(R * 0.012, -R * 0.012); c.lineTo(R * 0.012, R * 0.012); c.closePath(); c.fill();
      c.restore();
    }

    // C - segmented glowing ring (counter-rotating)
    c.save();
    c.rotate(-rot * 0.06);
    c.shadowColor = col(1); c.shadowBlur = 10 * dpr;
    const segs = 36, gap = 0.035;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * TAU + gap, a1 = ((i + 1) / segs) * TAU - gap;
      const lit = (i % 3 === 0) || (i === Math.floor(((t * 4) % segs)));
      c.strokeStyle = lit ? hot(0.95) : col(0.35);
      c.lineWidth = R * (lit ? 0.045 : 0.035);
      c.beginPath(); c.arc(0, 0, R * 0.79, a0, a1); c.stroke();
    }
    c.restore();

    // D - audio spectrum ring
    c.save();
    c.rotate(-Math.PI / 2);
    const bars = 120, base = R * 0.63, span = R * 0.11;
    c.strokeStyle = hot(0.85); c.lineWidth = Math.max(1, R * 0.008);
    c.shadowColor = col(1); c.shadowBlur = 6 * dpr;
    c.beginPath();
    for (let i = 0; i < bars; i++) {
      const half = bars / 2;
      const idx = Math.floor((i < half ? i : bars - i) / half * 60) + 2;
      const v = S.freq[idx] / 255;
      const len = R * 0.008 + span * v * (0.6 + lv);
      const a = (i / bars) * TAU;
      const cs = Math.cos(a), sn = Math.sin(a);
      c.moveTo(cs * base, sn * base);
      c.lineTo(cs * (base + len), sn * (base + len));
    }
    c.stroke();
    c.restore();

    // E - three heavy partial arcs
    c.save();
    c.rotate(rot * 0.22);
    c.lineWidth = R * 0.028;
    c.shadowColor = col(1); c.shadowBlur = 14 * dpr;
    for (let k = 0; k < 3; k++) {
      const a0 = k * TAU / 3, a1 = a0 + TAU / 3 * 0.7;
      c.strokeStyle = col(0.75);
      c.beginPath(); c.arc(0, 0, R * 0.575, a0, a1); c.stroke();
      c.strokeStyle = hot(1);
      c.beginPath(); c.arc(0, 0, R * 0.575, a1 - 0.06, a1); c.stroke();
    }
    c.restore();

    // F - dashed ring
    c.save();
    c.rotate(-rot * 0.12);
    c.setLineDash([R * 0.012, R * 0.022]);
    c.strokeStyle = col(0.6); c.lineWidth = R * 0.012;
    c.beginPath(); c.arc(0, 0, R * 0.52, 0, TAU); c.stroke();
    c.setLineDash([]);
    c.restore();

    // G - radar sweep
    if (c.createConicGradient) {
      const sweepA = rot * 0.9;
      const g = c.createConicGradient(sweepA, 0, 0);
      g.addColorStop(0, col(0.32));
      g.addColorStop(0.12, col(0.0));
      g.addColorStop(1, col(0.0));
      c.fillStyle = g;
      c.beginPath(); c.arc(0, 0, R * 0.5, 0, TAU); c.fill();
      c.strokeStyle = hot(0.7); c.lineWidth = 1.2 * dpr;
      c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(sweepA) * R * 0.5, Math.sin(sweepA) * R * 0.5); c.stroke();
    }

    // H - arc reactor coil ring
    c.save();
    c.rotate(rot * 0.1);
    c.shadowColor = col(1); c.shadowBlur = 16 * dpr;
    const coils = 10;
    for (let i = 0; i < coils; i++) {
      c.save();
      c.rotate((i / coils) * TAU);
      const pulse = 0.55 + 0.45 * Math.max(lv * 1.5, Math.sin(t * 2 + i * 0.63) * 0.5 + 0.5) ;
      c.fillStyle = hot(Math.min(1, pulse));
      const x = R * 0.37, ww = R * 0.07, hh = R * 0.12;
      c.beginPath();
      c.moveTo(x, -hh / 2 * 0.8); c.lineTo(x + ww, -hh / 2); c.lineTo(x + ww, hh / 2); c.lineTo(x, hh / 2 * 0.8);
      c.closePath(); c.fill();
      c.restore();
    }
    c.restore();
    c.strokeStyle = col(0.9); c.lineWidth = R * 0.01;
    c.beginPath(); c.arc(0, 0, R * 0.455, 0, TAU); c.stroke();
    c.beginPath(); c.arc(0, 0, R * 0.355, 0, TAU); c.stroke();

    // I - thinking loader
    if (m === 'thinking') {
      c.save();
      c.rotate(t * 7);
      c.strokeStyle = hot(1); c.lineWidth = R * 0.018; c.shadowColor = col(1); c.shadowBlur = 18 * dpr;
      c.beginPath(); c.arc(0, 0, R * 0.32, 0, TAU * 0.28); c.stroke();
      c.beginPath(); c.arc(0, 0, R * 0.32, Math.PI, Math.PI + TAU * 0.28); c.stroke();
      c.restore();
    }

    // J - core glow
    const coreR = R * 0.33 * (1 + lv * 0.35);
    const g2 = c.createRadialGradient(0, 0, 0, 0, 0, coreR);
    g2.addColorStop(0, 'rgba(255,255,255,0.95)');
    g2.addColorStop(0.18, hot(0.7));
    g2.addColorStop(0.5, col(0.22));
    g2.addColorStop(1, col(0));
    c.fillStyle = g2;
    c.beginPath(); c.arc(0, 0, coreR, 0, TAU); c.fill();
    c.strokeStyle = col(0.5); c.lineWidth = 1 * dpr;
    c.setLineDash([2 * dpr, 4 * dpr]);
    c.beginPath(); c.arc(0, 0, R * 0.29, 0, TAU); c.stroke();
    c.setLineDash([]);

    // K - corner brackets framing the reactor
    c.strokeStyle = col(0.55); c.lineWidth = 1.5 * dpr;
    const b = R * 1.0, bl = R * 0.12;
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sy]) => {
      c.beginPath();
      c.moveTo(sx * b, sy * (b - bl)); c.lineTo(sx * b, sy * b); c.lineTo(sx * (b - bl), sy * b);
      c.stroke();
    });
    c.globalAlpha = 1;
  }

  // ---------- heading tape ----------
  const CARD = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  function drawTape(dt) {
    const cv = canvases.tape; if (!cv) return;
    const { w, h, dpr } = sizes.tape; if (w < 10) return;
    const c = cv.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, w, h);
    heading = (heading + dt * (S.mode === 'thinking' ? 20 : 2)) % 360;
    const pxPerDeg = w / 120;
    c.font = `${Math.round(10 * dpr)}px "Share Tech Mono", monospace`;
    c.textAlign = 'center';
    for (let d = Math.floor(heading - 62); d <= heading + 62; d++) {
      const x = w / 2 + (d - heading) * pxPerDeg;
      const dd = ((d % 360) + 360) % 360;
      const fade = 1 - Math.abs(x - w / 2) / (w / 2);
      if (dd % 5 !== 0) continue;
      const big = dd % 15 === 0;
      c.strokeStyle = col(0.7 * fade); c.lineWidth = 1 * dpr;
      c.beginPath(); c.moveTo(x, h * 0.55); c.lineTo(x, h * (big ? 0.95 : 0.78)); c.stroke();
      if (big) {
        c.fillStyle = (CARD[dd] ? hot(fade) : col(0.8 * fade));
        c.fillText(CARD[dd] || String(dd).padStart(3, '0'), x, h * 0.42);
      }
    }
    // centre caret
    c.fillStyle = hot(1);
    c.beginPath(); c.moveTo(w / 2, h * 0.55); c.lineTo(w / 2 - 5 * dpr, h); c.lineTo(w / 2 + 5 * dpr, h); c.closePath(); c.fill();
    c.strokeStyle = col(0.4);
    c.beginPath(); c.moveTo(0, h - 0.5 * dpr); c.lineTo(w, h - 0.5 * dpr); c.stroke();
  }

  // ---------- globe ----------
  const CITIES = [
    [40.71, -74.0], [34.05, -118.24], [51.5, -0.12], [48.85, 2.35], [35.68, 139.69], [55.75, 37.62],
    [-33.86, 151.2], [19.43, -99.13], [-23.55, -46.63], [1.35, 103.82], [25.2, 55.27], [37.98, 23.72],
    [30.04, 31.24], [-26.2, 28.04], [28.61, 77.2], [39.9, 116.4], [64.15, -21.94], [43.65, -79.38],
  ];
  const vec = (lat, lon) => {
    const la = lat * D2R, lo = lon * D2R;
    return [Math.cos(la) * Math.sin(lo), -Math.sin(la), Math.cos(la) * Math.cos(lo)];
  };
  function drawGlobe(dt, t) {
    const cv = canvases.globe; if (!cv) return;
    const { w, h, dpr } = sizes.globe; if (w < 10 || h < 10) return;
    const c = cv.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, w, h);
    globeRot += dt * 0.22;
    const R = Math.min(w, h) * 0.4, cx = w / 2, cy = h / 2;
    const tilt = 0.38;
    const cr = Math.cos(globeRot), sr = Math.sin(globeRot), ct = Math.cos(tilt), st = Math.sin(tilt);
    const proj = (v, lift = 1) => {
      const x = v[0] * cr + v[2] * sr;
      const z = -v[0] * sr + v[2] * cr;
      const y = v[1];
      const y2 = y * ct - z * st;
      const z2 = y * st + z * ct;
      return [cx + x * R * lift, cy + y2 * R * lift, z2];
    };

    // halo + outer ring
    const g = c.createRadialGradient(cx, cy, R * 0.7, cx, cy, R * 1.25);
    g.addColorStop(0, col(0.12)); g.addColorStop(1, col(0));
    c.fillStyle = g; c.beginPath(); c.arc(cx, cy, R * 1.25, 0, TAU); c.fill();
    c.strokeStyle = col(0.5); c.lineWidth = 1 * dpr;
    c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.stroke();
    c.save(); c.translate(cx, cy); c.rotate(-globeRot * 0.5);
    c.setLineDash([3 * dpr, 6 * dpr]); c.strokeStyle = col(0.4);
    c.beginPath(); c.arc(0, 0, R * 1.14, 0, TAU); c.stroke(); c.setLineDash([]);
    c.strokeStyle = hot(0.8); c.lineWidth = 2 * dpr;
    c.beginPath(); c.arc(0, 0, R * 1.14, 0, 0.5); c.stroke();
    c.beginPath(); c.arc(0, 0, R * 1.14, Math.PI, Math.PI + 0.5); c.stroke();
    c.restore();

    // graticule, split into front and back strokes
    const front = new Path2D(), back = new Path2D();
    const seg = (a, b) => { const p = (a[2] + b[2]) / 2 > 0 ? front : back; p.moveTo(a[0], a[1]); p.lineTo(b[0], b[1]); };
    for (let lon = -180; lon < 180; lon += 20) {
      let prev = proj(vec(-90, lon));
      for (let lat = -84; lat <= 90; lat += 6) { const p = proj(vec(lat, lon)); seg(prev, p); prev = p; }
    }
    for (let lat = -60; lat <= 60; lat += 20) {
      let prev = proj(vec(lat, -180));
      for (let lon = -170; lon <= 180; lon += 10) { const p = proj(vec(lat, lon)); seg(prev, p); prev = p; }
    }
    c.lineWidth = 1 * dpr;
    c.strokeStyle = col(0.08); c.stroke(back);
    c.strokeStyle = col(0.38); c.stroke(front);

    // city nodes
    for (let i = 0; i < CITIES.length; i++) {
      const p = proj(vec(CITIES[i][0], CITIES[i][1]));
      if (p[2] <= 0) continue;
      c.fillStyle = col(0.5 + p[2] * 0.5);
      c.fillRect(p[0] - 1.5 * dpr, p[1] - 1.5 * dpr, 3 * dpr, 3 * dpr);
    }

    // home location with arcs out to the world
    if (S.home) {
      const hv = vec(S.home.lat, S.home.lon);
      const hp = proj(hv);
      [2, 4, 7, 9, 14].forEach((ci, k) => {
        const tv = vec(CITIES[ci][0], CITIES[ci][1]);
        const dot = Math.max(-1, Math.min(1, hv[0] * tv[0] + hv[1] * tv[1] + hv[2] * tv[2]));
        const om = Math.acos(dot); if (om < 0.05) return;
        const so = Math.sin(om);
        const pts = [];
        for (let s = 0; s <= 24; s++) {
          const f = s / 24;
          const a = Math.sin((1 - f) * om) / so, b = Math.sin(f * om) / so;
          const v = [hv[0] * a + tv[0] * b, hv[1] * a + tv[1] * b, hv[2] * a + tv[2] * b];
          pts.push(proj(v, 1 + 0.18 * Math.sin(Math.PI * f) * om / 2));
        }
        c.strokeStyle = hot(0.55); c.lineWidth = 1 * dpr;
        c.beginPath();
        let drawing = false;
        pts.forEach((p) => {
          if (p[2] > -0.15) { drawing ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]); drawing = true; } else drawing = false;
        });
        c.stroke();
        const f = ((t * 0.35 + k * 0.21) % 1);
        const tp = pts[Math.floor(f * 24)];
        if (tp && tp[2] > -0.15) { c.fillStyle = hot(1); c.beginPath(); c.arc(tp[0], tp[1], 2.2 * dpr, 0, TAU); c.fill(); }
      });
      if (hp[2] > 0) {
        const pr = ((t * 0.8) % 1);
        c.strokeStyle = `rgba(255,255,255,${1 - pr})`; c.lineWidth = 1.5 * dpr;
        c.beginPath(); c.arc(hp[0], hp[1], 3 * dpr + pr * 14 * dpr, 0, TAU); c.stroke();
        c.fillStyle = '#fff'; c.beginPath(); c.arc(hp[0], hp[1], 3 * dpr, 0, TAU); c.fill();
      }
    }
  }

  // ---------- waveform ----------
  function drawWave() {
    const cv = canvases.wave; if (!cv) return;
    const { w, h, dpr } = sizes.wave; if (w < 10) return;
    const c = cv.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, w, h);
    c.strokeStyle = col(0.12); c.lineWidth = 1;
    for (let x = 0; x < w; x += 12 * dpr) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); }
    c.beginPath(); c.moveTo(0, h / 2); c.lineTo(w, h / 2); c.stroke();
    c.strokeStyle = hot(0.95); c.lineWidth = 1.5 * dpr;
    c.shadowColor = col(1); c.shadowBlur = 8 * dpr;
    c.beginPath();
    const n = S.wave.length;
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * w;
      const y = h / 2 + ((S.wave[i] - 128) / 128) * (h / 2) * 0.9;
      i ? c.lineTo(x, y) : c.moveTo(x, y);
    }
    c.stroke();
    c.shadowBlur = 0;
  }

  // ---------- loop ----------
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const t = now / 1000;
    const t0 = performance.now();
    if (!document.hidden) {
      updateAudio(dt, t);
      drawReactor(dt, t);
      drawTape(dt);
      drawGlobe(dt, t);
      drawWave();
    }
    const work = performance.now() - t0;
    fpsAcc += dt; fpsN++; loadAcc += work;
    if (fpsAcc >= 1) {
      stats.fps = Math.round(fpsN / fpsAcc);
      stats.load = Math.min(100, Math.round((loadAcc / fpsN) / 16.7 * 100));
      fpsAcc = 0; fpsN = 0; loadAcc = 0;
    }
    requestAnimationFrame(frame);
  }

  return {
    stats,
    init() {
      ['reactor', 'tape', 'globe', 'wave'].forEach(register);
      readTheme();
      requestAnimationFrame(frame);
    },
    remeasure() { window.dispatchEvent(new Event('resize')); },
    setMode(m) { S.mode = m; },
    get mode() { return S.mode; },
    setAnalyser(a) { S.analyser = a; },
    speakPulse(e = 1) { S.speakEnergy = Math.min(1.2, Math.max(S.speakEnergy, e)); },
    setHome(lat, lon) { S.home = { lat, lon }; },
    refreshTheme: readTheme,
  };
})();
