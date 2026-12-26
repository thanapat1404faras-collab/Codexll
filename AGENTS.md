# AETHERFORGE (`studio-flow`)

AETHERFORGE is a public Next.js app for Roblox map work. The published slug is `studio-flow`. The UI is Thai-first, works on phone and desktop, and has no login wall.

## Five separated tabs

Keep these divisions separate. Do not merge their state or navigation.

1. **Game Forge** (`แผนกสร้างเกม`) — load a `.rbxl` / `.rbxlx` in the browser, run the 6-stage build tracker, Stop Build, and Grok × Codex dual lanes.
2. **NOVA Companion** (`แผนก AI พูดคุย`) — casual companion chat and map-idea handoff.
3. **Deep Search** (`แผนก AI ค้นหาข้อมูล`) — research answers with source links.
4. **Local Apps + Device/Network HUD** (`แผนกแอปในเครื่อง`) — local URI launchers plus the device and network HUD.
5. **Real-Time Summary Sheet** (`ชีตสรุปเรียลไทม์`) — live roster, activity, and device sheets.

Map parse and merge stay in the browser with `fzstd`. Do not move `.rbxl` / `.rbxlx` parsing onto the server, and do not import `node:fs`, `node:dns`, `node:zlib`, `Buffer`, or `rbx-dom` into client code.

The 5-tab app stays at `/`. The portable World Studio is a separate page at `/Aetherforge.html` and `/world-studio`. Do not rewrite `/` to that page.

`studio/bridge.mjs` is optional and offline-only for local `npm run link` and `tests/portable.test.mjs`. Do not import it from Next.js pages or API routes.

## Public-app security rules

- The app must stay **Public**. Anyone with the link can open it. Do not add a login wall, owner passcode, or sign-in gate.
- Never add remote PC control, remote command execution, or a device-control channel.
- Never commit `.env`, `.env.*`, API keys, tokens, passwords, or other secrets.
- Never make an unauthenticated public endpoint call a paid external AI API with server keys (`XAI_API_KEY`, `OPENAI_API_KEY`, or similar).
- `GET /api/ai-status` is **keys-only**. It may report whether those server keys are set. It must not call Grok, OpenAI, or any other paid model API, and it must never return secret values.
- Browser AI calls may use a key the visitor typed in the page. Server routes must not spend owner quota for anonymous visitors.
- Keep outbound fetches on allowlisted public hosts. Do not add open proxies or visitor-controlled server-side URLs.

## Verification

Use Node 22. From the repo root:

```bash
npm ci
npm run lint
npx tsc --noEmit
npm test
npm run build
```

`package.json` scripts:

- `lint` → `npm run lint`
- `test` → `npm test`
- `build` → `npm run build`

There is no `typecheck` script. Typecheck with `npx tsc --noEmit`.

Stop any local `next start` / `next dev` process before `npm run build` if it is using `.next`.

## Co-development with Grok Bot

Codex and Grok Bot share this repository.

- Work on a feature branch.
- Open a pull request to `main`, or keep the change modular and limited to the files you own.
- Do not rewrite unrelated Game Forge, map-binary, or API files while the other agent is editing them.
- After the PR lands on `main`, Grok Bot's GitHub listener can review, run the same verification commands, and republish `studio-flow`.

GitHub Actions runs lint, typecheck, tests, and the production build on every push and pull request to `main`.
