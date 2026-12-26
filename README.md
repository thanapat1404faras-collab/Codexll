# AETHERFORGE

หน้าหลัก `/` คือเว็บ 5 แผนกของ AETHERFORGE ส่วน World Studio แบบพกพาอยู่ที่ `/Aetherforge.html` และ `/world-studio`

## World Studio บน Windows

ดับเบิลคลิก Start-Aetherforge.cmd เพื่อเปิดเว็บในเครื่องด้วย Node 22 ขึ้นไป ปิดหน้าต่างเซิร์ฟเวอร์เมื่อใช้เสร็จ หากหา Node ไม่พบจะเปิดไฟล์ HTML โดยตรง โหมดเซิร์ฟเวอร์มีปุ่มตรวจโมเดล Ollama ในหน้าตั้งค่าและใช้ตัวกลางส่งคำขอ AI ไปยังผู้ให้บริการที่เลือกเท่านั้น

เลือก ดาวน์โหลด → เปิดเป็นแมพใหม่ .rbxlx เพื่อเปิดใน Roblox Studio โดยไม่ต้องใช้ปลั๊กอิน ตัวอย่างอยู่ใน examples/ ทุกฉากมีจุดเกิดและแสงสำหรับทดสอบ ไม่มีระบบภารกิจหรือสคริปต์เกม

เปิด **public/Aetherforge.html** ใน Chrome หรือ Edge ได้ทันที หน้าเว็บฝังแบบอักษร เครื่องมือสร้างแมพ และตัวอ่านไฟล์ไว้แล้ว โหมดในเครื่องทำงานจากแม่แบบ เลือกธีมแล้วลองพิมพ์ “สีม่วง 8 ชั้น” หรือ “สีทอง 5 ต้น” จากนั้นกดสร้างแมพ ลากเพื่อหมุนและเลื่อนล้อเพื่อซูม ภาพพรีวิวแสดงรูปทรงโดยประมาณ ไม่แสดงแสงจริงในเกม

- **เปิดไฟล์** รับ .rbxl, .rbxlx, .rbxm และ .rbxmx ขนาดไม่เกิน 12 MB แล้วเลือกดาวน์โหลดสำเนารวม พรีวิวแสดงเฉพาะส่วนที่เพิ่ม สำเนารวมอาจเพิ่ม Atmosphere และ Bloom ใน Lighting
- **ดาวน์โหลด** ส่งออก .rbxmx หรือสคริปต์ Python สำหรับโมเดลประกอบฉากใน Blender 5.3
- **ส่งไป Studio** คัดลอกคำสั่งไปวางใน Command Bar โหมด Edit และกด Enter หนึ่งครั้งเพื่อเพิ่มโมเดลใหม่ที่พิกัดตามแบบ ทุกครั้งที่รันจะเพิ่มอีกชุด ตรวจตำแหน่งก่อนบันทึก
- **ตั้งค่า AI** เลือก Ollama และกรอกชื่อโมเดลที่ติดตั้ง หรือเลือก OpenAI / Grok พร้อมโมเดลและคีย์ การเชื่อมต่อจากไฟล์อาจถูกจำกัดด้วย CORS ระบบเก็บคีย์ในหน่วยความจำของแท็บเท่านั้น ประวัติ 10 ครั้งล่าสุดเก็บคำอธิบายและแผนใน localStorage การเรียกผู้ให้บริการภายนอกอาจมีค่าใช้จ่าย

## การพัฒนา

ใช้ Node 22 และ `npm ci` แล้ว `npm run dev` เพื่อเปิดเว็บ 5 แผนกที่ `/` และ World Studio ที่ `/Aetherforge.html` ใช้ `npm run studio` เพื่อสร้างไฟล์ HTML และซอร์สปลั๊กอินใหม่หลังแก้ไข `studio/` รัน `npm test` เพื่อตรวจระบบ การทดสอบค้นเว็บสดต้องต่ออินเทอร์เน็ต ส่วนทดสอบ Blender ต้องมี Python หรือระบุ `PYTHON`

## Aetherforge Link (ตัวเลือก, ใช้ในเครื่องเท่านั้น)

