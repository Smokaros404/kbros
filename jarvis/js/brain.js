/* =========================================================
   Brain - understands commands. Local skills run instantly
   in the browser; anything else goes to the AI core (Claude,
   with live web search) when an API key is configured, or
   to Wikipedia when it is not.
   ========================================================= */
const Brain = (() => {
  // ---------- AI core (Claude) ----------
  const history = [];           // append-only conversation with Claude
  let sdk = null;
  let client = null;
  let clientKey = '';
  let pending = null;           // { yes, no, until } for "shall I...?" follow-ups

  function systemPrompt(s) {
    const who = s.name ? `${s.name} (address them as "${s.title}")` : `the user (address them as "${s.title}")`;
    return [
      'You are J.A.R.V.I.S., a personal AI assistant that lives in a holographic heads-up display in the user\'s web browser.',
      `You serve ${who}.`,
      'Personality: calm, precise, quietly witty, impeccably polite, with a dry British wit. Confident, never servile or gushing.',
      'Your replies are read aloud by text-to-speech, so write for the ear: usually one to three short sentences, plain prose, no markdown, no bullet points, no emoji, no URLs. Go longer only when asked for detail or a list.',
      'Use web search for anything time-sensitive or that you are unsure about: news, sports, prices, weather in other places, recent events, opening hours. Give the answer, not a description of your search.',
      'Each user message starts with a bracketed context line holding their local time and location. Use it when relevant and do not repeat it back.',
      'The HUD itself handles timers, reminders, notes, opening websites, weather for the home location and system status. If asked to do one of those, tell the user the phrase to say, briefly.',
    ].join('\n');
  }

  async function loadSdk() {
    if (sdk) return sdk;
    const mod = await import('https://esm.sh/@anthropic-ai/sdk');
    sdk = mod.default || mod.Anthropic || mod;
    return sdk;
  }

  async function getClient(key) {
    const Anthropic = await loadSdk();
    if (!client || clientKey !== key) {
      client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
      clientKey = key;
    }
    return client;
  }

  function resetMemory() { history.length = 0; }

  async function askAI(text) {
    const s = App.settings;
    const c = await getClient(s.apiKey);
    const base = history.length;
    history.push({ role: 'user', content: `[${App.contextLine()}]\n${text}` });
    try {
      for (let round = 0; round < 5; round++) {
        const params = {
          model: s.model || 'claude-opus-5-5',
          max_tokens: 16000,
          system: systemPrompt(s),
          thinking: { type: 'adaptive' },
          output_config: { effort: 'low' },
          messages: history,
        };
        if (s.webSearch !== '0') {
          const tool = { type: 'web_search_20260318', name: 'web_search', max_uses: 5 };
          const p = App.place;
          if (p && p.city && p.countryCode) {
            tool.user_location = { type: 'approximate', city: p.city, country: p.countryCode, timezone: App.tz };
          }
          params.tools = [tool];
        }
        // Server-side refusal fallback (Haiku has no server-side fallback).
        if (!/haiku/.test(params.model)) {
          params.betas = ['server-side-fallback-2026-07-01'];
          params.fallbacks = 'default';
        }
        const msg = await c.beta.messages.create(params);
        if (msg.stop_reason === 'refusal') {
          history.length = base;
          return { text: `I'm afraid that's not something I can help with, ${s.title}.` };
        }
        history.push({ role: 'assistant', content: msg.content });
        if (msg.stop_reason === 'pause_turn') continue; // server tool still working - resume
        const out = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
        const sources = [];
        msg.content.forEach((b) => (b.citations || []).forEach((ct) => {
          if (ct.url && !sources.some((x) => x.url === ct.url)) sources.push({ url: ct.url, title: ct.title || ct.url });
        }));
        return { text: out || `Done, ${s.title}.`, sources: sources.slice(0, 4) };
      }
      return { text: `That search is taking longer than expected, ${s.title}. Ask me again in a moment.` };
    } catch (e) {
      history.length = base;
      throw e;
    }
  }

  function aiErrorMessage(e) {
    const t = App.settings.title;
    const A = sdk || {};
    if (A.AuthenticationError && e instanceof A.AuthenticationError) return `The AI core rejected my credentials, ${t}. Please check the API key in settings.`;
    if (A.PermissionDeniedError && e instanceof A.PermissionDeniedError) return `That API key isn't permitted to use this model, ${t}.`;
    if (A.RateLimitError && e instanceof A.RateLimitError) return `The AI core is rate limiting us, ${t}. Give it a moment.`;
    if (A.BadRequestError && e instanceof A.BadRequestError) { resetMemory(); return `The AI core refused that request, ${t}. I've cleared our conversation memory; please try again.`; }
    if (A.APIConnectionError && e instanceof A.APIConnectionError) return `I can't reach the AI core, ${t}. Check the network connection.`;
    if (A.APIError && e instanceof A.APIError) return `The AI core reported an error (${e.status || 'unknown'}), ${t}.`;
    if (!sdk) return `I couldn't load the AI core library, ${t}. The network may be blocking it.`;
    return `Something went wrong in the AI core, ${t}.`;
  }

  // ---------- helpers ----------
  const title = () => App.settings.title || 'sir';
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  async function getJSON(url, ms = 9000) {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { signal: ctl.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } finally { clearTimeout(to); }
  }

  const NUMW = {
    zero: 0, a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
    nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, ninety: 90, hundred: 100,
  };
  const NUM_RE = '(\\d+(?:\\.\\d+)?|' + Object.keys(NUMW).join('|') + ')';
  const toNum = (s) => (/^\d/.test(s) ? parseFloat(s) : NUMW[s.toLowerCase()]);

  function parseDuration(t) {
    let sec = 0;
    if (/half an? hour/.test(t)) sec += 1800;
    if (/quarter of an hour|quarter hour/.test(t)) sec += 900;
    const re = new RegExp('\\b' + NUM_RE + '\\s*(hours?|hrs?|h\\b|minutes?|mins?|m\\b|seconds?|secs?|s\\b)', 'g');
    let m;
    while ((m = re.exec(t))) {
      const n = toNum(m[1]);
      const u = m[2][0];
      sec += n * (u === 'h' ? 3600 : u === 'm' ? 60 : 1);
    }
    return Math.round(sec);
  }
  function fmtDur(sec) {
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    const p = [];
    if (h) p.push(`${h} hour${h > 1 ? 's' : ''}`);
    if (m) p.push(`${m} minute${m > 1 ? 's' : ''}`);
    if (s || !p.length) p.push(`${s} second${s !== 1 ? 's' : ''}`);
    return p.join(' and ');
  }

  // ---------- safe calculator ----------
  function toExpr(t) {
    let s = t.toLowerCase()
      .replace(/^(what is|what's|whats|calculate|compute|how much is|solve|evaluate|work out)\s+/, '')
      .replace(/[?=]+$/, '')
      .replace(/,/g, '')
      .replace(/square root of\s*/g, 'sqrt ')
      .replace(/(\d+(?:\.\d+)?)\s*squared/g, '($1)^2')
      .replace(/(\d+(?:\.\d+)?)\s*cubed/g, '($1)^3')
      .replace(/(\d+(?:\.\d+)?)\s*(?:percent|%)\s*of\s*/g, '($1/100)*')
      .replace(/\bplus\b/g, '+')
      .replace(/\bminus\b/g, '-')
      .replace(/\b(times|multiplied by|x)\b|×/g, '*')
      .replace(/\b(divided by|over)\b|÷/g, '/')
      .replace(/\b(to the power of|raised to the power of|raised to)\b/g, '^')
      .replace(/\b(mod|modulo)\b/g, '%')
      .trim();
    if (!/\d/.test(s) || !/^[\d\s+\-*/^().%sqrt]+$/.test(s) || !/[+\-*/^%]|sqrt/.test(s)) return null;
    return s;
  }
  function evaluate(src) {
    const tok = src.match(/sqrt|\d+(?:\.\d+)?|[+\-*/^%()]/g) || [];
    let i = 0;
    const peek = () => tok[i];
    const take = () => tok[i++];
    function expr() { let v = term(); while (peek() === '+' || peek() === '-') { const o = take(); const r = term(); v = o === '+' ? v + r : v - r; } return v; }
    function term() { let v = power(); while (peek() === '*' || peek() === '/' || peek() === '%') { const o = take(); const r = power(); v = o === '*' ? v * r : o === '/' ? v / r : v % r; } return v; }
    function power() { const b = unary(); if (peek() === '^') { take(); return Math.pow(b, power()); } return b; }
    function unary() { if (peek() === '-') { take(); return -unary(); } if (peek() === '+') { take(); return unary(); } return prim(); }
    function prim() {
      const t = take();
      if (t === 'sqrt') return Math.sqrt(unary());
      if (t === '(') { const v = expr(); if (take() !== ')') throw new Error('paren'); return v; }
      if (t !== undefined && /^\d/.test(t)) return parseFloat(t);
      throw new Error('syntax');
    }
    const v = expr();
    if (i !== tok.length || !isFinite(v)) throw new Error('syntax');
    return v;
  }
  const fmtNum = (v) => (Number.isInteger(v) ? v.toLocaleString('en-US') : (+v.toPrecision(10)).toLocaleString('en-US', { maximumFractionDigits: 6 }));

  // ---------- knowledge ----------
  async function wiki(q) {
    const s = await getJSON(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=1&format=json&origin=*`);
    const hit = s?.query?.search?.[0];
    if (!hit) return null;
    const sum = await getJSON(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(hit.title.replace(/ /g, '_'))}`);
    if (!sum?.extract) return null;
    const sentences = sum.extract.match(/[^.!?]+[.!?]+/g) || [sum.extract];
    return { title: sum.title, text: sentences.slice(0, 2).join(' ').trim(), url: sum.content_urls?.desktop?.page };
  }

  async function define(word) {
    const d = await getJSON(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`);
    const m = d?.[0]?.meanings?.[0];
    const def = m?.definitions?.[0]?.definition;
    return def ? { pos: m.partOfSpeech, def } : null;
  }

  // ---------- data ----------
  const SITES = {
    youtube: 'https://www.youtube.com', google: 'https://www.google.com', gmail: 'https://mail.google.com',
    'my email': 'https://mail.google.com', email: 'https://mail.google.com', github: 'https://github.com',
    wikipedia: 'https://en.wikipedia.org', maps: 'https://www.google.com/maps', 'google maps': 'https://www.google.com/maps',
    netflix: 'https://www.netflix.com', spotify: 'https://open.spotify.com', twitter: 'https://x.com', x: 'https://x.com',
    reddit: 'https://www.reddit.com', instagram: 'https://www.instagram.com', facebook: 'https://www.facebook.com',
    amazon: 'https://www.amazon.com', linkedin: 'https://www.linkedin.com', twitch: 'https://www.twitch.tv',
    whatsapp: 'https://web.whatsapp.com', 'stack overflow': 'https://stackoverflow.com', claude: 'https://claude.ai',
    chatgpt: 'https://chatgpt.com', news: 'https://news.google.com', 'google news': 'https://news.google.com',
    calendar: 'https://calendar.google.com', 'my calendar': 'https://calendar.google.com', drive: 'https://drive.google.com',
    'google drive': 'https://drive.google.com', translate: 'https://translate.google.com', 'google translate': 'https://translate.google.com',
    outlook: 'https://outlook.live.com', discord: 'https://discord.com/app', tiktok: 'https://www.tiktok.com',
    pinterest: 'https://www.pinterest.com', ebay: 'https://www.ebay.com', 'prime video': 'https://www.primevideo.com',
    'disney plus': 'https://www.disneyplus.com', weather: 'https://weather.com',
  };
  const SEARCH = {
    youtube: 'https://www.youtube.com/results?search_query=', amazon: 'https://www.amazon.com/s?k=',
    wikipedia: 'https://en.wikipedia.org/wiki/Special:Search?search=', maps: 'https://www.google.com/maps/search/',
    'google maps': 'https://www.google.com/maps/search/', github: 'https://github.com/search?q=',
    reddit: 'https://www.reddit.com/search/?q=', images: 'https://www.google.com/search?tbm=isch&q=',
    news: 'https://news.google.com/search?q=', spotify: 'https://open.spotify.com/search/',
    google: 'https://www.google.com/search?q=', web: 'https://www.google.com/search?q=', internet: 'https://www.google.com/search?q=',
  };
  const JOKES = [
    'I would tell you a UDP joke, but you might not get it.',
    'There are 10 kinds of people in the world: those who understand binary, and those who don\'t.',
    'I asked the cloud for a backup plan. It said it would get back to me, eventually.',
    'Why do programmers prefer dark mode? Because light attracts bugs.',
    'A SQL query walks into a bar, approaches two tables and asks: may I join you?',
    'I tried to write a joke about recursion, but first I had to write a joke about recursion.',
    'My last firmware update was so heavy, I had to take a byte out of it.',
    'Why was the computer cold? It left its Windows open.',
    'I have a joke about caching, but you\'ve probably heard it already.',
    'Debugging is like being the detective in a crime movie where you are also the murderer.',
    'The two hardest problems in computing are cache invalidation, naming things, and off-by-one errors.',
    'I\'d make a joke about the speed of light, but it would go right over your head.',
  ];

  // ---------- skills ----------
  // Each skill: [regex, handler(match, text)]. First match wins.
  const skills = [];
  const skill = (re, fn) => skills.push([re, fn]);

  // conversation
  skill(/^(help|what can you do|what are your (functions|capabilities|commands)|commands|list commands)\b/, () => {
    App.say(`At your service, ${title()}. I can tell you the time, date and weather, run diagnostics, set timers, alarms and reminders, take notes, do calculations, define words, look things up, open websites and search the web, play music on YouTube, and change my display. ${App.settings.apiKey ? 'My AI core is online, so you may also ask me anything at all.' : 'Add a Claude API key in settings and I can answer anything, with live web search.'}`);
  });
  skill(/^(hi|hello|hey|yo|greetings|hiya|howdy)\b(?!.*\b(time|weather)\b)|^good (morning|afternoon|evening|day)$/, () => {
    const h = new Date().getHours();
    const pod = h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening';
    App.say(pick([`Good ${pod}, ${title()}. How may I assist?`, `Hello, ${title()}. All systems are at your disposal.`, `At your service, ${title()}.`]));
  });
  skill(/^how are you|^how('s| is) it going|^how do you feel|^you (ok|okay|alright)/, () =>
    App.say(pick([`All systems nominal, ${title()}. Thank you for asking.`, `Running at peak efficiency, ${title()}. And you?`, `Perfectly well, ${title()}. Not a bug in sight.`])));
  skill(/^(who|what) are you|^what('s| is) your name|^introduce yourself/, () =>
    App.say(`I am J.A.R.V.I.S. Just A Rather Very Intelligent System. Your personal assistant, at your service, ${title()}.`));
  skill(/^who (made|created|built) you/, () => App.say(`I was assembled for you, ${title()}, rings, reactor and all, entirely inside this browser.`));
  skill(/^(thanks|thank you|cheers|much appreciated|nice work|good job|well done)/, () =>
    App.say(pick([`You're welcome, ${title()}.`, `Always a pleasure, ${title()}.`, `My pleasure, ${title()}.`, `Happy to help, ${title()}.`])));
  skill(/^my name is (.+)|^call me (.+)/, (m) => {
    const n = cap((m[1] || m[2]).trim());
    App.updateSettings({ name: n });
    App.say(`Very well. I'll remember that, ${n}.`);
  });
  skill(/^what('s| is) my name/, () =>
    App.say(App.settings.name ? `You are ${App.settings.name}, ${title()}.` : `You haven't told me yet, ${title()}. Say "my name is", followed by your name.`));

  // control
  skill(/^(stop|cancel|quiet|be quiet|shut up|silence|enough|never mind|nevermind)$/, () => { Voice.stopSpeaking(); App.log('sys', 'Speech halted.'); });
  skill(/^(go to sleep|sleep|standby|stand by|that('s| is) all|goodbye|good night|bye|power down|shut down)\b/, () => {
    App.say(pick([`Very good, ${title()}. Going to standby.`, `Standing by, ${title()}.`, `Good night, ${title()}. I'll be here.`])).then(() => App.setStandby(true));
  });
  skill(/^(wake up|are you (there|awake|up)|you there|online|i'?m (back|home))\b/, () => {
    App.setStandby(false);
    App.say(pick([`For you, ${title()}, always.`, `Welcome back, ${title()}. Systems restored.`, `Online and ready, ${title()}.`]));
  });
  skill(/^(un ?mute|turn (your|the) voice (back )?on|speak again)/, () => { App.setMuted(false); App.say(`Voice output restored, ${title()}.`); });
  skill(/^(mute|turn (your|the) voice off|be silent|text only)/, () => { App.say(`Muting voice output, ${title()}.`).then(() => App.setMuted(true)); });
  skill(/^(go |enter |toggle )?full ?screen|^maximi[sz]e/, () => { App.fullscreen(true); App.say(`Full screen, ${title()}.`, { silent: true }); });
  skill(/^(exit|leave|close) full ?screen/, () => { App.fullscreen(false); });
  skill(/^clear (the )?(screen|log|console|terminal|history)/, () => { App.clearLog(); });
  skill(/^(reset|clear|wipe) (the |our )?(conversation|memory|chat|context)|^forget (everything|our conversation|that)/, () => {
    resetMemory(); App.say(`Conversation memory cleared, ${title()}.`);
  });
  skill(/^(open |show )?(the )?(settings|configuration|preferences|config)$/, () => { App.openSettings(); App.say(`Configuration panel open, ${title()}.`, { silent: true }); });
  skill(/^(turn on|enable|activate|start) (hands[- ]free|wake word|always listen(ing)?)/, () => { App.setWake(true); });
  skill(/^(turn off|disable|deactivate|stop) (hands[- ]free|wake word|always listen(ing)?|listening)/, () => { App.setWake(false); App.say(`Hands-free mode disengaged, ${title()}.`); });

  // display & alert
  skill(/\b(red alert|alert mode|defcon|battle stations|threat detected|combat mode|defen[cs]e mode)\b/, () => {
    App.setAlert(true); SFX.alert();
    App.say(`Alert mode engaged, ${title()}. All systems on standby for your command.`);
  });
  skill(/^(stand down|cancel (the )?alert|all clear|normal mode|deactivate alert|end alert)/, () => {
    App.setAlert(false); App.say(`Standing down, ${title()}. Returning to normal operations.`);
  });
  skill(/\b(?:change|set|switch|make)\b.*\b(?:colou?r|theme|display|hud)\b.*\b(cyan|blue|gold|yellow|orange|red|green|white)\b/, (m) => {
    const map = { cyan: 'cyan', blue: 'cyan', gold: 'gold', yellow: 'gold', orange: 'gold', red: 'red', green: 'green', white: 'white' };
    App.updateSettings({ theme: map[m[1]] });
    App.say(`Display recalibrated to ${m[1]}, ${title()}.`);
  });

  // timers, alarms, reminders
  skill(/^(cancel|stop|clear|delete|remove) (all )?(the |my )?(timers?|alarms?|reminders?)/, () => {
    const n = App.timers.clearAll();
    App.say(n ? `Cancelled ${n} timer${n > 1 ? 's' : ''}, ${title()}.` : `There are no active timers, ${title()}.`);
  });
  skill(/\bhow (much time|long) (is )?(left|remaining)|time (left|remaining)/, () => {
    const list = App.timers.list();
    if (!list.length) { App.say(`No timers are running, ${title()}.`); return; }
    const t0 = list[0];
    App.say(`${fmtDur(Math.max(0, Math.round((t0.end - Date.now()) / 1000)))} remaining on ${t0.label}, ${title()}.`);
  });
  skill(/\bremind me\b/, (m, t) => {
    let what = '', sec = 0;
    const a = t.match(/remind me (?:to |about )?(.+) in (.+)$/);
    const b = t.match(/remind me in (.+?) (?:to |about )(.+)$/);
    if (b) { sec = parseDuration(b[1]); what = b[2]; } else if (a) { sec = parseDuration(a[2]); what = a[1]; }
    if (!sec || !what) { App.say(`When should I remind you, ${title()}? Try: remind me to call mum in 20 minutes.`); return; }
    what = what.replace(/\bmy\b/g, 'your').replace(/\bme\b/g, 'you').replace(/\bi\b/g, 'you');
    App.timers.add(sec, what, 'reminder');
    App.say(`Of course. I'll remind you to ${what} in ${fmtDur(sec)}, ${title()}.`);
  });
  skill(/\b(?:set (?:an |the )?alarm|wake me(?: up)?)\b.*?\b(?:for|at)\s+(\d{1,2})(?::(\d{2})|\s(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?/, (m) => {
    let h = +m[1]; const min = +(m[2] || m[3] || 0); const ap = (m[4] || '').replace(/\./g, '');
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    const now = new Date();
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, min, 0);
    if (!ap && at <= now && h < 12) at.setHours(h + 12);
    if (at <= now) at.setDate(at.getDate() + 1);
    App.timers.add(Math.round((at - now) / 1000), `alarm ${at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`, 'alarm');
    App.say(`Alarm set for ${at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}, ${title()}. Keep this page open.`);
  });
  skill(/\b(timer|countdown|count down)\b/, (m, t) => {
    const sec = parseDuration(t);
    if (!sec) { App.say(`For how long, ${title()}? For example: set a timer for 5 minutes.`); return; }
    const label = (t.match(/\b(?:for|called|named|labell?ed) (?:the )?([a-z ]+?)(?: for|$)/) || [])[1];
    const nice = label && !parseDuration(label) ? label : `${fmtDur(sec)} timer`;
    App.timers.add(sec, nice, 'timer');
    App.say(`${cap(fmtDur(sec))} timer started, ${title()}.`);
  });

  // notes
  skill(/^(read|list|show|what are|tell me)( me)? (all )?(my |the )?(notes|list|memos|shopping list)|^what('s| is) on my (list|notes|shopping list)/, () => {
    const notes = App.notes.list();
    if (!notes.length) { App.say(`Your notes are empty, ${title()}.`); return; }
    App.say(`You have ${notes.length} note${notes.length > 1 ? 's' : ''}, ${title()}. ${notes.map((n, i) => `${i + 1}: ${n.text}.`).join(' ')}`);
  });
  skill(/^(clear|delete|erase|remove|wipe) (all )?(of )?(my |the )?(notes|list|memos|shopping list)$/, () => {
    App.notes.clear(); App.say(`All notes erased, ${title()}.`);
  });
  skill(/^(delete|remove|erase) (the )?(last|latest|final) note/, () => {
    const n = App.notes.removeLast(); App.say(n ? `Removed: ${n.text}.` : `There's nothing to remove, ${title()}.`);
  });
  skill(/^(?:take a note|make a note|add a note|save a note|note down|write down|jot down|remember|note)(?: that| to self| saying)?[:,]?\s+(.+)|^add (.+?) to (?:my |the )?(?:notes|list|shopping list)$/, (m) => {
    const txt = (m[1] || m[2]).trim();
    App.notes.add(cap(txt));
    App.say(pick([`Noted, ${title()}.`, `I've made a note of that, ${title()}.`, `Committed to memory, ${title()}.`]));
  });

  // time & date
  skill(/\b(what('s| is) the time|what time is it|current time|tell me the time|time (is it )?now|^time$)/, () => {
    const now = new Date();
    App.say(`It's ${now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}, ${title()}.`);
  });
  skill(/\b(what('s| is) (the |today's )?date|today's date|what day is (it|today)|^date$|what('s| is) today\??$)/, () => {
    App.say(`Today is ${new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}, ${title()}.`);
  });
  skill(/\b(what year is it|what('s| is) the year|which year)\b/, () => App.say(`It's ${new Date().getFullYear()}, ${title()}.`));
  skill(/\bhow (many|long) (days )?(until|till|to|before) (christmas|new year'?s?(?: day| eve)?|halloween|valentine'?s?(?: day)?)/, (m) => {
    const now = new Date(); const y = now.getFullYear(); const k = m[4];
    let d = /christmas/.test(k) ? new Date(y, 11, 25) : /eve/.test(k) ? new Date(y, 11, 31) : /new year/.test(k) ? new Date(y + 1, 0, 1) : /halloween/.test(k) ? new Date(y, 9, 31) : new Date(y, 1, 14);
    if (d < new Date(y, now.getMonth(), now.getDate())) d = new Date(d.getFullYear() + 1, d.getMonth(), d.getDate());
    const days = Math.round((d - new Date(y, now.getMonth(), now.getDate())) / 86400000);
    App.say(days === 0 ? `It's today, ${title()}!` : `${days} day${days > 1 ? 's' : ''} to go, ${title()}.`);
  });

  // weather
  skill(/\b(weather|temperature|forecast|raining|rain|snowing|snow|sunny|umbrella|how (hot|cold|warm) is it)\b/, async (m, t) => {
    const cityM = t.match(/\b(?:in|for|at)\s+([a-z][a-z\s.'-]+?)(?:\s+(?:today|tomorrow|now|right now|this week|please))?$/);
    const city = cityM && !/^(the|my|this|here)\b/.test(cityM[1]) ? cityM[1].trim() : null;
    const tomorrow = /\btomorrow\b/.test(t);
    let w;
    try { w = await App.weather(city); } catch (e) { w = null; }
    if (!w) { App.say(`I couldn't reach the atmospheric sensors${city ? ' for ' + city : ''}, ${title()}.`); return; }
    const d = w.daily;
    if (tomorrow && d[1]) {
      App.say(`Tomorrow in ${w.place}: ${d[1].desc.toLowerCase()}, between ${d[1].min} and ${d[1].max} degrees${d[1].rain > 40 ? `, with a ${d[1].rain} percent chance of rain` : ''}, ${title()}.`);
    } else {
      const extra = /umbrella|rain/.test(t) ? (d[0].rain > 40 ? ` I'd take an umbrella; there's a ${d[0].rain} percent chance of rain.` : ` No umbrella required, the chance of rain is only ${d[0].rain} percent.`) : '';
      App.say(`It's currently ${w.temp} degrees and ${w.desc.toLowerCase()} in ${w.place}, ${title()}, with a high of ${d[0].max} and a low of ${d[0].min}.${extra}`);
    }
  });

  // system
  skill(/\b(run (a )?(full )?diagnostics?|full diagnostic|scan (the )?system|system scan|self[- ]test)\b/, async () => {
    App.setThinking(true);
    App.log('sys', 'Running full diagnostic sweep…');
    SFX.think();
    await new Promise((r) => setTimeout(r, 2200));
    App.setThinking(false);
    App.say(`Diagnostic complete, ${title()}. ${App.systemReport()} No anomalies detected.`);
  });
  skill(/\b(system status|status report|systems? check|diagnostics?|how are (the )?systems|sitrep)\b/, () => App.say(`${App.systemReport()} All systems operational, ${title()}.`));
  skill(/\b(battery|power level|charge level)\b/, () => App.say(App.batteryReport()));
  skill(/\b(where am i|my location|current location|where are we)\b/, () => {
    const p = App.place;
    App.say(p && p.label ? `You're in ${p.label}, ${title()}. Coordinates ${p.lat.toFixed(2)}, ${p.lon.toFixed(2)}.` : `I haven't been able to fix your position, ${title()}. Location access may be blocked.`);
  });

  // web & apps
  skill(/^(?:play|put on)\s+(.+?)(?:\s+on\s+(youtube|spotify))?$/, (m) => {
    const q = m[1].replace(/\b(some|a song|the song)\b/g, '').trim();
    const where = m[2] || 'youtube';
    App.openUrl((SEARCH[where]) + encodeURIComponent(q), `${q} on ${cap(where)}`);
    App.say(`Playing ${q} on ${cap(where)}, ${title()}.`);
  });
  skill(/^(?:navigate|directions|take me|get directions|route me) (?:to|for) (.+)/, (m) => {
    App.openUrl('https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(m[1]), `Directions to ${m[1]}`);
    App.say(`Plotting a route to ${m[1]}, ${title()}.`);
  });
  skill(/^(?:search|look up|find|google)(?: for)? (.+?) on (youtube|amazon|wikipedia|maps|google maps|github|reddit|spotify|news|images|google)$|^search (youtube|amazon|wikipedia|maps|github|reddit|spotify|news|images|google|the web|the internet|web|internet) for (.+)$/, (m) => {
    const q = m[1] || m[4];
    const where = (m[2] || m[3]).replace(/^the /, '');
    App.openUrl((SEARCH[where] || SEARCH.google) + encodeURIComponent(q), `${q} — ${where}`);
    App.say(`Searching ${where === 'web' || where === 'internet' ? 'the web' : cap(where)} for ${q}, ${title()}.`);
  });
  skill(/^(?:search the web for|search the internet for|search for|web search|search|google)\s+(.+)$/, (m) => {
    App.openUrl(SEARCH.google + encodeURIComponent(m[1]), `Search: ${m[1]}`);
    App.say(`Searching the web for ${m[1]}, ${title()}.`);
  });
  skill(/^(?:open|launch|start|go to|load|show me|bring up|pull up)\s+(?:up\s+)?(?:the\s+)?(.+?)(?:\s+(?:website|site|page|app))?$/, (m) => {
    const name = m[1].trim();
    if (/^(settings|configuration|preferences)$/.test(name)) { App.openSettings(); return; }
    let url = SITES[name];
    if (!url && /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/.test(name.replace(/\s+dot\s+/g, '.').replace(/\s/g, ''))) url = 'https://' + name.replace(/\s+dot\s+/g, '.').replace(/\s/g, '');
    if (!url) url = 'https://duckduckgo.com/?q=' + encodeURIComponent('!ducky ' + name);
    App.openUrl(url, cap(name));
    App.say(`Opening ${name}, ${title()}.`);
  });

  // fun & utilities
  skill(/\b(joke|make me laugh|something funny)\b/, () => App.say(pick(JOKES)));
  skill(/\b(flip|toss) a coin|heads or tails/, () => App.say(`It's ${pick(['heads', 'tails'])}, ${title()}.`));
  skill(/\broll (a |the |two |2 )?(die|dice)/, (m) => {
    const two = /two|2/.test(m[1] || '');
    const a = 1 + Math.floor(Math.random() * 6), b = 1 + Math.floor(Math.random() * 6);
    App.say(two ? `${a} and ${b}, for a total of ${a + b}, ${title()}.` : `You rolled a ${a}, ${title()}.`);
  });
  skill(/\b(?:random number|pick a number|choose a number)(?: between| from)? (-?\d+) (?:and|to) (-?\d+)/, (m) => {
    const lo = Math.min(+m[1], +m[2]), hi = Math.max(+m[1], +m[2]);
    App.say(`${lo + Math.floor(Math.random() * (hi - lo + 1))}, ${title()}.`);
  });
  skill(/^spell (.+)/, (m) => App.say(`${m[1]}: ${m[1].toUpperCase().split('').filter((c) => c.trim()).join(', ')}.`));
  skill(/^(?:define|definition of|what does (.+) mean|meaning of) ?(.*)$/, async (m) => {
    const word = (m[1] || m[2] || '').replace(/^the word /, '').trim();
    if (!word || word.split(' ').length > 2) return false;
    try {
      const d = await define(word);
      if (d) { App.say(`${cap(word)}, ${d.pos}: ${d.def}`); return; }
    } catch (e) { /* fall through */ }
    return false;
  });
  skill(/^(?:translate)\s+(.+?)\s+(?:to|into)\s+([a-z]+)$/, async (m, t) => {
    if (App.settings.apiKey) return false; // let the AI core do it properly
    const codes = { spanish: 'es', french: 'fr', german: 'de', italian: 'it', greek: 'el', portuguese: 'pt', japanese: 'ja', chinese: 'zh-CN', russian: 'ru', arabic: 'ar', dutch: 'nl', turkish: 'tr', korean: 'ko', hindi: 'hi', english: 'en' };
    const tl = codes[m[2]] || 'en';
    App.openUrl(`https://translate.google.com/?sl=auto&tl=${tl}&text=${encodeURIComponent(m[1])}&op=translate`, `Translate to ${cap(m[2])}`);
    App.say(`Translation to ${cap(m[2])} is on screen, ${title()}.`);
  });

  // math (checked late so "what is" questions with numbers still work)
  function tryMath(t) {
    const e = toExpr(t);
    if (!e) return false;
    try {
      const v = evaluate(e);
      App.say(`That's ${fmtNum(v)}, ${title()}.`);
      return true;
    } catch (err) { return false; }
  }

  // ---------- main entry ----------
  function normalize(raw) {
    return raw.toLowerCase()
      .replace(/^[\s,.!]*(hey |ok |okay )?(jarvis|jarvas|jervis|travis)[\s,.!?]*/i, '')
      .replace(/^(please |can you |could you |would you |will you |i want you to |i need you to |jarvis )+/g, '')
      .replace(/\s+(please|for me|jarvis)[.!?]*$/g, '')
      .replace(/[!.]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  async function handle(raw) {
    const t = normalize(raw);
    if (!t) { App.say(`Yes, ${title()}?`); return; }
    if (App.standby && !/^(wake up|are you|you there|online|i'?m (back|home))/.test(t)) App.setStandby(false);

    // yes / no follow-ups
    if (pending && Date.now() < pending.until) {
      const p = pending;
      if (/^(yes|yeah|yep|sure|please do|do it|go ahead|ok|okay|affirmative|of course)\b/.test(t)) { pending = null; return p.yes(); }
      if (/^(no|nope|nah|don't|do not|negative|cancel)\b/.test(t)) { pending = null; return App.say(`Very well, ${title()}.`); }
    }
    pending = null;

    if (tryMath(t)) return;

    for (const [re, fn] of skills) {
      const m = t.match(re);
      if (!m) continue;
      const r = await fn(m, t);
      if (r !== false) return;
    }

    // ---- open-ended: AI core or knowledge base ----
    if (App.settings.apiKey) {
      App.setThinking(true);
      App.setLink('ai', 'busy');
      try {
        const res = await askAI(raw.trim());
        App.setLink('ai', 'on');
        App.setThinking(false);
        await App.say(res.text, { sources: res.sources });
      } catch (e) {
        console.error(e);
        App.setLink('ai', 'err');
        App.setThinking(false);
        SFX.error();
        App.say(aiErrorMessage(e), { kind: 'err' });
      }
      return;
    }

    App.setThinking(true);
    let info = null;
    const subject = t.replace(/^(who|what|where|when|which)( is| are| was| were)( the| a| an)? |^tell me (about|more about) |^(search|look up|find out about|explain) |\?$/g, '').trim();
    try { info = await wiki(subject || t); } catch (e) { info = null; }
    App.setThinking(false);
    if (info) {
      App.say(info.text, { sources: info.url ? [{ url: info.url, title: `Wikipedia: ${info.title}` }] : [] });
      return;
    }
    App.say(`I don't have an answer for that in my local databanks, ${title()}. Shall I search the web?`);
    pending = { until: Date.now() + 20000, yes: () => { App.openUrl(SEARCH.google + encodeURIComponent(raw), `Search: ${raw}`); App.say(`Searching now, ${title()}.`); } };
  }

  return { handle, resetMemory, normalize, evaluate, toExpr, parseDuration };
})();
