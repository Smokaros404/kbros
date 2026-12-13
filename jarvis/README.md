# J.A.R.V.I.S. — holographic voice assistant

A browser-based assistant with an Iron Man-style holographic HUD: animated arc-reactor core, wireframe globe, heading tape, live waveform, system gauges, weather, timers and notes. It runs on plain HTML, CSS and JavaScript, with no build step.

## Run it

Voice input needs a secure origin, so serve the folder rather than double-clicking the file:

```bash
cd jarvis
python3 -m http.server 8000
# open http://localhost:8000 in Chrome or Edge
```

Click **INITIALIZE**, allow the microphone and location when asked, then:

- press **Space** or click the core to talk once
- click the **bell** icon for hands-free mode, then just say "Jarvis, …"
- or type in the command bar (press `/` to focus it, `Esc` to stop speech)

Any static host works too, such as GitHub Pages or Netlify (HTTPS is required for the microphone).

## The AI core (optional)

Without a key, JARVIS runs every local skill below and answers questions from Wikipedia.
Open **Settings → Claude API key** to give it full conversation plus live web search
(news, scores, prices, anything current). The default model is Claude Opus 5.5; Sonnet 5.5
and Haiku 5.5 are faster options. Get a key at https://console.anthropic.com.

The key is stored only in this browser's localStorage, and requests go straight from your
browser to api.anthropic.com. Treat the page as personal: don't host it publicly with your key saved.

## What you can say

| Area | Examples |
|---|---|
| Time | "what time is it", "what's the date", "how many days until Christmas" |
| Weather | "what's the weather", "weather in Tokyo", "will it rain tomorrow", "do I need an umbrella" |
| System | "system status", "run a full diagnostic", "battery", "where am I" |
| Timers | "set a timer for 5 minutes", "remind me to call mum in 20 minutes", "wake me up at 7:30 am", "how much time is left", "cancel timers" |
| Notes | "take a note that…", "add milk to my list", "read my notes", "delete the last note", "clear notes" |
| Web | "open YouTube", "open github.com", "play lofi beats", "play Daft Punk on Spotify", "search for…", "search Amazon for…", "directions to the airport" |
| Knowledge | "who is Ada Lovelace", "define serendipity", "what's 15 percent of 240", "square root of 144" |
| Display | "red alert" / "stand down", "change the colour to gold", "full screen", "clear the screen" |
| Control | "mute" / "unmute", "go to sleep" / "wake up", "turn on hands free", "forget our conversation", "my name is Tony" |
| Fun | "tell me a joke", "flip a coin", "roll two dice", "pick a number between 1 and 100" |

With the AI core linked, anything else goes to Claude: "summarise today's tech news", "translate this to Greek", "plan my week".

## Browser notes

- **Speech recognition**: Chrome, Edge and Safari. Firefox has no speech recognition, so type instead.
- **Opening sites by voice**: browsers block pop-ups that don't come from a click. Allow pop-ups for this page, or use the **OPEN ↗** button JARVIS puts in the log.
- **Voice**: JARVIS picks a British male voice when your system has one (such as "Google UK English Male", "Microsoft Ryan" or "Daniel"). Choose a different one in Settings.
- **Data used**: Open-Meteo (weather), BigDataCloud (reverse geocoding), Wikipedia and dictionaryapi.dev. None of these need keys.

## Files

```
jarvis/
  index.html        HUD layout
  css/jarvis.css    holographic styling, themes, responsive layout
  js/sound.js       synthesized UI sounds (Web Audio)
  js/hud.js         canvas renderer: reactor, globe, tape, waveform
  js/voice.js       speech recognition + wake word + text-to-speech
  js/brain.js       command skills + Claude AI core
  js/main.js        panels, timers, notes, weather, settings, boot sequence
```
