# Sales Coach

Writes down a sales call as it happens and coaches you while you talk. A fun build, not a company product.

- **Live words, two ways.** The browser's own speech service (Chrome, Edge, Safari), or a speech model that runs on your computer ([Moonshine](https://huggingface.co/onnx-community/moonshine-base-ONNX)), so no sound leaves it. Computers start on the model (it loses fewer words); phones start on the browser's service. If one of the two cannot start, the other takes over and the page says so.
- **Who is talking.** The first voice is You; a clearly different one is Them. Tap a name to fix it. Or share the call's tab, and each side gets its own line.
- **Coach.** `src/coach.ts`: fixed rules, not an AI model. Talk and listen, pace, fillers, questions, long stretches, objections, next steps, a tip about every 30 seconds, and three things to do better at the end.
- **Saved calls.** Upstash Redis (free plan) behind one passcode. Only text is saved, never sound.

```sh
npm ci --ignore-scripts && npm run ort
npm test
npm run build
```

Server settings: `KV_REST_API_URL`, `KV_REST_API_TOKEN`, `APP_PASSCODE`, `SESSION_SECRET`.

`desktop/` is the Mac app (Electron), built, opened and tested by the `Mac app` workflow. It is not signed.
