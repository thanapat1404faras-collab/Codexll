# Roblox AI Studio Flow

เว็บไซต์แนวอนาคตสำหรับออกแบบและสร้างแมพ Roblox Studio ด้วยทีมเอเจนต์ AI แบบสตูดิโอเกม ใช้งานได้ทั้งบนคอมพิวเตอร์และโทรศัพท์

A dark, Thai-first multi-agent dashboard that reads a Roblox Studio map file, extends it with procedural 3D assets, VFX/lighting, and Luau scripts, then saves the update back to the same file or downloads a new copy.

## Features

- Default **Grok + Codex Co-op** pipeline: Grok directs, plans, designs 3D/VFX, and playtests; Codex builds, animates, scripts, hunts bugs, fixes, and packs `.rbxl` / `.rbxlx`
- Quality gates G0 / G1 / G2 and live node states
- Prompt console with Thai quick-start templates
- Named Bot assistant with text chat, wake-word, push-to-talk, microphone selector, and a live mic meter
- Clear Thai neural Bot voices (Premwadee, Niwat, Achara) with speed control and a test-voice button
- Token-saving modes: Eco / Balanced / Quality, compact JSON handoffs, cache, budget cap, per-agent toggles
- Providers: Grok (xAI), OpenAI/Codex, Gemini, Groq, OpenRouter, Hugging Face, Ollama/custom, plus optional Meshy/Tripo
- A short map name or brief topic is expanded automatically into a full plan, then every role runs to completion without follow-up questions
- Each role output is validated. A refused, empty, timed-out, or incomplete role is replaced up to 2 times, except quota or 429 errors which pause the run
- Click any pipeline role to read its Thai summary, what it built, and whether validation passed
- Demo mode runs the full pipeline with real Luau, a 3D preview, and a real `.rbxmx` file when no API key is set
- API keys stay in browser `localStorage` and are proxied by `/api/ai` (never stored on the server)

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Demo mode is on until you add a provider key in **ตั้งค่า AI**.

## Connect a map file and save the update

1. In Roblox Studio, use **File → Save to File As...** and save as `.rbxl`, `.rbxlx`, `.rbxm`, or `.rbxmx`.
2. Click **เชื่อมต่อ Roblox Studio**, or drop the file on the left. The app links that file immediately.
3. Type a short **ชื่อแมพ** and a brief **Prompt สร้างแมพ / แนวทางของแมพ**, such as `เมืองอนาคต` or `Obby หนีลาวา`, or tell NOVA by voice.
4. Click **สร้างแมพ**. Grok and Codex expand the brief and finish every role. After the team finishes, click **บันทึกทับไฟล์เดิม** or **ดาวน์โหลดไฟล์ใหม่**, then open or reload the file in Roblox Studio.

Existing map contents stay in the file. New work is added in `AI_Generated_Map`, `AI_VFX`, and `AI_Scripts`. The map name is stored in the generated folder metadata and used as the default download filename.

If a binary `.rbxl` / `.rbxm` file cannot be written back safely, the app saves a `.rbxlx` copy and shows a one-line note. It never writes a corrupted file.
