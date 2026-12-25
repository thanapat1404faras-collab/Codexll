# Roblox AI Studio Flow

แดชบอร์ดเว็บโทนมืดสำหรับออกแบบและสร้างแมพ Roblox Studio ด้วยทีมเอเจนต์ AI แบบสตูดิโอเกม

A dark, Thai-first multi-agent dashboard that turns a prompt into a Roblox map, procedural 3D assets, VFX/lighting, Luau scripts, a downloadable `.rbxmx` model, and a Command Bar installer.

## Features

- Enterprise-style agent org chart: Studio Director, Game Designer, Map Architect, 3D Model Artist, VFX & Lighting, Luau Scripter, QA, Studio Packager
- Quality gates G0 / G1 / G2 and live node states
- Prompt console with Thai quick-start templates
- Token-saving modes: Eco / Balanced / Quality, compact JSON handoffs, cache, budget cap, per-agent toggles
- Providers: OpenAI/Codex, Gemini, Groq, OpenRouter, Hugging Face, Ollama/custom, plus optional Meshy/Tripo
- Demo mode runs the full pipeline with real Luau, a 3D preview, and a real `.rbxmx` file when no API key is set
- API keys stay in browser `localStorage` and are proxied by `/api/ai` (never stored on the server)

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Demo mode is on until you add a provider key in **ตั้งค่า AI**.

## Export to Roblox Studio

1. Run a prompt.
2. Open **ส่งออก Studio**.
3. Download the `.rbxmx` and drag it into Roblox Studio, or paste the Command Bar script and press Enter.

## Connect and live sync

The published app is private, so Roblox Studio cannot call it directly. Use the local bridge:

1. Click **เชื่อม Roblox Studio** and download `RobloxAIStudioBridge.lua` into `%LOCALAPPDATA%\Roblox\Plugins`.
2. Download the bridge files into one folder and run `start-bridge.bat` (Windows) or `start-bridge.sh` (macOS/Linux).
3. Paste the Sync Token into the web app and the plugin, then click **ทดสอบการเชื่อมต่อ**.
4. After a workflow finishes, click **ส่งเข้า Roblox Studio ทันที**.

`.rbxmx` download and the Command Bar script remain available as fallbacks.
