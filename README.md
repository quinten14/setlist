# Setlist

Gym log for your phone. ChatGPT plans the workout, Setlist logs it. No API key, no account, no costs.

## How a session works

1. Pick the day (Push, Pull, Legs...) on the Train tab and tap **Copy prompt**. The prompt contains your last 3 matching sessions, so ChatGPT can apply progressive overload.
2. Tap **Open ChatGPT**, paste, send.
3. Copy ChatGPT's whole reply, come back, tap **Paste** and **Start workout**.
4. Tap a set to get +/- buttons and the plate loader. Tick it off and the rest timer starts.
5. Tap **Finish**: summary with new records. History and Progress fill up automatically.

Tip: fill in **You > About you** once (age, goal, equipment, injuries). It goes into every prompt.

## Files

- `index.html`, `styles.css`, `app.js`: the app (vanilla JS, no build step)
- `sw.js`, `manifest.webmanifest`, `icons/`: makes it installable and work offline
- Exercise pictures and instructions come from the public-domain [free-exercise-db](https://github.com/yuhonas/free-exercise-db), loaded via jsDelivr and cached on the phone.

## Data

Everything is stored in the browser on your phone (localStorage). Use **You > Download backup** now and then.

## Run locally

```
python -m http.server 8841
```

Then open http://localhost:8841. To use it on your phone it needs to be hosted on HTTPS (GitHub Pages or Netlify, both free).