`studio/bridge.mjs` เป็นเซิร์ฟเวอร์ท้องถิ่นที่ `127.0.0.1:4320` สำหรับ `npm run link` และการทดสอบพกพา ห้ามต่อสะพานนี้เข้ากับเส้นทาง API ของเว็บสาธารณะ ใช้ `node studio/bridge.mjs` แล้วเปิด http://127.0.0.1:4320 บนเครื่องเดียวกัน ต้องมีปลั๊กอิน Aetherforge Link ใน Studio จึงจะใช้ปุ่มคิวได้ ซอร์สที่สร้างไว้คือ studio/AetherforgeLink.lua การสร้างซอร์สไม่ได้ติดตั้งปลั๊กอิน กดส่งเข้าคิว แล้วกด Import scene ใน Studio ภายใน 2 นาที คิวเก็บเฉพาะแมพล่าสุดและรับได้ครั้งเดียว หาก Studio ไม่อนุญาตการเชื่อมต่อ ใช้ Command Bar หรือไฟล์โมเดลได้โดยไม่ต้องเผยแพร่เกม

เว็บไซต์แนวอนาคตสำหรับออกแบบและสร้างแมพ Roblox Studio ด้วยทีมเอเจนต์ AI แบบสตูดิโอเกม ใช้งานได้ทั้งบนคอมพิวเตอร์และโทรศัพท์

A dark, Thai-first multi-agent dashboard that reads a Roblox Studio map file, extends it with procedural 3D assets, VFX/lighting, and Luau scripts, then saves the update back to the same file or downloads a new copy.

## Features

- Default **Grok + Codex Co-op** pipeline: Grok directs, plans, designs 3D/VFX, and playtests; Codex builds, sculpts Blender 5.3 models, animates, scripts, hunts bugs, fixes, and packs `.rbxl` / `.rbxlx`
- After a build, the export menu can download `blender53_<map>.py` and a Windows `.bat` that runs Blender 5.3 in the background and exports `.fbx` and `.glb` models. The map file also gets anchored markers in `AI_Blender_Models` with the same size and CFrame
- If Grok or GPT 6.3 Astra hits a quota or 429 error, critical steps pause until the quota resets. Only clearly tagged supporting tasks use `ไม่ใช้โควต้า · งานเสริม`
- Quality gates G0 / G1 / G2 and live node states
- Prompt console with Thai quick-start templates
- Named Bot assistant with text chat, wake-word, push-to-talk, microphone selector, and a live mic meter
- Clear Thai neural Bot voices (Premwadee, Niwat, Achara) with speed control and a test-voice button
- Token-saving modes: Eco / Balanced / Quality, compact JSON handoffs, cache, budget cap, per-agent toggles
- Providers: Grok (xAI), OpenAI/Codex, Gemini, Groq, OpenRouter, Hugging Face, Ollama/custom, plus optional Meshy/Tripo
- A short map name or brief topic is expanded automatically into a full plan, then every role runs to completion without follow-up questions
- Each role output is validated. If a role is uncertain, vague, or misses the reference, the watchdog first consults peer notes and re-briefs the step. If it still fails, the agent exits and a fresh replacement runs, except quota or 429 errors which pause the run
- After each finished map, every Grok and Codex role stores a learned rule, bumps its version, and reuses those rules on the next build. A role that drops in quality or stagnates is removed and replaced with `ลบตัวที่ไม่พัฒนาออก · สร้างตัวใหม่แทน`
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
3. Type a short **ชื่อแมพ** and a brief **Prompt สร้างแมพ / แนวทางของแมพ**, such as `เมืองอนาคต` or `Obby หนีลาวา`, or attach a reference image or video link. A map name, prompt, image, or link is enough to start. If a reference is attached, an optional focus can ask for the full scene, structures, colors and lighting, effects, or animation. If the map name is blank, it is taken from the reference title.
4. Click **สร้างแมพ**. Grok and Codex expand the brief and finish every role. After the team finishes, click **บันทึกทับไฟล์เดิม** or **ดาวน์โหลดไฟล์ใหม่**, then open or reload the file in Roblox Studio.

Existing map contents stay in the file. New work is added in `AI_Generated_Map`, `AI_VFX`, and `AI_Scripts`. The map name is stored in the generated folder metadata and used as the default download filename.

If a binary `.rbxl` / `.rbxm` file cannot be written back safely, the app saves a `.rbxlx` copy and shows a one-line note. It never writes a corrupted file.
