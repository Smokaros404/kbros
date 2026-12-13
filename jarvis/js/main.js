/* =========================================================
   App - wires the HUD, voice and brain together and drives
   every panel (clock, weather, globe, system, timers, notes).
   ========================================================= */
const App = (() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const touch = window.matchMedia?.('(pointer: coarse)').matches;

  // ---------- settings ----------
  const DEFAULTS = {
    title: 'sir', name: '', apiKey: '', model: 'claude-opus-5-5', webSearch: '1', voice: '', rate: '1',
    pitch: '0.92', lang: 'en-US', city: '', theme: 'cyan', sfx: '1', wake: false, muted: false,
  };
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch (e) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } };
  const settings = Object.assign({}, DEFAULTS, load('jarvis.settings', {}));

  const state = {
    thinking: 0, standby: false, alert: false, bootAt: Date.now(),
    place: null, weather: null, battery: null, listening: false,
  };

  // ---------- log + captions ----------
  function stamp() { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; }
  function log(kind, text, opts = {}) {
    const box = $('log');
    const el = document.createElement('div');
    el.className = `ln ${kind}`;
    const who = kind === 'user' ? 'YOU ▸' : kind === 'jarvis' ? 'J.A.R.V.I.S ▸' : kind === 'err' ? 'ERR ▸' : 'SYS ▸';
    el.innerHTML = `<time>${stamp()}</time><span class="who">${who}</span>${esc(text)}`;
    (opts.sources || []).forEach((s) => {
      const a = document.createElement('a');
      a.href = s.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.textContent = ` [${s.title.slice(0, 48)}]`;
      el.appendChild(a);
    });
    if (opts.action) {
      const b = document.createElement('button');
      b.className = 'act'; b.textContent = opts.action.label;
      b.onclick = opts.action.fn;
      el.appendChild(b);
    }
    box.appendChild(el);
    while (box.children.length > 200) box.firstChild.remove();
    box.scrollTop = box.scrollHeight;
  }
  function feed(msg) {
    const f = $('feed');
    const d = document.createElement('div');
    d.textContent = `${stamp()} ${msg}`;
    f.appendChild(d);
    while (f.children.length > 7) f.firstChild.remove();
  }

  function say(text, opts = {}) {
    log(opts.kind || 'jarvis', text, opts);
    $('captionJarvis').textContent = text;
    if (opts.silent) return Promise.resolve();
    return Voice.speak(text);
  }

  // ---------- mode / indicators ----------
  function updateMode() {
    let mode = 'idle', label = state.alert ? 'ALERT' : 'ONLINE';
    if (state.standby) { mode = 'standby'; label = 'STANDBY'; }
    if (state.alert) mode = 'alert';
    if (state.listening) { mode = 'listening'; label = 'LISTENING'; }
    if (state.thinking > 0) { mode = 'thinking'; label = 'PROCESSING'; }
    if (Voice.speaking) { mode = 'speaking'; label = 'SPEAKING'; }
    HUD.setMode(mode);
    $('coreStatus').textContent = label;
  }
  function setInd(id, cls) {
    const el = $(id);
    el.classList.remove('on', 'live');
    if (cls) el.classList.add(cls);
  }
  function setThinking(v) { state.thinking = Math.max(0, state.thinking + (v ? 1 : -1)); updateMode(); }
  function setLink(which, st) {
    if (which === 'ai') setInd('indAI', st === 'busy' ? 'live' : (st === 'on' || (st !== 'err' && settings.apiKey)) ? 'on' : null);
  }

  // ---------- popups ----------
  function openUrl(url, label) {
    const w = window.open(url, '_blank');
    if (w) { try { w.opener = null; } catch (e) { /* cross-origin */ } feed(`LINK> ${label}`); return true; }
    log('sys', `Pop-up blocked by the browser: ${label}`, { action: { label: 'OPEN ↗', fn: () => window.open(url, '_blank') } });
    return false;
  }

  // ---------- settings UI ----------
  function applyTheme() {
    document.body.classList.remove('theme-gold', 'theme-red', 'theme-green', 'theme-white');
    if (settings.theme && settings.theme !== 'cyan') document.body.classList.add('theme-' + settings.theme);
    requestAnimationFrame(HUD.refreshTheme);
  }
  function applySettings() {
    applyTheme();
    SFX.setEnabled(settings.sfx !== '0');
    Voice.configure({ rate: settings.rate, pitch: settings.pitch, lang: settings.lang, voice: settings.voice });
    Voice.setMuted(settings.muted);
    $('btnMute').classList.toggle('active', !!settings.muted);
    setInd('indVoice', settings.muted || !Voice.supported.synthesis ? null : 'on');
    setLink('ai', settings.apiKey ? 'on' : null);
  }
  function updateSettings(patch) {
    const resetAI = ('title' in patch && patch.title !== settings.title) || ('model' in patch && patch.model !== settings.model) || ('name' in patch && patch.name !== settings.name);
    Object.assign(settings, patch);
    save('jarvis.settings', settings);
    if (resetAI) Brain.resetMemory();
    applySettings();
  }
  function fillVoices() {
    const sel = $('voiceSelect');
    const voices = Voice.voices().slice().sort((a, b) => (/^en/i.test(b.lang) - /^en/i.test(a.lang)) || a.name.localeCompare(b.name));
    sel.innerHTML = '<option value="">Auto (best British voice)</option>' + voices.map((v) => `<option value="${esc(v.name)}">${esc(v.name)} — ${esc(v.lang)}</option>`).join('');
    sel.value = settings.voice || '';
  }
  function openSettings() {
    const f = $('settingsForm');
    fillVoices();
    for (const el of f.elements) if (el.name && el.name in settings) el.value = settings[el.name];
    $('rateOut').textContent = (+settings.rate).toFixed(2);
    $('pitchOut').textContent = (+settings.pitch).toFixed(2);
    $('settings').hidden = false;
  }
  function closeSettings() { $('settings').hidden = true; }

  // ---------- clock + calendar ----------
  let lastDay = -1;
  function tickClock() {
    const d = new Date();
    $('clockTime').textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    $('clockSec').textContent = pad(d.getSeconds());
    const sc = 339.29, mc = 289.03;
    const s = (d.getSeconds() + d.getMilliseconds() / 1000) / 60;
    $('secArc').style.strokeDasharray = `${sc * s} ${sc}`;
    $('minArc').style.strokeDasharray = `${mc * ((d.getMinutes() + s) / 60)} ${mc}`;
    if (d.getDate() !== lastDay) {
      lastDay = d.getDate();
      $('clockDate').textContent = d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).toUpperCase();
      renderCalendar(d);
    }
    const up = Math.floor((Date.now() - state.bootAt) / 1000);
    $('sysUptime').textContent = `${pad(Math.floor(up / 3600))}:${pad(Math.floor(up / 60) % 60)}:${pad(up % 60)}`;
  }
  function renderCalendar(d) {
    const y = d.getFullYear(), m = d.getMonth();
    const first = new Date(y, m, 1).getDay();
    const days = new Date(y, m + 1, 0).getDate();
    const prevDays = new Date(y, m, 0).getDate();
    let html = ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((x) => `<div class="dow">${x}</div>`).join('');
    for (let i = 0; i < first; i++) html += `<div class="d muted">${prevDays - first + i + 1}</div>`;
    for (let i = 1; i <= days; i++) html += `<div class="d${i === d.getDate() ? ' today' : ''}">${i}</div>`;
    const rest = (7 - ((first + days) % 7)) % 7;
    for (let i = 1; i <= rest; i++) html += `<div class="d muted">${i}</div>`;
    $('calendar').innerHTML = html;
    $('tzLabel').textContent = tz.replace(/_/g, ' ').toUpperCase();
  }

  // ---------- location + weather ----------
  const WX = {
    0: ['Clear sky', '☀', '☾'], 1: ['Mainly clear', '🌤︎', '☾'], 2: ['Partly cloudy', '⛅︎', '☁'], 3: ['Overcast', '☁', '☁'],
    45: ['Fog', '≋', '≋'], 48: ['Freezing fog', '≋', '≋'], 51: ['Light drizzle', '☂', '☂'], 53: ['Drizzle', '☂', '☂'], 55: ['Heavy drizzle', '☂', '☂'],
    56: ['Freezing drizzle', '❄', '❄'], 57: ['Freezing drizzle', '❄', '❄'], 61: ['Light rain', '☂', '☂'], 63: ['Rain', '☔︎', '☔︎'], 65: ['Heavy rain', '☔︎', '☔︎'],
    66: ['Freezing rain', '❄', '❄'], 67: ['Freezing rain', '❄', '❄'], 71: ['Light snow', '❄', '❄'], 73: ['Snow', '❄', '❄'], 75: ['Heavy snow', '❄', '❄'],
    77: ['Snow grains', '❄', '❄'], 80: ['Rain showers', '☂', '☂'], 81: ['Rain showers', '☔︎', '☔︎'], 82: ['Violent showers', '☔︎', '☔︎'],
    85: ['Snow showers', '❄', '❄'], 86: ['Snow showers', '❄', '❄'], 95: ['Thunderstorm', '⚡︎', '⚡︎'], 96: ['Thunderstorm with hail', '⚡︎', '⚡︎'], 99: ['Thunderstorm with hail', '⚡︎', '⚡︎'],
  };
  const wxOf = (code, day = true) => { const w = WX[code] || ['Unknown', '◌', '◌']; return { desc: w[0], icon: day ? w[1] : w[2] }; };

  async function getJSON(url, ms = 9000) {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), ms);
    try { const r = await fetch(url, { signal: ctl.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
    finally { clearTimeout(to); }
  }
  function geolocate() {
    return new Promise((res) => {
      if (!navigator.geolocation) return res(null);
      const done = setTimeout(() => res(null), 9000);
      navigator.geolocation.getCurrentPosition(
        (p) => { clearTimeout(done); res({ lat: p.coords.latitude, lon: p.coords.longitude }); },
        () => { clearTimeout(done); res(null); },
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 600000 },
      );
    });
  }
  async function geocode(name) {
    const g = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=en&format=json`);
    const r = g?.results?.[0];
    return r ? { lat: r.latitude, lon: r.longitude, city: r.name, country: r.country, countryCode: r.country_code, label: [r.name, r.admin1 !== r.name ? r.admin1 : null, r.country].filter(Boolean).join(', ') } : null;
  }
  async function locate() {
    let p = await geolocate();
    if (p) {
      try {
        const r = await getJSON(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${p.lat}&longitude=${p.lon}&localityLanguage=en`);
        p.city = r.city || r.locality || r.principalSubdivision || '';
        p.country = r.countryName || '';
        p.countryCode = r.countryCode || '';
        p.label = [p.city, p.country].filter(Boolean).join(', ');
      } catch (e) { p.label = `${p.lat.toFixed(2)}, ${p.lon.toFixed(2)}`; }
      feed('GEO> fix acquired (GPS/WiFi)');
    } else {
      const guess = settings.city || tz.split('/').pop().replace(/_/g, ' ');
      try { p = await geocode(guess); } catch (e) { p = null; }
      if (p) feed(`GEO> approximated: ${p.city}`);
    }
    if (p) {
      state.place = p;
      HUD.setHome(p.lat, p.lon);
      $('geoCoords').textContent = `${Math.abs(p.lat).toFixed(2)}°${p.lat >= 0 ? 'N' : 'S'} ${Math.abs(p.lon).toFixed(2)}°${p.lon >= 0 ? 'E' : 'W'}`;
    } else {
      feed('GEO> position unavailable');
      $('geoCoords').textContent = 'NO FIX';
    }
    return p;
  }
  async function fetchWeather(p) {
    const w = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=4`);
    const cur = w.current;
    const c = wxOf(cur.weather_code, cur.is_day !== 0);
    return {
      place: p.city || p.label || 'your location',
      temp: Math.round(cur.temperature_2m), feels: Math.round(cur.apparent_temperature), hum: cur.relative_humidity_2m,
      wind: Math.round(cur.wind_speed_10m), desc: c.desc, icon: c.icon,
      daily: w.daily.time.map((t, i) => ({
        date: t, max: Math.round(w.daily.temperature_2m_max[i]), min: Math.round(w.daily.temperature_2m_min[i]),
        rain: w.daily.precipitation_probability_max?.[i] ?? 0, ...wxOf(w.daily.weather_code[i]),
      })),
    };
  }
  function renderWeather(w) {
    $('wxPlace').textContent = w.place.toUpperCase();
    $('wxTemp').textContent = w.temp;
    $('wxDesc').textContent = w.desc;
    $('wxIcon').textContent = w.icon;
    $('wxFeels').textContent = `${w.feels}°`;
    $('wxHum').textContent = `${w.hum}%`;
    $('wxWind').textContent = `${w.wind} km/h`;
    $('wxDays').innerHTML = w.daily.map((d, i) => `<div><span>${i ? new Date(d.date + 'T12:00').toLocaleDateString([], { weekday: 'short' }).toUpperCase() : 'TODAY'}</span><i>${d.icon}</i>${d.max}° / ${d.min}°</div>`).join('');
  }
  async function refreshWeather() {
    try {
      const p = state.place || await locate();
      if (!p) throw new Error('no location');
      state.weather = await fetchWeather(p);
      renderWeather(state.weather);
      feed(`WX> ${state.weather.temp}°C ${state.weather.desc.toLowerCase()}`);
      setInd('indNet', 'on');
    } catch (e) {
      $('wxDesc').textContent = 'SENSORS OFFLINE';
      $('wxPlace').textContent = 'NO SIGNAL';
      feed('WX> sync failed');
    }
    return state.weather;
  }
  async function weather(city) {
    if (!city) return state.weather || refreshWeather();
    const p = await geocode(city);
    if (!p) return null;
    return fetchWeather(p);
  }

  // ---------- system ----------
  function setGauge(id, pct, text) {
    const g = $(id);
    const bar = g.querySelector('.bar');
    const v = Math.max(0, Math.min(100, pct || 0));
    bar.style.strokeDashoffset = 188.5 - (188.5 * v) / 100;
    g.querySelector('b').textContent = text;
    g.classList.toggle('hot', v > 85 && id !== 'gBat');
  }
  function browserName() {
    const ua = navigator.userAgent;
    if (/Edg\//.test(ua)) return 'Edge';
    if (/OPR\//.test(ua)) return 'Opera';
    if (/Chrome\//.test(ua)) return 'Chrome';
    if (/Firefox\//.test(ua)) return 'Firefox';
    if (/Safari\//.test(ua)) return 'Safari';
    return 'Unknown';
  }
  function platformName() {
    const p = navigator.userAgentData?.platform || navigator.platform || '';
    if (/win/i.test(p)) return 'Windows';
    if (/mac/i.test(p)) return /iPhone|iPad/.test(navigator.userAgent) ? 'iOS' : 'macOS';
    if (/android/i.test(navigator.userAgent)) return 'Android';
    if (/iphone|ipad/i.test(navigator.userAgent)) return 'iOS';
    if (/linux/i.test(p)) return 'Linux';
    return p || 'Unknown';
  }
  function memInfo() {
    const pm = performance.memory;
    if (pm && pm.jsHeapSizeLimit) return { pct: (pm.usedJSHeapSize / pm.jsHeapSizeLimit) * 100, text: `${Math.round(pm.usedJSHeapSize / 1048576)}MB` };
    return null;
  }
  function renderSysInfo() {
    const conn = navigator.connection;
    const rows = [
      ['PLATFORM', platformName()],
      ['BROWSER', browserName()],
      ['CPU CORES', navigator.hardwareConcurrency || '—'],
      ['DEVICE RAM', navigator.deviceMemory ? `${navigator.deviceMemory} GB+` : '—'],
      ['DISPLAY', `${screen.width}×${screen.height} @${(window.devicePixelRatio || 1).toFixed(1)}x`],
      ['NETWORK', navigator.onLine ? (conn?.effectiveType ? `${conn.effectiveType.toUpperCase()}${conn.downlink ? ' · ' + conn.downlink + ' Mb/s' : ''}` : 'ONLINE') : 'OFFLINE'],
      ['RENDER', `${HUD.stats.fps} FPS`],
    ];
    $('sysInfo').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('');
  }
  function tickSystem() {
    const load = HUD.stats.load;
    setGauge('gCpu', Math.max(3, load), `${Math.max(1, load)}%`);
    const m = memInfo();
    if (m) setGauge('gMem', m.pct, m.text);
    else setGauge('gMem', navigator.deviceMemory ? Math.min(100, navigator.deviceMemory * 6) : 0, navigator.deviceMemory ? `${navigator.deviceMemory}GB` : 'N/A');
    const b = state.battery;
    if (b) setGauge('gBat', b.level * 100, `${Math.round(b.level * 100)}%`);
    else setGauge('gBat', 100, 'AC');
    $('gBat').querySelector('span').textContent = b && b.charging ? 'CHARGING' : 'POWER';
    renderSysInfo();
    setInd('indNet', navigator.onLine ? 'on' : null);
  }
  function batteryReport() {
    const t = settings.title;
    const b = state.battery;
    if (!b) return `This device doesn't report its battery to me, ${t}. I'll assume we're on mains power.`;
    const pct = Math.round(b.level * 100);
    return `Power is at ${pct} percent${b.charging ? ' and charging' : ''}, ${t}.${pct < 20 && !b.charging ? ' I would recommend plugging in.' : ''}`;
  }
  function systemReport() {
    const parts = [`Running on ${platformName()} with ${navigator.hardwareConcurrency || 'an unknown number of'} CPU cores.`];
    const m = memInfo();
    if (m) parts.push(`Memory use is ${m.text}.`);
    else if (navigator.deviceMemory) parts.push(`At least ${navigator.deviceMemory} gigabytes of memory available.`);
    if (state.battery) parts.push(`Power at ${Math.round(state.battery.level * 100)} percent${state.battery.charging ? ', charging' : ''}.`);
    parts.push(navigator.onLine ? 'Network link is stable.' : 'We are offline.');
    parts.push(`Display rendering at ${HUD.stats.fps} frames per second.`);
    parts.push(settings.apiKey ? 'AI core linked.' : 'AI core in local mode.');
    return parts.join(' ');
  }

  // ---------- timers ----------
  let timerList = load('jarvis.timers', []).filter((t) => t.end > Date.now());
  const persistTimers = () => save('jarvis.timers', timerList.filter((t) => !t.done));
  const timers = {
    add(sec, label, kind = 'timer') {
      const t = { id: Date.now() + Math.random(), end: Date.now() + sec * 1000, label, kind };
      timerList.push(t);
      timerList.sort((a, b) => a.end - b.end);
      persistTimers(); renderTasks();
      feed(`TMR> ${label}`);
      return t;
    },
    remove(id) { timerList = timerList.filter((t) => t.id !== id); persistTimers(); renderTasks(); },
    clearAll() { const n = timerList.filter((t) => !t.done).length; timerList = []; persistTimers(); renderTasks(); return n; },
    list() { return timerList.filter((t) => !t.done); },
  };
  function fmtLeft(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(s / 3600);
    return h ? `${h}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
  }
  function tickTimers() {
    const now = Date.now();
    let changed = false;
    for (const t of timerList) {
      if (!t.done && t.end <= now) {
        t.done = true; changed = true;
        SFX.alarm();
        const ti = settings.title;
        const msg = t.kind === 'reminder' ? `Pardon the interruption, ${ti}. You asked me to remind you to ${t.label}.`
          : t.kind === 'alarm' ? `Good ${new Date().getHours() < 12 ? 'morning' : 'day'}, ${ti}. It's ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. Your alarm is going off.`
          : `${ti.charAt(0).toUpperCase() + ti.slice(1)}, your ${t.label} is complete.`;
        if (state.standby) setStandby(false);
        say(msg);
        if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
          try { new Notification('J.A.R.V.I.S.', { body: msg }); } catch (e) { /* ignore */ }
        }
        setTimeout(() => timers.remove(t.id), 8000);
      }
    }
    if (changed) persistTimers();
    document.querySelectorAll('#timerList li[data-id]').forEach((li) => {
      const t = timerList.find((x) => String(x.id) === li.dataset.id);
      if (t) { li.querySelector('.t').textContent = t.done ? 'DONE' : fmtLeft(t.end - now); li.classList.toggle('ring', !!t.done); }
    });
  }

  // ---------- notes ----------
  let noteList = load('jarvis.notes', []);
  const notes = {
    add(text) { noteList.push({ text, at: Date.now() }); save('jarvis.notes', noteList); renderTasks(); feed('MEM> note stored'); },
    list() { return noteList.slice(); },
    clear() { noteList = []; save('jarvis.notes', noteList); renderTasks(); },
    removeLast() { const n = noteList.pop(); save('jarvis.notes', noteList); renderTasks(); return n; },
    removeAt(i) { noteList.splice(i, 1); save('jarvis.notes', noteList); renderTasks(); },
  };
  function renderTasks() {
    const icon = { timer: '⏱', reminder: '🔔︎', alarm: '⏰︎' };
    $('timerList').innerHTML = timerList.map((t) => `<li data-id="${t.id}"><span class="lbl">${icon[t.kind] || '⏱'} ${esc(t.label)}</span><span class="t">--:--</span><button data-kill="${t.id}" title="Cancel">✕</button></li>`).join('');
    $('noteList').innerHTML = noteList.map((n, i) => `<li><span class="lbl" title="${esc(n.text)}">✎ ${esc(n.text)}</span><button data-note="${i}" title="Delete">✕</button></li>`).join('');
    $('taskCount').textContent = `${timerList.length} TMR · ${noteList.length} MEM`;
    $('tasksEmpty').hidden = timerList.length + noteList.length > 0;
    tickTimers();
  }

  // ---------- states ----------
  function setStandby(v) { state.standby = !!v; document.body.classList.toggle('standby', state.standby); updateMode(); }
  function setAlert(v) { state.alert = !!v; document.body.classList.toggle('alert', state.alert); requestAnimationFrame(HUD.refreshTheme); updateMode(); }
  function setMuted(v) { updateSettings({ muted: !!v }); }
  function fullscreen(on) {
    try {
      if (on && !document.fullscreenElement) document.documentElement.requestFullscreen?.();
      else if (!on && document.fullscreenElement) document.exitFullscreen?.();
    } catch (e) { /* not allowed without a gesture */ }
  }
  function setWake(v) {
    const on = Voice.setWake(v);
    settings.wake = on; save('jarvis.settings', settings);
    $('btnWake').classList.toggle('active', on);
    setInd('indWake', on ? 'on' : null);
    if (on) {
      if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
      say(`Hands-free mode engaged, ${settings.title}. Just say my name.`);
    }
  }

  // ---------- command pipeline ----------
  async function run(text, source = 'typed') {
    const t = String(text || '').trim();
    if (!t) return;
    log('user', t);
    $('captionUser').textContent = t;
    feed(`CMD> ${source}`);
    SFX.blip();
    try { await Brain.handle(t); } catch (e) { console.error(e); say(`I've encountered an internal fault, ${settings.title}.`, { kind: 'err' }); }
  }
  function context() {
    const d = new Date();
    const p = state.place;
    const w = state.weather;
    return `Local time: ${d.toLocaleString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })} (${tz}). Location: ${p && p.label ? p.label : 'unknown'}.${w ? ` Weather here: ${w.temp}°C, ${w.desc.toLowerCase()}.` : ''}`;
  }

  // ---------- voice wiring ----------
  function wireVoice() {
    Voice.on('command', (t) => run(t, 'voice'));
    Voice.on('interim', (t) => { $('captionUser').textContent = t; });
    Voice.on('wake', () => { SFX.listenOn(); $('captionUser').textContent = 'Listening…'; state.listening = true; updateMode(); setTimeout(() => { state.listening = false; updateMode(); }, 8000); });
    let wasListening = false;
    Voice.on('state', (s) => {
      state.listening = !!s.listening;
      if (s.listening && !wasListening) SFX.listenOn();
      if (!s.listening && wasListening && !s.speaking) SFX.listenOff();
      wasListening = state.listening;
      $('micBtn').classList.toggle('live', state.listening);
      setInd('indMic', s.listening ? 'live' : s.active ? 'on' : null);
      updateMode();
    });
    Voice.on('error', (err) => {
      const t = settings.title;
      const msg = {
        unsupported: `Voice recognition isn't available in this browser, ${t}. Chrome, Edge or Safari will do nicely. You can still type commands.`,
        'not-allowed': `Microphone access was denied, ${t}. Allow it in the browser's site settings and try again.`,
        'service-not-allowed': `The browser blocked its speech service, ${t}. Serve this page over https or localhost.`,
        'audio-capture': `I can't find a working microphone, ${t}.`,
        network: `The speech recognition service is unreachable, ${t}. It needs an internet connection.`,
      }[err] || `Voice recognition error: ${err}.`;
      say(msg, { kind: 'err', silent: err === 'network' });
      $('btnWake').classList.toggle('active', Voice.wake);
      setInd('indWake', Voice.wake ? 'on' : null);
    });
  }

  // ---------- boot ----------
  async function boot(skip) {
    SFX.unlock();
    const bootEl = $('boot');
    if (!skip) {
      bootEl.classList.add('running');
      SFX.boot();
      const lines = [
        ['BIOS INTEGRITY CHECK', 'OK'],
        ['LOADING CORE KERNEL', 'OK'],
        ['HOLOGRAPHIC RENDERER', 'OK'],
        ['SPEECH SYNTHESIS', Voice.supported.synthesis ? 'OK' : 'N/A'],
        ['SPEECH RECOGNITION', Voice.supported.recognition ? 'OK' : 'N/A'],
        ['GEOSPATIAL MODULE', navigator.geolocation ? 'OK' : 'N/A'],
        ['AI CORE UPLINK', settings.apiKey ? 'LINKED' : 'LOCAL'],
        ['ALL SYSTEMS', 'ONLINE'],
      ];
      for (let i = 0; i < lines.length; i++) {
        const d = document.createElement('div');
        d.innerHTML = `&gt; ${lines[i][0]} <b>[${lines[i][1]}]</b>`;
        $('bootLog').appendChild(d);
        $('bootBar').style.width = `${((i + 1) / lines.length) * 100}%`;
        await new Promise((r) => setTimeout(r, 260));
      }
      await new Promise((r) => setTimeout(r, 450));
    }
    bootEl.classList.add('done');
    document.body.classList.remove('booting');
    $('hud').classList.add('reveal');
    HUD.remeasure();
    setTimeout(() => bootEl.remove(), 1100);
    feed('SYS> boot sequence complete');
    log('sys', touch
      ? 'J.A.R.V.I.S. online. Tap the core or the mic to talk, or type below. Say "help" for commands.'
      : 'J.A.R.V.I.S. online. Press SPACE or click the core to talk, or type below. Say "help" for commands.');

    const wxP = refreshWeather();
    if (!skip) {
      const h = new Date().getHours();
      const pod = h < 5 ? 'evening' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening';
      const w = await Promise.race([wxP, new Promise((r) => setTimeout(() => r(null), 2500))]);
      const name = settings.name ? `, ${settings.name}` : `, ${settings.title}`;
      let msg = `Good ${pod}${name}. J.A.R.V.I.S. is online and all systems are operational.`;
      if (w) msg += ` It's ${w.temp} degrees and ${w.desc.toLowerCase()} in ${w.place}.`;
      if (timerList.length) msg += ` You have ${timerList.length} active timer${timerList.length > 1 ? 's' : ''}.`;
      say(msg);
    }
    if (settings.wake && Voice.supported.recognition) setTimeout(() => setWake(true), skip ? 0 : 5000);
  }

  // ---------- events ----------
  function bind() {
    $('cmdForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const v = $('cmdInput').value;
      $('cmdInput').value = '';
      run(v);
    });
    $('micBtn').addEventListener('click', () => { SFX.unlock(); Voice.prime(); Voice.listenOnce(); });
    $('coreBtn').addEventListener('click', () => { SFX.unlock(); Voice.prime(); Voice.listenOnce(); });
    $('btnWake').addEventListener('click', () => { SFX.click(); if (Voice.wake) { setWake(false); say(`Hands-free mode off, ${settings.title}.`); } else setWake(true); });
    $('btnMute').addEventListener('click', () => { SFX.click(); setMuted(!settings.muted); log('sys', settings.muted ? 'Voice output muted.' : 'Voice output on.'); });
    $('btnFull').addEventListener('click', () => { SFX.click(); fullscreen(!document.fullscreenElement); });
    $('btnSettings').addEventListener('click', () => { SFX.click(); openSettings(); });
    $('closeSettings').addEventListener('click', closeSettings);
    $('settings').addEventListener('click', (e) => { if (e.target === $('settings')) closeSettings(); });
    $('settingsForm').addEventListener('input', (e) => {
      if (e.target.name === 'rate') $('rateOut').textContent = (+e.target.value).toFixed(2);
      if (e.target.name === 'pitch') $('pitchOut').textContent = (+e.target.value).toFixed(2);
    });
    $('settingsForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const patch = {};
      for (const el of e.target.elements) if (el.name) patch[el.name] = el.value.trim();
      patch.title = patch.title || 'sir';
      updateSettings(patch);
      closeSettings();
      say(`Configuration saved, ${settings.title}.${settings.apiKey ? ' AI core linked.' : ''}`);
    });
    $('testVoice').addEventListener('click', () => {
      const f = $('settingsForm');
      Voice.configure({ voice: f.elements.voice.value, rate: f.elements.rate.value, pitch: f.elements.pitch.value });
      Voice.speak(`Good day, ${f.elements.title.value || 'sir'}. This is how I will sound.`);
    });
    $('chips').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) run(b.dataset.cmd, 'panel'); });
    $('panelTasks').addEventListener('click', (e) => {
      const k = e.target.closest('[data-kill]');
      if (k) { timers.remove(timerList.find((t) => String(t.id) === k.dataset.kill)?.id); return; }
      const n = e.target.closest('[data-note]');
      if (n) notes.removeAt(+n.dataset.note);
    });
    document.addEventListener('keydown', (e) => {
      const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '') || !$('settings').hidden;
      if (e.key === 'Escape') { Voice.stopSpeaking(); if (!$('settings').hidden) closeSettings(); }
      if (typing || document.body.classList.contains('booting')) return;
      if (e.code === 'Space') { e.preventDefault(); SFX.unlock(); Voice.listenOnce(); }
      else if (e.key === '/') { e.preventDefault(); $('cmdInput').focus(); }
    });
    window.addEventListener('online', () => { feed('NET> link restored'); tickSystem(); });
    window.addEventListener('offline', () => { feed('NET> link lost'); tickSystem(); });
    if (Voice.supported.synthesis) speechSynthesis.addEventListener?.('voiceschanged', () => { setInd('indVoice', settings.muted ? null : 'on'); });
  }

  // ---------- init ----------
  function init() {
    HUD.init();
    applySettings();
    wireVoice();
    bind();
    renderTasks();
    tickClock();
    setInterval(tickClock, 250);
    setInterval(tickTimers, 250);
    setInterval(tickSystem, 1000);
    setInterval(refreshWeather, 15 * 60 * 1000);
    navigator.getBattery?.().then((b) => {
      state.battery = b;
      const up = () => { state.battery = b; };
      b.addEventListener('levelchange', up);
      b.addEventListener('chargingchange', up);
    }).catch(() => {});
    tickSystem();
    if (touch) $('cmdInput').placeholder = 'Type a command or tap the mic…';
    if (!Voice.supported.recognition) $('cmdInput').placeholder = 'Type a command… (voice input needs Chrome, Edge or Safari)';

    const skip = /[?&]skipboot/.test(location.search);
    if (skip) boot(true);
    else $('bootBtn').addEventListener('click', () => { Voice.prime(); boot(false); }, { once: true });
  }

  document.addEventListener('DOMContentLoaded', init);

  return {
    settings, timers, notes, tz,
    get place() { return state.place; },
    get standby() { return state.standby; },
    say, log, feed, openUrl, weather, systemReport, batteryReport,
    setThinking, setLink, setStandby, setAlert, setMuted, setWake, fullscreen,
    updateSettings, openSettings,
    clearLog() { $('log').innerHTML = ''; $('captionJarvis').textContent = ''; $('captionUser').textContent = ''; },
    contextLine: context,
    run,
  };
})();
