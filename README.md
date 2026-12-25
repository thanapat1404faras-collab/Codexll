# Roblox AI Studio Flow

เว็บไซต์แนวอนาคตสำหรับออกแบบและสร้างแมพ Roblox Studio ด้วยทีมเอเจนต์ AI แบบสตูดิโอเกม ใช้งานได้ทั้งบนคอมพิวเตอร์และโทรศัพท์

A dark, Thai-first multi-agent dashboard that reads an uploaded Roblox map, extends it with procedural 3D assets, VFX/lighting, and Luau scripts, then downloads the updated `.rbxlx` / `.rbxmx` file for Roblox Studio.

## Features

- Enterprise-style agent org chart: Studio Director, Game Designer, Map Architect, 3D Model Artist, VFX & Lighting, Luau Scripter, QA, Studio Packager
- Quality gates G0 / G1 / G2 and live node states
- Prompt console with Thai quick-start templates
- Named Bot assistant with text chat, wake-word, push-to-talk, microphone selector, and a live mic meter
- Clear Thai neural Bot voices (Premwadee, Niwat, Achara) with speed control and a test-voice button
- Token-saving modes: Eco / Balanced / Quality, compact JSON handoffs, cache, budget cap, per-agent toggles
- Providers: Grok (xAI), OpenAI/Codex, Gemini, Groq, OpenRouter, Hugging Face, Ollama/custom, plus optional Meshy/Tripo
- One-click **Grok + Codex Co-op**: Grok plans, designs, and talks as NOVA; Codex writes and audits Luau
- Demo mode runs the full pipeline with real Luau, a 3D preview, and a real `.rbxmx` file when no API key is set
- API keys stay in browser `localStorage` and are proxied by `/api/ai` (never stored on the server)

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Demo mode is on until you add a provider key in **ตั้งค่า AI**.

## Upload a map and download the update

1. In Roblox Studio, use **File → Save to File As...** and save as `.rbxlx` or `.rbxmx` (XML).
2. Drop that file on **ใส่ไฟล์แมพ (.rbxlx / .rbxmx)**. The browser parses the XML locally.
3. Run a prompt. The AI team receives a compact summary of the existing map.
4. Click **ดาวน์โหลดไฟล์แมพที่อัปเดตแล้ว (.rbxlx / .rbxmx)** and open the file in Roblox Studio.

Existing map contents stay in the file. New work is added in `AI_Generated_Map`, `AI_VFX`, and `AI_Scripts`.

If the file is binary `.rbxl` / `.rbxm`, save it again as XML first.

## Optional Live Bridge

Live Bridge remains available under **เชื่อมแบบ Live Bridge (ขั้นสูง)** for people who want plugin sync:

1. Download `RobloxAIStudioBridge.lua` into `%LOCALAPPDATA%\Roblox\Plugins`.
2. Run `start-bridge.bat` (Windows) or `start-bridge.sh` (macOS/Linux).
3. Paste the Sync Token into the web app and the plugin, then test the connection.
4. After a workflow finishes, send the result through the advanced Live Bridge button.
