"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { t } from "@/lib/catalog";
import { callModel } from "@/lib/clientAi";
import { resolveProvider } from "@/lib/pipeline";
import {
  botSystemPrompt,
  cleanBotName,
  demoBotReply,
  extractMapName,
  extractMapPrompt,
  extractSpokenMapName,
  findWakeCommand,
  isConnectCommand,
  isMapCommand,
  loadBotPrefs,
  saveBotPrefs,
  stripMapPrompt,
  stripSpokenMapName,
  type BotPrefs,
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
  prefsEpoch?: number;
  onBotName: (name: string) => void;
  onMapCommand: (prompt: string) => void;
  onMapName: (name: string) => void;
  onConnectCommand: () => Promise<string>;
};

export type BotAssistantHandle = {
  speakLine: (text: string) => Promise<void>;
  submitText: (text: string) => Promise<void>;
};

const BotAssistant = forwardRef<BotAssistantHandle, Props>(function BotAssistant(
  { lang, settings, botName, mapSummary, prefsEpoch = 0, onBotName, onMapCommand, onMapName, onConnectCommand },
  ref,
) {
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
  const prefsRef = useRef(prefs);
  const nameRef = useRef(botName);
  const wakeArmed = useRef(false);
  const recRef = useRef<SpeechRec | null>(null);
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
    if (!ready || prefsEpoch === 0) return;
    const loaded = loadBotPrefs();
    setPrefs(loaded);
  }, [prefsEpoch, ready]);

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
      setStatus(t(lang, "เลือกไมโครโฟนได้แล้ว", "Microphone is ready."));
    } catch {
      setStatus(t(lang, "ยังไม่ได้อนุญาตไมโครโฟน กรุณากดอนุญาตในเบราว์เซอร์", "Microphone permission was not granted. Allow it in the browser."));
    }
  }

  async function startMeter(deviceId: string) {
    if (!deviceId || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: { exact: deviceId } },
      });
      stream.getTracks().forEach((track) => track.stop());
    } catch {
      setStatus(t(lang, "เปิดไมโครโฟนที่เลือกไม่สำเร็จ ลองเลือกไมค์ใหม่", "Could not open the selected microphone. Choose another mic."));
    }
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
    if (isConnectCommand(transcript)) {
      await converse(transcript);
      return;
    }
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
    if (isConnectCommand(clean)) {
      const spoken = await onConnectCommand();
      await reply(spoken, true);
      return;
    }
    const spokenName = extractSpokenMapName(clean);
    if (spokenName) onMapName(spokenName);
    const remainder = spokenName ? stripSpokenMapName(clean) : clean;
    if (spokenName && !remainder) {
      await reply(
        t(lang, `ตั้งชื่อแมพเป็น ${spokenName} แล้วค่ะ`, `The map name is now ${spokenName}.`),
        true,
      );
      return;
    }
    let spoken = demoBotReply(botName, remainder || clean, lang, mapReady);
    let mapPrompt = isMapCommand(remainder || clean) ? remainder || clean : "";
    const cfg = resolveProvider(settings, "director");
    if (cfg.provider !== "demo") {
      try {
        const live = await callModel({
          config: cfg,
          system: botSystemPrompt(botName, lang, mapSummary),
          user: clean,
          maxTokens: 220,
        });
        const extractedName = extractMapName(live.text);
        const extracted = extractMapPrompt(live.text);
        spoken = stripMapPrompt(live.text) || spoken;
        if (extractedName) onMapName(extractedName);
        if (extracted) mapPrompt = extracted;
        else if (isMapCommand(remainder || clean)) mapPrompt = remainder || clean;
      } catch {
        spoken = demoBotReply(botName, remainder || clean, lang, mapReady);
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
      const type = response.headers.get("content-type") || "";
      if (!response.ok || type.includes("text/html") || type.includes("application/json")) throw new Error("tts_http");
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

  useImperativeHandle(ref, () => ({
    speakLine: async (text: string) => {
      await reply(text, true);
    },
    submitText: async (text: string) => {
      await converse(text);
    },
  }));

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

  const latestReply = [...lines].reverse().find((line) => line.role === "bot")?.text || "";

  return (
    <section className="nova-panel">
      <div className="nova-name-row">
        <input
          value={draftName}
          onChange={(e) => setDraftName(e.target.value)}
          onBlur={() => onBotName(cleanBotName(draftName))}
          maxLength={24}
          aria-label={t(lang, "ชื่อ Bot", "Bot name")}
        />
        <button
          type="button"
          className="icon-quiet"
          onClick={() => {
            if (!prefs.muted) stopPlayback();
            updatePrefs({ muted: !prefs.muted });
          }}
          aria-label={prefs.muted ? t(lang, "เปิดเสียง", "Unmute") : t(lang, "ปิดเสียง", "Mute")}
        >
          {prefs.muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </button>
      </div>

      <button
        type="button"
        className={`nova-orb ${mood}${prefs.wakeMode ? " listening" : ""}`}
        onClick={() => {
          if (prefs.wakeMode || mood === "listening") updatePrefs({ wakeMode: false });
          else {
            updatePrefs({ wakeMode: true });
            startPushToTalk();
          }
        }}
        aria-label={t(lang, "เปิดหรือปิดการฟังของ NOVA", "Toggle NOVA listening")}
      >
        <span />
      </button>

      <form
        className="nova-compose"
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
          placeholder={t(lang, "อยากสร้างอะไร?", "What do you want to build?")}
        />
        <button className="nova-send" type="submit" aria-label={t(lang, "ส่ง", "Send")}>↑</button>
      </form>

      <div className="nova-selects">
        <label>
          {t(lang, "ไมค์", "Mic")} ▾
          <select
            value={prefs.deviceId}
            onFocus={() => {
              if (!devices.length) void refreshDevices();
            }}
            onChange={(e) => {
              const deviceId = e.target.value;
              updatePrefs({ deviceId });
              void startMeter(deviceId);
            }}
          >
            <option value="">{t(lang, "เลือกไมค์", "Choose mic")}</option>
            {devices.map((device, index) => (
              <option key={device.deviceId || index} value={device.deviceId}>
                {device.label || `${t(lang, "ไมโครโฟน", "Microphone")} ${index + 1}`}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t(lang, "เสียง", "Voice")} ▾
          <select
            value={prefs.voice}
            onChange={(e) => updatePrefs({ voice: e.target.value as BotVoiceId })}
          >
            <option value="premwadee">{t(lang, "พรีมวดี", "Premwadee")}</option>
            <option value="niwat">{t(lang, "นิวัฒน์", "Niwat")}</option>
            <option value="achara">{t(lang, "อัจฉรา", "Achara")}</option>
            <option value="browser">{t(lang, "เสียงในเครื่อง", "Device voice")}</option>
          </select>
        </label>
        <button type="button" className="text-quiet" onClick={() => void testVoice()}>
          {t(lang, "ทดสอบเสียง", "Test voice")}
        </button>
      </div>

      <p className="nova-reply" aria-live="polite">{latestReply}</p>
      {status ? <p className="bot-status">{status}</p> : null}
      {ready && !canSpeak ? (
        <p className="bot-status">{t(lang, "เบราว์เซอร์นี้ยังพิมพ์คุยได้ตามปกติ", "You can still type in this browser.")}</p>
      ) : null}
    </section>
  );
});

export default BotAssistant;

function getSpeechCtor() {
  if (typeof window === "undefined") return null;
  const host = window as Window & {
    SpeechRecognition?: new () => SpeechRec;
    webkitSpeechRecognition?: new () => SpeechRec;
  };
  return host.SpeechRecognition || host.webkitSpeechRecognition || null;
}
