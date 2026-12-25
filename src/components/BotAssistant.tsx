"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, RefreshCw, Volume2, VolumeX } from "lucide-react";
import { configuredProvider, providerBadge, t } from "@/lib/catalog";
import { callModel } from "@/lib/clientAi";
import { resolveProvider } from "@/lib/pipeline";
import {
  botSystemPrompt,
  cleanBotName,
  demoBotReply,
  extractMapPrompt,
  findWakeCommand,
  isMapCommand,
  loadBotPrefs,
  saveBotPrefs,
  stripMapPrompt,
  type BotPrefs,
  type BotSpeed,
  type BotVoiceId,
} from "@/lib/botVoice";
import { cleanSpeechText } from "@/lib/ttsText";
import type { AppSettings, Lang } from "@/lib/types";

type ChatLine = { id: string; role: "user" | "bot"; text: string };
type BotMood = "idle" | "listening" | "thinking" | "speaking";

type SpeechRec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};

type Props = {
  lang: Lang;
  settings: AppSettings;
  botName: string;
  mapSummary: string;
  onBotName: (name: string) => void;
  onMapCommand: (prompt: string) => void;
};

export default function BotAssistant({ lang, settings, botName, mapSummary, onBotName, onMapCommand }: Props) {
  const [prefs, setPrefs] = useState<BotPrefs>({
    name: "NOVA",
    muted: false,
    wakeMode: false,
    speechLang: "th-TH",
    deviceId: "",
    voice: "premwadee",
    speed: 1,
  });
  const [ready, setReady] = useState(false);
  const [canSpeak, setCanSpeak] = useState(true);
  const [draftName, setDraftName] = useState(botName);
  const [input, setInput] = useState("");
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [mood, setMood] = useState<BotMood>("idle");
  const [status, setStatus] = useState("");
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [level, setLevel] = useState(0);
  const [bars, setBars] = useState<number[]>(() => Array.from({ length: 16 }, () => 8));
  const prefsRef = useRef(prefs);
  const nameRef = useRef(botName);
  const wakeArmed = useRef(false);
  const recRef = useRef<SpeechRec | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioRef = useRef<AudioContext | null>(null);
  const rafRef = useRef(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const voiceAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef("");
  const speakGen = useRef(0);

  prefsRef.current = prefs;
  nameRef.current = botName;

  useEffect(() => {
    const loaded = loadBotPrefs();
    setPrefs(loaded);
    setDraftName(loaded.name);
    setCanSpeak(Boolean(getSpeechCtor()));
    onBotName(loaded.name);
    setReady(true);
    setLines([
      {
        id: "hello",
        role: "bot",
        text: t(
          lang,
          `สวัสดี ฉันคือ ${loaded.name} เรียกชื่อฉันแล้วพูดคำสั่งได้เลย`,
          `Hello, I am ${loaded.name}. Say my name, then speak a command.`,
        ),
      },
    ]);
    // Load once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!ready) return;
    saveBotPrefs({ ...prefs, name: botName });
  }, [prefs, botName, ready]);

  useEffect(() => {
    if (!ready) return;
    setLines((prev) =>
      prev.map((line) =>
        line.id === "hello"
          ? {
              ...line,
              text: t(
                lang,
                `สวัสดี ฉันคือ ${botName} เรียกชื่อฉันแล้วพูดคำสั่งได้เลย`,
                `Hello, I am ${botName}. Say my name, then speak a command.`,
              ),
            }
          : line,
      ),
    );
  }, [botName, lang, ready]);

  useEffect(() => {
    setDraftName(botName);
  }, [botName]);

  useEffect(() => {
    return () => {
      stopMeter();
      stopPlayback();
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (prefs.wakeMode) startWake();
    else stopRecognition();
    return () => stopRecognition();
    // Restart wake listening when mode or language changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.wakeMode, prefs.speechLang, botName, ready]);

  function updatePrefs(patch: Partial<BotPrefs>) {
    setPrefs((prev) => ({ ...prev, ...patch }));
  }

  function speechSupported() {
    return Boolean(getSpeechCtor());
  }

  async function refreshDevices() {
    if (!navigator.mediaDevices?.getUserMedia || !navigator.mediaDevices.enumerateDevices) {
      setStatus(t(lang, "เบราว์เซอร์นี้ยังเลือกไมโครโฟนไม่ได้", "This browser cannot list microphones."));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      const list = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "audioinput");
      setDevices(list);
      if (!list.length) {
        setStatus(t(lang, "ไม่พบไมโครโฟนในเครื่องนี้", "No microphone was found on this device."));
        return;
      }
      const chosen = list.some((device) => device.deviceId === prefs.deviceId) ? prefs.deviceId : list[0].deviceId;
      updatePrefs({ deviceId: chosen });
      await startMeter(chosen);
      setStatus(t(lang, "เลือกไมโครโฟนได้แล้ว ลองพูดแล้วดูแถบเสียง", "Microphone list is ready. Speak and watch the level meter."));
    } catch {
      setStatus(t(lang, "ยังไม่ได้อนุญาตไมโครโฟน กรุณากดอนุญาตในเบราว์เซอร์", "Microphone permission was not granted. Allow it in the browser."));
    }
  }

  async function startMeter(deviceId: string) {
    stopMeter();
    if (!deviceId || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: { exact: deviceId } },
      });
      streamRef.current = stream;
      const context = new AudioContext();
      audioRef.current = context;
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((sum, value) => sum + value, 0) / data.length;
        setLevel(Math.min(100, Math.round((avg / 180) * 100)));
        setBars(Array.from({ length: 16 }, (_, i) => 6 + Math.round((data[i] || 0) / 8)));
        drawWave(data);
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      setStatus(t(lang, "เปิดไมโครโฟนที่เลือกไม่สำเร็จ ลองกดรีเฟรชรายชื่อไมค์", "Could not open the selected microphone. Refresh the device list."));
    }
  }

  function stopMeter() {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    void audioRef.current?.close();
    audioRef.current = null;
    setLevel(0);
  }

  function drawWave(data: Uint8Array) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = "#5ce1ff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    data.forEach((value, index) => {
      const x = (index / Math.max(data.length - 1, 1)) * canvas.width;
      const y = canvas.height - (value / 255) * canvas.height;
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  function startWake() {
    if (!speechSupported()) {
      setStatus(t(lang, "เบราว์เซอร์นี้ยังไม่รองรับการพูด ให้พิมพ์คุยกับ Bot ได้", "This browser cannot listen. You can still type to the Bot."));
      updatePrefs({ wakeMode: false });
      return;
    }
    wakeArmed.current = false;
    startRecognition(true);
    setStatus(t(lang, `โหมดเรียกชื่อเปิดอยู่ เรียก “${botName}” ได้เลย`, `Wake mode is on. Say “${botName}”.`));
  }

  function startPushToTalk() {
    if (!speechSupported()) {
      setStatus(t(lang, "เบราว์เซอร์นี้ยังไม่รองรับการพูด ให้พิมพ์คุยกับ Bot ได้", "This browser cannot listen. You can still type to the Bot."));
      return;
    }
    wakeArmed.current = true;
    startRecognition(false);
    setMood("listening");
    setStatus(t(lang, "กำลังฟัง กดค้างหรือพูดได้เลย", "Listening. Speak your command."));
  }

  function startRecognition(continuous: boolean) {
    stopRecognition();
    const Ctor = getSpeechCtor();
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = prefsRef.current.speechLang;
    rec.continuous = continuous;
    rec.interimResults = true;
    rec.onresult = (event) => {
      const last = event.results[event.results.length - 1];
      const transcript = last?.[0]?.transcript?.trim() || "";
      if (!transcript) return;
      if (!last.isFinal) {
        setStatus(transcript);
        return;
      }
      void handleHeard(transcript, continuous);
    };
    rec.onerror = (event) => {
      if (event.error === "not-allowed") {
        setStatus(t(lang, "ยังไม่ได้อนุญาตไมโครโฟน กรุณากดอนุญาตในเบราว์เซอร์", "Microphone permission was not granted. Allow it in the browser."));
      } else if (event.error === "audio-capture") {
        setStatus(t(lang, "เปิดไมโครโฟนไม่สำเร็จ ลองเลือกไมค์ใหม่หรือกดรีเฟรชรายชื่อไมค์", "Could not open the microphone. Choose another mic or refresh the device list."));
      } else if (event.error !== "aborted" && event.error !== "no-speech") {
        setStatus(t(lang, "ฟังเสียงไม่สำเร็จ ลองกดเพื่อพูดอีกครั้ง หรือพิมพ์คุยแทน", "Could not listen. Try push-to-talk again, or type instead."));
      }
    };
    rec.onend = () => {
      if (prefsRef.current.wakeMode && recRef.current === rec) {
        try {
          rec.start();
        } catch {
          /* already started */
        }
      } else if (mood !== "thinking" && mood !== "speaking") {
        setMood("idle");
      }
    };
    recRef.current = rec;
    try {
      rec.start();
      setMood("listening");
    } catch {
      setStatus(t(lang, "เริ่มฟังเสียงไม่สำเร็จ", "Could not start listening."));
    }
  }

  function stopRecognition() {
    const rec = recRef.current;
    recRef.current = null;
    try {
      rec?.stop();
    } catch {
      /* already stopped */
    }
  }

  async function handleHeard(transcript: string, fromWake: boolean) {
    if (fromWake && prefsRef.current.wakeMode) {
      const command = findWakeCommand(transcript, nameRef.current);
      if (command === null && !wakeArmed.current) return;
      chime();
      setMood("listening");
      if (command === null || command === "") {
        wakeArmed.current = true;
        const greet = t(lang, `ค่ะ ${nameRef.current} พร้อมแล้ว พูดคำสั่งได้เลย`, `${nameRef.current} is ready. Speak your command.`);
        await reply(greet, false);
        return;
      }
      wakeArmed.current = false;
      await converse(command);
      return;
    }
    await converse(transcript);
  }

  async function converse(text: string) {
    const clean = text.trim();
    if (!clean) return;
    setLines((prev) => [...prev, { id: `${Date.now()}-u`, role: "user", text: clean }]);
    setMood("thinking");
    setStatus(t(lang, `${botName} กำลังคิด...`, `${botName} is thinking...`));
    const mapReady = Boolean(mapSummary);
    let spoken = demoBotReply(botName, clean, lang, mapReady);
    let mapPrompt = isMapCommand(clean) ? clean : "";
    const cfg = resolveProvider(settings, "director");
    if (cfg.provider !== "demo") {
      try {
        const live = await callModel({
          config: cfg,
          system: botSystemPrompt(botName, lang, mapSummary),
          user: clean,
          maxTokens: 220,
        });
        const extracted = extractMapPrompt(live.text);
        spoken = stripMapPrompt(live.text) || spoken;
        if (extracted) mapPrompt = extracted;
        else if (isMapCommand(clean)) mapPrompt = clean;
      } catch {
        spoken = demoBotReply(botName, clean, lang, mapReady);
      }
    }
    await reply(spoken, true);
    if (mapPrompt) onMapCommand(mapPrompt);
  }

  async function reply(text: string, speakOut: boolean) {
    setLines((prev) => [...prev, { id: `${Date.now()}-b`, role: "bot", text }]);
    if (speakOut && !prefsRef.current.muted) {
      setMood("speaking");
      await speak(text, prefsRef.current.speechLang);
    }
    setMood(prefsRef.current.wakeMode ? "listening" : "idle");
    setStatus(
      prefsRef.current.wakeMode
        ? t(lang, `เรียกชื่อ “${botName}” แล้วพูดคำสั่งได้เลย`, `Say “${botName}”, then speak a command.`)
        : t(lang, "พร้อมคุย", "Ready to chat"),
    );
  }

  function stopPlayback() {
    speakGen.current += 1;
    window.speechSynthesis?.cancel();
    const audio = voiceAudioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = "";
    }
  }

  function speakBrowser(text: string, speechLang: string) {
    return new Promise<void>((resolve) => {
      if (!window.speechSynthesis) {
        resolve();
        return;
      }
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = speechLang;
      utter.rate = prefsRef.current.speed;
      const voices = window.speechSynthesis.getVoices();
      const preferred = voices.find((item) => item.lang.toLowerCase() === speechLang.toLowerCase())
        || voices.find((item) => item.lang.toLowerCase().startsWith(speechLang.slice(0, 2).toLowerCase()));
      if (preferred) utter.voice = preferred;
      utter.onend = () => resolve();
      utter.onerror = () => resolve();
      window.speechSynthesis.speak(utter);
    });
  }

  function playBlob(blob: Blob, gen: number) {
    return new Promise<void>((resolve, reject) => {
      if (gen !== speakGen.current) {
        resolve();
        return;
      }
      const audio = voiceAudioRef.current ?? new Audio();
      voiceAudioRef.current = audio;
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
      const url = URL.createObjectURL(blob);
      audioUrlRef.current = url;
      audio.src = url;
      const timer = window.setTimeout(() => {
        audio.pause();
        resolve();
      }, 20000);
      audio.onended = () => {
        window.clearTimeout(timer);
        resolve();
      };
      audio.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error("audio_play_failed"));
      };
      void audio.play().catch((err) => {
        window.clearTimeout(timer);
        reject(err);
      });
    });
  }

  async function speak(text: string, speechLang: string) {
    const spoken = cleanSpeechText(text);
    if (!spoken) return;
    stopPlayback();
    const gen = speakGen.current;
    if (prefsRef.current.voice === "browser") {
      await speakBrowser(spoken, speechLang);
      return;
    }
    try {
      const response = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: spoken,
          voice: prefsRef.current.voice,
          speed: prefsRef.current.speed,
          lang: speechLang,
        }),
      });
      if (!response.ok) throw new Error("tts_http");
      const blob = await response.blob();
      if (gen !== speakGen.current) return;
      await playBlob(blob, gen);
    } catch {
      if (gen !== speakGen.current) return;
      await speakBrowser(spoken, speechLang);
    }
  }

  async function testVoice() {
    if (prefsRef.current.muted) {
      setStatus(t(lang, "เปิดเสียงก่อน แล้วค่อยกดทดสอบเสียง", "Turn voice on before testing."));
      return;
    }
    const phrase =
      prefsRef.current.speechLang === "en-US"
        ? `Hello, I am ${botName}, your Roblox Studio map assistant. I am ready to help.`
        : `สวัสดีครับ ผมคือ ${botName} ผู้ช่วยสร้างแมพ Roblox Studio ของคุณ พร้อมช่วยงานแล้วครับ`;
    setMood("speaking");
    setStatus(t(lang, "กำลังเล่นเสียงทดสอบ", "Playing the test voice"));
    await speak(phrase, prefsRef.current.speechLang);
    setMood(prefsRef.current.wakeMode ? "listening" : "idle");
    setStatus(t(lang, "ทดสอบเสียงเสร็จแล้ว", "Voice test finished"));
  }

  function chime() {
    try {
      const context = new AudioContext();
      const osc = context.createOscillator();
      const gain = context.createGain();
      osc.frequency.value = 880;
      gain.gain.value = 0.04;
      osc.connect(gain);
      gain.connect(context.destination);
      osc.start();
      osc.stop(context.currentTime + 0.16);
      osc.onended = () => void context.close();
    } catch {
      /* visual pulse still runs */
    }
  }

  return (
    <section className="bot-panel">
      <div className="bot-head">
        <div className={`bot-orb ${mood}`} aria-hidden>
          <i />
        </div>
        <div>
          <strong>{t(lang, "คุยกับ Bot", "Talk with the Bot")}</strong>
          <p className="muted">{t(lang, `เรียกชื่อ “${botName}” แล้วพูดคำสั่งได้เลย`, `Say “${botName}”, then speak a command.`)}</p>
          <span className={`node-badge badge-${configuredProvider(settings, "director")}`}>
            {providerBadge(configuredProvider(settings, "director"))}
          </span>
        </div>
      </div>

      <label className="bot-name-edit">
        {t(lang, "ตั้งชื่อ Bot", "Bot name")}
        <span>
          <input
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onBlur={() => onBotName(cleanBotName(draftName))}
            maxLength={24}
          />
          <button type="button" onClick={() => onBotName(cleanBotName(draftName))}>
            {t(lang, "บันทึกชื่อ", "Save name")}
          </button>
        </span>
      </label>

      <div className="bot-chat" aria-live="polite">
        {lines.map((line) => (
          <p key={line.id} className={line.role}>
            <b>{line.role === "bot" ? botName : t(lang, "คุณ", "You")}</b>
            {line.text}
          </p>
        ))}
      </div>

      <form
        className="bot-compose"
        onSubmit={(e) => {
          e.preventDefault();
          const text = input;
          setInput("");
          void converse(text);
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t(lang, `พิมพ์คุยกับ ${botName}`, `Type to ${botName}`)}
        />
        <button type="submit">{t(lang, "ส่ง", "Send")}</button>
      </form>

      <div className="bot-controls">
        <button type="button" className={prefs.wakeMode ? "active" : ""} onClick={() => updatePrefs({ wakeMode: !prefs.wakeMode })}>
          {prefs.wakeMode ? t(lang, "ปิดโหมดเรียกชื่อ", "Turn wake mode off") : t(lang, "โหมดเรียกชื่อ Bot", "Wake-word mode")}
        </button>
        <button type="button" onClick={startPushToTalk}>
          <Mic size={14} />
          {t(lang, "กดเพื่อพูด", "Push to talk")}
        </button>
        <button type="button" onClick={() => updatePrefs({ speechLang: prefs.speechLang === "th-TH" ? "en-US" : "th-TH" })}>
          {prefs.speechLang === "th-TH" ? "TH" : "EN"}
        </button>
        <button
          type="button"
          onClick={() => {
            if (!prefs.muted) stopPlayback();
            updatePrefs({ muted: !prefs.muted });
          }}
          title={t(lang, "ปิดหรือเปิดเสียงพูดของ Bot", "Mute or unmute the Bot voice")}
        >
          {prefs.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          {prefs.muted ? t(lang, "ปิดเสียง", "Muted") : t(lang, "เปิดเสียง", "Voice on")}
        </button>
      </div>

      <div className="voice-box">
        <label>
          {t(lang, "เลือกเสียง Bot", "Bot voice")}
          <select
            value={prefs.voice}
            onChange={(e) => updatePrefs({ voice: e.target.value as BotVoiceId })}
          >
            <option value="premwadee">{t(lang, "พรีมวดี (หญิง ไทยชัด)", "Premwadee (female, clear Thai)")}</option>
            <option value="niwat">{t(lang, "นิวัฒน์ (ชาย ไทยชัด)", "Niwat (male, clear Thai)")}</option>
            <option value="achara">{t(lang, "อัจฉรา (หญิง ฟังง่าย)", "Achara (female, easy to hear)")}</option>
            <option value="browser">{t(lang, "เสียงในเครื่อง (Browser)", "Device voice (Browser)")}</option>
          </select>
        </label>
        <label>
          {t(lang, "ความเร็วการพูด", "Speaking speed")}
          <select
            value={String(prefs.speed)}
            onChange={(e) => updatePrefs({ speed: Number(e.target.value) as BotSpeed })}
          >
            <option value="0.9">{t(lang, "ช้าลง (0.9x)", "Slower (0.9x)")}</option>
            <option value="1">{t(lang, "ปกติ (1.0x)", "Normal (1.0x)")}</option>
            <option value="1.1">{t(lang, "เร็วขึ้น (1.1x)", "Faster (1.1x)")}</option>
          </select>
        </label>
        <button type="button" onClick={() => void testVoice()}>
          {t(lang, "ทดสอบเสียง", "Test voice")}
        </button>
        {status ? <p className="bot-status">{status}</p> : null}
      </div>

      <div className="mic-box">
        <label>
          {t(lang, "เลือกไมโครโฟน", "Microphone")}
          <select
            value={prefs.deviceId}
            onChange={(e) => {
              const deviceId = e.target.value;
              updatePrefs({ deviceId });
              void startMeter(deviceId);
            }}
          >
            <option value="">{t(lang, "ยังไม่ได้เลือกไมค์", "No microphone selected")}</option>
            {devices.map((device, index) => (
              <option key={device.deviceId || index} value={device.deviceId}>
                {device.label || `${t(lang, "ไมโครโฟน", "Microphone")} ${index + 1}`}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => void refreshDevices()}>
          <RefreshCw size={14} />
          {t(lang, "รีเฟรชรายชื่อไมค์", "Refresh devices")}
        </button>
        <div className="mic-meter" aria-label={t(lang, "ระดับเสียงไมโครโฟน", "Microphone level")}>
          <i style={{ width: `${level}%` }} />
          <span>{level}%</span>
        </div>
        <div className="mic-bars" aria-hidden>
          {bars.map((height, index) => (
            <b key={index} style={{ height }} />
          ))}
        </div>
        <canvas ref={canvasRef} className="mic-wave" width={280} height={42} />
        {ready && !canSpeak ? (
          <p className="bot-status">{t(lang, "เบราว์เซอร์นี้ยังไม่รองรับการรู้จำเสียง พิมพ์คุยได้ตามปกติ", "Speech recognition is unavailable. Typing still works.")}</p>
        ) : null}
        {status ? <p className="bot-status">{status}</p> : <p className="bot-status">{t(lang, "กดรีเฟรชรายชื่อไมค์เพื่อขอสิทธิ์และทดสอบเสียง", "Refresh devices to grant mic access and test the meter.")}</p>}
        {prefs.deviceId ? null : (
          <p className="muted">
            <MicOff size={12} /> {t(lang, "ยังไม่ได้เปิดไมค์", "Microphone is off")}
          </p>
        )}
      </div>
    </section>
  );
}

function getSpeechCtor() {
  if (typeof window === "undefined") return null;
  const host = window as Window & {
    SpeechRecognition?: new () => SpeechRec;
    webkitSpeechRecognition?: new () => SpeechRec;
  };
  return host.SpeechRecognition || host.webkitSpeechRecognition || null;
}
