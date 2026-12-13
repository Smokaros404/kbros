/* =========================================================
   Voice - speech recognition (push-to-talk + "Jarvis" wake
   word) and speech synthesis with a British butler voice.
   ========================================================= */
const Voice = (() => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const canSpeak = 'speechSynthesis' in window;
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const WAKE_RE = /\b(?:hey |ok |okay )?(?:jarvis|jarvas|jervis|javis|jarvus|travis)\b[\s,.!?]*(.*)$/i;

  let rec = null;
  let active = false;       // recognition is running
  let wake = false;         // hands-free wake-word mode
  let oneShot = false;      // push-to-talk: next final phrase is a command
  let awaitUntil = 0;       // after a bare "Jarvis", the next phrase is the command
  let speaking = false;
  let speakSession = 0;
  let muted = false;
  let voice = null;
  let voiceName = '';
  let rate = 1;
  let pitch = 0.92;
  let lang = 'en-US';
  let micStream = null;
  let micCtxNodes = null;

  const on = { command() {}, interim() {}, wake() {}, state() {}, error() {} };

  // ---------- microphone visualiser ----------
  async function startMic() {
    if (micStream || isMobile || !navigator.mediaDevices?.getUserMedia) return;
    try {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const ctx = SFX.ctx;
      if (!ctx) return;
      const src = ctx.createMediaStreamSource(micStream);
      const an = ctx.createAnalyser();
      an.fftSize = 256;
      an.smoothingTimeConstant = 0.75;
      src.connect(an);
      micCtxNodes = { src, an };
      HUD.setAnalyser(an);
    } catch (e) {
      micStream = null;
    }
  }
  function stopMic() {
    if (micCtxNodes) { try { micCtxNodes.src.disconnect(); } catch (e) {} micCtxNodes = null; }
    if (micStream) { micStream.getTracks().forEach((t) => t.stop()); micStream = null; }
    HUD.setAnalyser(null);
  }

  // ---------- recognition ----------
  function build() {
    if (!SR) return null;
    const r = new SR();
    r.lang = lang;
    r.interimResults = true;
    r.maxAlternatives = 1;
    r.onstart = () => {
      active = true;
      // Never listen while speaking, or JARVIS could hear its own name.
      if (speaking) { try { r.abort(); } catch (e) {} return; }
      emit();
    };
    r.onresult = (e) => {
      let interim = '';
      let final = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) final += res[0].transcript;
        else interim += res[0].transcript;
      }
      if (interim && (oneShot || !wake || Date.now() < awaitUntil || WAKE_RE.test(interim))) on.interim(interim);
      if (final.trim()) handleFinal(final.trim());
    };
    r.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { wake = false; oneShot = false; }
      on.error(e.error);
    };
    r.onend = () => {
      active = false;
      oneShot = false;
      if (wake && !speaking) setTimeout(safeStart, 250);
      else if (!wake) stopMic();
      emit();
    };
    return r;
  }

  function handleFinal(text) {
    if (oneShot) {
      oneShot = false;
      if (!wake) { try { rec.stop(); } catch (e) {} }
      on.interim('');
      on.command(text.replace(WAKE_RE, '$1').trim() || text);
      emit();
      return;
    }
    if (!wake) return;
    const m = text.match(WAKE_RE);
    if (m) {
      const cmd = (m[1] || '').trim();
      if (cmd.length > 1) on.command(cmd);
      else { awaitUntil = Date.now() + 8000; on.wake(); }
      return;
    }
    if (Date.now() < awaitUntil) {
      awaitUntil = 0;
      on.command(text);
    }
  }

  function safeStart() {
    if (!rec || active || speaking) return;
    rec.continuous = wake;
    rec.lang = lang;
    try { rec.start(); startMic(); } catch (e) { /* already started */ }
  }

  function emit() {
    on.state({ listening: active && (oneShot || Date.now() < awaitUntil || !wake), active, wake, speaking });
  }

  // ---------- synthesis ----------
  const PREFERRED = [
    /Google UK English Male/i, /Microsoft Ryan.*Natural/i, /Microsoft Thomas.*Natural/i, /Microsoft George/i,
    /Microsoft Ryan/i, /\bDaniel\b/i, /\bArthur\b/i, /\bOliver\b/i, /\bMalcolm\b/i, /Microsoft Guy.*Natural/i,
  ];
  function pickVoice() {
    if (!canSpeak) return;
    const list = speechSynthesis.getVoices();
    if (!list.length) return;
    voice = (voiceName && list.find((v) => v.name === voiceName)) || null;
    if (!voice) {
      for (const re of PREFERRED) { voice = list.find((v) => re.test(v.name)); if (voice) break; }
    }
    if (!voice) voice = list.find((v) => /en-GB/i.test(v.lang)) || list.find((v) => /^en/i.test(v.lang)) || list[0];
  }
  if (canSpeak) {
    pickVoice();
    speechSynthesis.addEventListener?.('voiceschanged', pickVoice);
  }

  function clean(text) {
    return String(text)
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/https?:\/\/\S+/g, '')
      .replace(/[*_#`>|]/g, '')
      .replace(/\[(.*?)\]\(.*?\)/g, '$1')
      .replace(/\s+/g, ' ')
      .replace(/\bJ\.A\.R\.V\.I\.S\.?/g, 'Jarvis')
      .trim();
  }
  function chunk(text) {
    const parts = text.match(/[^.!?;]+[.!?;]*\s*/g) || [text];
    const out = [];
    let cur = '';
    for (const p of parts) {
      if ((cur + p).length > 180 && cur) { out.push(cur.trim()); cur = ''; }
      cur += p;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  function speak(text) {
    return new Promise((resolve) => {
      const said = clean(text);
      if (!canSpeak || muted || !said) { resolve(); return; }
      const session = ++speakSession;
      // Cancelling an idle engine can swallow the next utterance on Safari/Chrome.
      if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
      speaking = true;
      if (active) { try { rec.abort(); } catch (e) {} }
      on.state({ speaking: true, active: false, wake, listening: false });
      const pieces = chunk(said);
      let i = 0;
      let watchdog = null;
      const finish = () => {
        if (session !== speakSession || !speaking) return;
        clearTimeout(watchdog);
        speaking = false;
        emit();
        if (wake) setTimeout(safeStart, 350);
        resolve();
      };
      const next = () => {
        if (session !== speakSession) return;
        clearTimeout(watchdog);
        if (i >= pieces.length) { finish(); return; }
        const piece = pieces[i++];
        const u = new SpeechSynthesisUtterance(piece);
        if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = 'en-GB';
        u.rate = rate;
        u.pitch = pitch;
        u.onstart = () => HUD.speakPulse(1);
        u.onboundary = () => HUD.speakPulse(0.9 + Math.random() * 0.3);
        u.onend = next;
        u.onerror = (e) => { if (e.error === 'interrupted' || e.error === 'canceled') finish(); else next(); };
        // Some engines never fire onend; never let the HUD hang in "speaking".
        watchdog = setTimeout(next, 4000 + (piece.length * 95) / rate);
        speechSynthesis.speak(u);
      };
      next();
    });
  }

  function stopSpeaking() {
    if (!canSpeak) return;
    speakSession++;
    speechSynthesis.cancel();
    if (speaking) {
      speaking = false;
      emit();
      if (wake) setTimeout(safeStart, 300);
    }
  }

  return {
    supported: { recognition: !!SR, synthesis: canSpeak },
    on(evt, fn) { on[evt] = fn; },
    get speaking() { return speaking; },
    get wake() { return wake; },
    get active() { return active; },
    get muted() { return muted; },
    configure(opts = {}) {
      if (opts.rate) rate = +opts.rate;
      if (opts.pitch) pitch = +opts.pitch;
      if (opts.lang) lang = opts.lang;
      if (opts.voice !== undefined) { voiceName = opts.voice; pickVoice(); }
    },
    voices() { return canSpeak ? speechSynthesis.getVoices() : []; },
    get voiceName() { return voice ? voice.name : 'system default'; },
    setMuted(v) { muted = !!v; if (muted) stopSpeaking(); },
    listenOnce() {
      if (!SR) { on.error('unsupported'); return false; }
      if (!rec) rec = build();
      if (speaking) stopSpeaking();
      if (oneShot && active) { oneShot = false; if (!wake) { try { rec.stop(); } catch (e) {} } emit(); return false; }
      oneShot = true;
      if (!active) safeStart();
      emit();
      return true;
    },
    setWake(v) {
      if (!SR) { on.error('unsupported'); return false; }
      if (!rec) rec = build();
      wake = !!v;
      if (wake) { if (active) { try { rec.stop(); } catch (e) {} } else safeStart(); }
      else if (active) { try { rec.stop(); } catch (e) {} }
      emit();
      return wake;
    },
    speak,
    stopSpeaking,
    // iOS only lets a page speak after speech has started inside a tap: call from a click handler.
    prime() {
      if (!canSpeak) return;
      try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch (e) { /* ignore */ }
    },
  };
})();
