"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import NovaMarkdown from "./NovaMarkdown";
import { keyForProvider, t } from "@/lib/catalog";
import { resolveProvider } from "@/lib/pipeline";
import { callNovaChat } from "@/lib/novaChatClient";
import { detectNovaLang, stripMapIdea, type NovaMapIdea, type NovaTurn } from "@/lib/novaPersona";
import type { NovaSource } from "@/lib/novaSearchShared";
import {
  cleanBotName,
  defaultBotPrefs,
  extractSpokenMapName,
  findWakeCommand,
  isConnectCommand,
  loadBotPrefs,
  saveBotPrefs,
  stripSpokenMapName,
  type BotPrefs,
  type BotVoiceId,
  type NovaBrainMode as PrefBrainMode,
} from "@/lib/botVoice";
import { splitSpeechChunks } from "@/lib/ttsText";
import { launchLocalApp } from "@/lib/localApps";
import {
  appOpenedReply,
  bangkokDateReply,
  bangkokTimeReply,
  parseNovaCommand,
  pcClosedReply,
  pcOfflineReply,
  pcOpenedReply,
  zoneSwitchedReply,
  type NovaZone,
} from "@/lib/novaCommands";
import { fetchPcLinkStatus, runPcLinkCommand } from "@/lib/pcLinkClient";
import type { AppSettings, Lang } from "@/lib/types";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  mapIdea?: NovaMapIdea | null;
  sources?: NovaSource[];
  brainsUsed?: string[];
  googleSearchUrl?: string;
};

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
  mapFileName?: string;
  mapName?: string;
  prefsEpoch?: number;
  onBotName: (name: string) => void;
  onMapName: (name: string) => void;
  onConnectCommand: () => Promise<string>;
  onSendMapIdea: (idea: NovaMapIdea) => void;
  onSwitchZone?: (zone: NovaZone) => void;
};

export type BotAssistantHandle = {
  speakLine: (text: string) => Promise<void>;
  submitText: (text: string) => Promise<void>;
};

const CHAT_KEY = "roblox-ai-studio-flow:nova-chat";

const BotAssistant = forwardRef<BotAssistantHandle, Props>(function BotAssistant(
  {
    lang,
    settings,
    botName,
    mapSummary,
    mapFileName = "",
    mapName = "",
    prefsEpoch = 0,
    onBotName,
    onMapName,
    onConnectCommand,
    onSendMapIdea,
    onSwitchZone,
  },
  ref,
) {
  const [prefs, setPrefs] = useState<BotPrefs>(defaultBotPrefs);
  const [ready, setReady] = useState(false);
  const [canSpeak, setCanSpeak] = useState(true);
  const [draftName, setDraftName] = useState(botName);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [mood, setMood] = useState<BotMood>("idle");
  const [status, setStatus] = useState("");
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [copiedId, setCopiedId] = useState("");
  const [sentIdeas, setSentIdeas] = useState<string[]>([]);
  const prefsRef = useRef(prefs);
  const nameRef = useRef(botName);
  const langRef = useRef(lang);
  const messagesRef = useRef(messages);
  const mapRef = useRef({ mapSummary, mapFileName, mapName });
  const settingsRef = useRef(settings);
  const wakeArmed = useRef(false);
  const recRef = useRef<SpeechRec | null>(null);
  const voiceAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef("");
  const speakGen = useRef(0);
  const ttsAbort = useRef<AbortController | null>(null);
  const silenceTimer = useRef<number>(0);
  const pendingHeard = useRef("");
  const lastHeard = useRef("");
  const threadRef = useRef<HTMLDivElement | null>(null);
  const busyRef = useRef(false);
  const speakingRef = useRef(false);
  const converseGen = useRef(0);

  prefsRef.current = prefs;
  nameRef.current = botName;
  langRef.current = lang;
  messagesRef.current = messages;
  mapRef.current = { mapSummary, mapFileName, mapName };
  settingsRef.current = settings;

  useEffect(() => {
    const loaded = loadBotPrefs();
    setPrefs(loaded);
    setDraftName(loaded.name);
    setCanSpeak(Boolean(getSpeechCtor()));
    onBotName(loaded.name);
    const stored = loadChat();
    setMessages(stored.length ? stored : [greetingMessage(loaded.name, lang)]);
    setReady(true);
    // Load once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!ready) return;
    saveBotPrefs({ ...prefs, name: botName });
  }, [prefs, botName, ready]);

  useEffect(() => {
    if (!ready || prefsEpoch === 0) return;
    setPrefs(loadBotPrefs());
  }, [prefsEpoch, ready]);

  useEffect(() => {
    if (!ready) return;
    saveChat(messages);
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, ready]);

  useEffect(() => {
    setDraftName(botName);
  }, [botName]);

  useEffect(() => {
    return () => {
      stopPlayback();
      stopRecognition();
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (prefs.liveVoice || prefs.wakeMode) startListeningLoop();
    else stopRecognition();
    return () => stopRecognition();
    // Restart listening when voice mode or language changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.liveVoice, prefs.wakeMode, prefs.speechLang, prefs.deviceId, botName, ready]);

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

  function startListeningLoop() {
    if (!speechSupported()) {
      setStatus(t(lang, "เบราว์เซอร์นี้ยังไม่รองรับการพูด ให้พิมพ์คุยกับ NOVA ได้", "This browser cannot listen. You can still type to NOVA."));
      updatePrefs({ liveVoice: false, wakeMode: false });
      return;
    }
    wakeArmed.current = Boolean(prefsRef.current.liveVoice);
    startRecognition(true);
    setStatus(
      prefsRef.current.liveVoice
        ? t(lang, "โหมดคุยด้วยเสียงเปิดอยู่ พูดได้เลย", "Live voice is on. Speak whenever you are ready.")
        : t(lang, `โหมดเรียกชื่อเปิดอยู่ เรียก “${botName}” ได้เลย`, `Wake mode is on. Say “${botName}”.`),
    );
  }

  function startPushToTalk() {
    if (!speechSupported()) {
      setStatus(t(lang, "เบราว์เซอร์นี้ยังไม่รองรับการพูด ให้พิมพ์คุยกับ NOVA ได้", "This browser cannot listen. You can still type to NOVA."));
      return;
    }
    wakeArmed.current = true;
    startRecognition(false);
    setMood("listening");
    setStatus(t(lang, "กำลังฟัง พูดได้เลย", "Listening. Speak now."));
  }

  function startRecognition(continuous: boolean) {
    stopRecognition();
    const Ctor = getSpeechCtor();
    if (!Ctor) return;
    if (prefsRef.current.deviceId) void startMeter(prefsRef.current.deviceId);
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
        armSentenceEnd(transcript, continuous);
        return;
      }
      window.clearTimeout(silenceTimer.current);
      pendingHeard.current = "";
      void handleHeard(transcript, continuous);
    };
    rec.onerror = (event) => {
      if (event.error === "not-allowed") {
        setStatus(t(lang, "ยังไม่ได้อนุญาตไมโครโฟน กรุณากดอนุญาตในเบราว์เซอร์", "Microphone permission was not granted. Allow it in the browser."));
      } else if (event.error === "audio-capture") {
        setStatus(t(lang, "เปิดไมโครโฟนไม่สำเร็จ ลองเลือกไมค์ใหม่หรือกดรีเฟรชรายชื่อไมค์", "Could not open the microphone. Choose another mic or refresh the device list."));
      } else if (event.error !== "aborted" && event.error !== "no-speech") {
        setStatus(t(lang, "ฟังเสียงไม่สำเร็จ ลองพูดอีกครั้ง หรือพิมพ์คุยแทน", "Could not listen. Try again, or type instead."));
      }
    };
    rec.onend = () => {
      const keepAlive = (prefsRef.current.liveVoice || prefsRef.current.wakeMode) && recRef.current === rec && !busyRef.current;
      if (keepAlive) {
        try {
          rec.start();
        } catch {
          /* already started */
        }
      } else if (!busyRef.current) {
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

  function armSentenceEnd(transcript: string, continuous: boolean) {
    pendingHeard.current = transcript;
    window.clearTimeout(silenceTimer.current);
    silenceTimer.current = window.setTimeout(() => {
      const heard = pendingHeard.current.trim();
      pendingHeard.current = "";
      if (heard.length >= 4) void handleHeard(heard, continuous);
    }, 1400);
  }

  function stopRecognition() {
    window.clearTimeout(silenceTimer.current);
    pendingHeard.current = "";
    const rec = recRef.current;
    recRef.current = null;
    try {
      rec?.stop();
    } catch {
      /* already stopped */
    }
  }

  async function handleHeard(transcript: string, fromContinuous: boolean) {
    if (busyRef.current) {
      if (!speakingRef.current) return;
      stopPlayback();
      speakingRef.current = false;
      busyRef.current = false;
    }
    const heard = transcript.trim();
    if (!heard || heard === lastHeard.current) return;
    lastHeard.current = heard;
    window.setTimeout(() => {
      if (lastHeard.current === heard) lastHeard.current = "";
    }, 1800);
    if (isConnectCommand(heard)) {
      await converse(heard);
      return;
    }
    if (fromContinuous && prefsRef.current.wakeMode && !prefsRef.current.liveVoice) {
      const command = findWakeCommand(heard, nameRef.current);
      if (command === null && !wakeArmed.current) return;
      chime();
      setMood("listening");
      if (command === null || command === "") {
        wakeArmed.current = true;
        const greet = t(lang, `ว่าไง พูดได้เลย`, `${nameRef.current} is ready. Speak now.`);
        await reply(greet, true);
        return;
      }
      wakeArmed.current = false;
      await converse(command);
      return;
    }
    await converse(heard);
  }

  async function converse(text: string) {
    const clean = text.trim();
    if (!clean) return;
    if (busyRef.current) interruptSpeech();
    const gen = ++converseGen.current;
    busyRef.current = true;
    stopPlayback();
    stopRecognition();
    const userMessage: ChatMessage = { id: `${Date.now()}-u`, role: "user", text: clean };
    const nextMessages = [...messagesRef.current, userMessage];
    setMessages(nextMessages);
    setMood("thinking");
    setStatus(t(langRef.current, `${nameRef.current} กำลังคิด...`, `${nameRef.current} is thinking...`));

    try {
      if (isConnectCommand(clean)) {
        const spoken = await onConnectCommand();
        if (gen !== converseGen.current) return;
        await reply(spoken, true);
        return;
      }
      const command = parseNovaCommand(clean);
      const turnLangNow = detectNovaLang(clean, langRef.current);
      if (command?.type === "app" || command?.type === "pc-open") {
        const appName = command.type === "pc-open" ? command.appName : command.app.name;
        const fallback = command.type === "pc-open" ? command.fallback : command.app;
        const spoken = await runOpenCommand(appName, fallback?.protocol || "", turnLangNow);
        await reply(spoken, true);
        return;
      }
      if (command?.type === "pc-close" || command?.type === "pc-list" || command?.type === "pc-volume" || command?.type === "pc-lock" || command?.type === "pc-url") {
        const spoken = await runPcControl(command, turnLangNow);
        await reply(spoken, true);
        return;
      }
      if (command?.type === "zone") {
        onSwitchZone?.(command.zone);
        await reply(zoneSwitchedReply(command.zone, turnLangNow), true);
        return;
      }
      if (command?.type === "time") {
        await reply(bangkokTimeReply(turnLangNow), true);
        return;
      }
      if (command?.type === "date") {
        await reply(bangkokDateReply(turnLangNow), true);
        return;
      }
      const spokenName = extractSpokenMapName(clean);
      if (spokenName) onMapName(spokenName);
      const remainder = spokenName ? stripSpokenMapName(clean) : clean;
      if (spokenName && !remainder) {
        await reply(
          t(langRef.current, `ตั้งชื่อแมพเป็น ${spokenName} แล้วนะ`, `The map name is now ${spokenName}.`),
          true,
        );
        return;
      }

      const history: NovaTurn[] = nextMessages
        .filter((item) => item.id !== "hello")
        .map((item) => ({ role: item.role, content: item.text }));
      const turnLang = detectNovaLang(clean, langRef.current);
      const settingsNow = settingsRef.current;
      const result = await callNovaChat({
        messages: history,
        mapContext: {
          fileName: mapRef.current.mapFileName,
          mapName: mapRef.current.mapName,
        },
        botName: nameRef.current,
        lang: turnLang,
        config: resolveProvider(settingsNow, "director"),
        brain: prefsRef.current.brainMode,
        liveSearch: command?.type === "search" ? true : prefsRef.current.liveSearch,
        keys: settingsNow.demoForced
          ? { gemini: "", openai: "", grok: "" }
          : {
              gemini: keyForProvider(settingsNow, "gemini"),
              openai: keyForProvider(settingsNow, "openai"),
              grok: keyForProvider(settingsNow, "grok"),
            },
        searchKeys: settingsNow.demoForced
          ? { googleCseKey: "", googleCseCx: "", serperKey: "" }
          : {
              googleCseKey: settingsNow.googleCseKey || "",
              googleCseCx: settingsNow.googleCseCx || "",
              serperKey: settingsNow.serperKey || "",
            },
      });
      if (gen !== converseGen.current) return;
      await reply(stripMapIdea(result.reply), true, result.mapIdea, result.sources, result.brainsUsed, result.googleSearchUrl);
    } finally {
      if (gen === converseGen.current) {
        busyRef.current = false;
        resumeListening();
      }
    }
  }

  async function runOpenCommand(appName: string, protocol: string, langNow: "th" | "en") {
    try {
      const status = await fetchPcLinkStatus();
      if (status.online) {
        const result = await runPcLinkCommand({ action: "open_app", appName });
        return result.ok ? pcOpenedReply(appName, langNow) : result.message;
      }
    } catch {
      /* fall back to the local URI launch when the relay is unavailable */
    }
    if (protocol) {
      launchLocalApp(protocol);
      return appOpenedReply({ id: "", name: appName, protocol, category: "create", descriptionTh: "", descriptionEn: "" }, langNow);
    }
    return pcOfflineReply(langNow, "open");
  }

  async function runPcControl(
    command: Exclude<ReturnType<typeof parseNovaCommand>, null>,
    langNow: "th" | "en",
  ) {
    try {
      const status = await fetchPcLinkStatus();
      if (!status.online) return pcOfflineReply(langNow, command.type === "pc-close" ? "close" : "control");
      if (command.type === "pc-close") {
        const result = await runPcLinkCommand({ action: "close_app", appName: command.appName });
        return result.ok ? pcClosedReply(command.appName, langNow) : result.message;
      }
      if (command.type === "pc-list") {
        const result = await runPcLinkCommand({ action: "list_running_apps" });
        return result.message;
      }
      if (command.type === "pc-volume") {
        const result = await runPcLinkCommand({ action: "set_volume", mute: command.mute, level: command.level });
        return result.ok ? result.message : result.message;
      }
      if (command.type === "pc-lock") {
        const result = await runPcLinkCommand({ action: "lock_screen" });
        return result.ok ? (langNow === "th" ? "ล็อกหน้าจอคอมให้แล้วนะ" : "Locked the PC.") : result.message;
      }
      if (command.type === "pc-url") {
        const result = await runPcLinkCommand({ action: "open_url", url: command.url });
        return result.ok ? (langNow === "th" ? "เปิดลิงก์บนคอมให้แล้วนะ" : "Opened the link on the PC.") : result.message;
      }
    } catch {
      return pcOfflineReply(langNow, command.type === "pc-close" ? "close" : "control");
    }
    return pcOfflineReply(langNow, "control");
  }

  async function reply(
    text: string,
    speakOut: boolean,
    mapIdea: NovaMapIdea | null = null,
    sources: NovaSource[] = [],
    brainsUsed: string[] = [],
    googleSearchUrl = "",
  ) {
    const clean = stripMapIdea(text);
    setMessages((prev) => [...prev, { id: `${Date.now()}-b`, role: "assistant", text: clean, mapIdea, sources, brainsUsed, googleSearchUrl }]);
    if (speakOut && !prefsRef.current.muted) {
      speakingRef.current = true;
      setMood("speaking");
      setStatus(t(langRef.current, `${nameRef.current} กำลังพูด`, `${nameRef.current} is speaking`));
      await speak(clean, prefsRef.current.speechLang);
      speakingRef.current = false;
    }
    setMood(prefsRef.current.liveVoice || prefsRef.current.wakeMode ? "listening" : "idle");
    setStatus(
      prefsRef.current.liveVoice
        ? t(langRef.current, "กำลังฟังต่อ พูดแทรกหรือพิมพ์ได้", "Listening again. Interrupt or type anytime.")
        : prefsRef.current.wakeMode
          ? t(langRef.current, `เรียกชื่อ “${nameRef.current}” แล้วพูดได้เลย`, `Say “${nameRef.current}”, then speak.`)
          : t(langRef.current, "พร้อมคุย", "Ready to chat"),
    );
  }

  function resumeListening() {
    if (prefsRef.current.liveVoice || prefsRef.current.wakeMode) startListeningLoop();
  }

  function interruptSpeech() {
    converseGen.current += 1;
    stopPlayback();
    speakingRef.current = false;
    busyRef.current = false;
    setMood("listening");
    setStatus(t(langRef.current, "ขัดจังหวะแล้ว กำลังฟังใหม่", "Interrupted. Listening again."));
    startRecognition(true);
  }

  function stopPlayback() {
    speakGen.current += 1;
    ttsAbort.current?.abort();
    ttsAbort.current = null;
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
      const preferred =
        voices.find((item) => item.lang.toLowerCase() === speechLang.toLowerCase()) ||
        voices.find((item) => item.lang.toLowerCase().startsWith(speechLang.slice(0, 2).toLowerCase()));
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

  async function fetchTts(text: string, speechLang: string, signal: AbortSignal) {
    const response = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        voice: prefsRef.current.voice,
        speed: prefsRef.current.speed,
        lang: speechLang,
      }),
      signal,
    });
    const type = response.headers.get("content-type") || "";
    if (!response.ok || type.includes("text/html") || type.includes("application/json")) throw new Error("tts_http");
    return response.blob();
  }

  async function speak(text: string, speechLang: string) {
    const chunks = splitSpeechChunks(text);
    if (!chunks.length) return;
    stopPlayback();
    const gen = speakGen.current;
    if (prefsRef.current.voice === "browser") {
      for (const chunk of chunks) {
        if (gen !== speakGen.current) return;
        await speakBrowser(chunk, speechLang);
      }
      return;
    }
    const abort = new AbortController();
    ttsAbort.current = abort;
    try {
      let nextBlob = fetchTts(chunks[0], speechLang, abort.signal);
      for (let i = 0; i < chunks.length; i += 1) {
        if (gen !== speakGen.current) return;
        const blob = await nextBlob;
        if (i + 1 < chunks.length) nextBlob = fetchTts(chunks[i + 1], speechLang, abort.signal);
        if (gen !== speakGen.current) return;
        await playBlob(blob, gen);
      }
    } catch {
      if (gen !== speakGen.current) return;
      for (const chunk of chunks) {
        if (gen !== speakGen.current) return;
        await speakBrowser(chunk, speechLang);
      }
    }
  }

  async function testVoice() {
    if (busyRef.current || speakingRef.current) {
      interruptSpeech();
    }
    if (prefsRef.current.muted) {
      setStatus(t(lang, "เปิดเสียงก่อน แล้วค่อยกดทดสอบเสียง", "Turn voice on before testing."));
      return;
    }
    const phrase =
      prefsRef.current.speechLang === "en-US"
        ? `Hey, I'm ${botName}. Ready when you are.`
        : `ว่าไง ฉันเอง ${botName} พร้อมคุยแล้ว นะ`;
    setMood("speaking");
    setStatus(t(lang, "กำลังเล่นเสียงทดสอบ", "Playing the test voice"));
    await speak(phrase, prefsRef.current.speechLang);
    setMood(prefsRef.current.liveVoice || prefsRef.current.wakeMode ? "listening" : "idle");
    setStatus(t(lang, "ทดสอบเสียงเสร็จแล้ว", "Voice test finished"));
  }

  function startNewChat() {
    stopPlayback();
    const hello = greetingMessage(botName, lang);
    setMessages([hello]);
    saveChat([hello]);
    setStatus(t(lang, "เริ่มบทสนทนาใหม่แล้ว", "Started a new chat"));
  }

  async function copyReply(message: ChatMessage) {
    try {
      await navigator.clipboard.writeText(message.text);
      setCopiedId(message.id);
      window.setTimeout(() => setCopiedId(""), 1600);
    } catch {
      setStatus(t(lang, "คัดลอกไม่สำเร็จ", "Could not copy"));
    }
  }

  useImperativeHandle(ref, () => ({
    speakLine: async (text: string) => {
      if (busyRef.current || speakingRef.current) interruptSpeech();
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

  const moodLabel =
    mood === "listening"
      ? t(lang, "กำลังฟัง", "Listening")
      : mood === "thinking"
        ? t(lang, "กำลังคิด", "Thinking")
        : mood === "speaking"
          ? t(lang, "กำลังพูด", "Speaking")
          : t(lang, "พร้อม", "Idle");

  return (
    <section className="nova-studio-panel">
      <aside className="nova-presence">
        <p className="nova-kicker">{t(lang, "NOVA Voice", "NOVA Voice")}</p>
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
          className={`nova-orb ${mood}`}
          onClick={() => {
            if (mood === "speaking" || mood === "thinking") {
              interruptSpeech();
              return;
            }
            startPushToTalk();
          }}
          aria-label={t(lang, "แตะเพื่อพูดกับ NOVA", "Tap to talk to NOVA")}
        >
          <span className="nova-orb-blob cyan" />
          <span className="nova-orb-blob violet" />
          <span className="nova-orb-blob magenta" />
          <span className="nova-orb-core" />
          <span className="nova-orb-ring" />
          <span className="nova-orb-ring delay" />
        </button>
        <div className={`nova-wave ${mood}`} aria-hidden>
          <i /><i /><i /><i /><i /><i /><i />
        </div>
        <p className="nova-mood">{moodLabel}</p>
        <p className="nova-persona">
          {t(
            lang,
            "คุยสั้น ชัด และเป็นกันเอง แตะลูกแก้วแล้วพูดได้เลย",
            "Short, warm, and ready. Tap the orb and talk.",
          )}
        </p>

        <div className="nova-voice-actions">
          <button
            type="button"
            className={`pill ${prefs.liveVoice ? "on" : ""}`}
            onClick={() => {
              const next = !prefs.liveVoice;
              updatePrefs({ liveVoice: next, wakeMode: next ? false : prefs.wakeMode });
              if (next) startListeningLoop();
              else stopRecognition();
            }}
          >
            {prefs.liveVoice ? t(lang, "ปิดโหมดเสียงสด", "Stop live voice") : t(lang, "คุยด้วยเสียงต่อเนื่อง", "Live voice")}
          </button>
          <button
            type="button"
            className="pill"
            onClick={() => interruptSpeech()}
            disabled={mood !== "speaking" && mood !== "thinking"}
          >
            {t(lang, "ขัดจังหวะ / พูดแทรก", "Interrupt")}
          </button>
          <button
            type="button"
            className={`pill ${prefs.wakeMode ? "on" : ""}`}
            onClick={() => {
              const next = !prefs.wakeMode;
              updatePrefs({ wakeMode: next, liveVoice: next ? false : prefs.liveVoice });
              if (next) startListeningLoop();
              else if (!prefs.liveVoice) stopRecognition();
            }}
          >
            {t(lang, "เรียกชื่อ NOVA (Hey NOVA / หวัดดี NOVA)", "Hey NOVA wake word")}
          </button>
        </div>

        <div className="nova-selects">
          <label>
            {t(lang, "ไมค์", "Mic")}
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
            {t(lang, "เสียง", "Voice")}
            <select value={prefs.voice} onChange={(e) => updatePrefs({ voice: e.target.value as BotVoiceId })}>
              <option value="premwadee">{t(lang, "พรีมวดี", "Premwadee")}</option>
              <option value="niwat">{t(lang, "นิวัฒน์", "Niwat")}</option>
              <option value="achara">{t(lang, "อัจฉรา", "Achara")}</option>
              <option value="browser">{t(lang, "เสียงในเครื่อง", "Device voice")}</option>
            </select>
          </label>
          <label>
            {t(lang, "ภาษาพูด", "Speech")}
            <select
              value={prefs.speechLang}
              onChange={(e) => updatePrefs({ speechLang: e.target.value === "en-US" ? "en-US" : "th-TH" })}
            >
              <option value="th-TH">ไทย</option>
              <option value="en-US">English</option>
            </select>
          </label>
          <button type="button" className="text-quiet" onClick={() => void testVoice()}>
            {t(lang, "ทดสอบเสียง", "Test voice")}
          </button>
        </div>
        {status ? <p className="bot-status">{status}</p> : null}
        {ready && !canSpeak ? (
          <p className="bot-status">{t(lang, "เบราว์เซอร์นี้ยังพิมพ์คุยได้ตามปกติ", "You can still type in this browser.")}</p>
        ) : null}
      </aside>

      <div className="nova-thread-wrap">
        <header className="nova-thread-bar">
          <div>
            <strong>{botName}</strong>
            <span>{t(lang, "สตูดิโอสนทนา", "Conversation studio")}</span>
          </div>
          <button type="button" className="pill" onClick={startNewChat}>
            {t(lang, "เริ่มบทสนทนาใหม่ (New Chat)", "New Chat")}
          </button>
        </header>
        <div className="nova-brain-bar">
          {(
            [
              ["fusion", t(lang, "Tri-Core Fusion", "Tri-Core Fusion"), "Tri-Core Fusion (Google + GPT + Grok)"],
              ["google", t(lang, "Google", "Google"), "Google (Gemini + Live Search)"],
              ["gpt", "GPT", "GPT (OpenAI)"],
              ["grok", "Grok", "Grok (xAI)"],
            ] as [PrefBrainMode, string, string][]
          ).map(([mode, label, title]) => (
            <button
              key={mode}
              type="button"
              title={title}
              aria-label={title}
              className={`pill ${prefs.brainMode === mode ? "on" : ""}`}
              onClick={() =>
                updatePrefs({
                  brainMode: mode,
                  liveSearch: mode === "fusion" || mode === "google" ? true : prefs.liveSearch,
                })
              }
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            className={`pill ${prefs.liveSearch ? "on" : ""}`}
            onClick={() => updatePrefs({ liveSearch: !prefs.liveSearch })}
          >
            {t(lang, "ค้นเว็บสด", "Live search")}
          </button>
        </div>

        <div className="nova-thread" ref={threadRef} aria-live="polite">
          {messages.map((message) => (
            <article key={message.id} className={`nova-bubble ${message.role}`}>
              <header>
                <b>{message.role === "user" ? t(lang, "คุณ", "You") : botName}</b>
                {message.role === "assistant" ? (
                  <button type="button" className="text-quiet" onClick={() => void copyReply(message)}>
                    {copiedId === message.id ? t(lang, "คัดลอกแล้ว", "Copied") : t(lang, "คัดลอก", "Copy")}
                  </button>
                ) : null}
              </header>
              {message.role === "assistant" ? <NovaMarkdown text={message.text} /> : <p>{message.text}</p>}
              {message.sources?.length ? (
                <div className="nova-sources">
                  {message.sources.map((source) => (
                    <a key={source.url} className="nova-source-chip" href={source.url} target="_blank" rel="noreferrer">
                      {source.title}
                    </a>
                  ))}
                  {message.googleSearchUrl ? (
                    <a className="nova-source-chip google" href={message.googleSearchUrl} target="_blank" rel="noreferrer">
                      {t(lang, "ค้นต่อใน Google", "Search Google")}
                    </a>
                  ) : null}
                </div>
              ) : null}
              {message.brainsUsed?.length ? (
                <p className="nova-brain-used">
                  {t(lang, "สมองที่ใช้", "Brains used")}: {message.brainsUsed.join(" + ")}
                </p>
              ) : null}
              {message.mapIdea ? (
                <button
                  type="button"
                  className="nova-bridge"
                  disabled={sentIdeas.includes(`${message.mapIdea.name}|${message.mapIdea.prompt}`)}
                  onClick={() => {
                    const key = `${message.mapIdea!.name}|${message.mapIdea!.prompt}`;
                    if (sentIdeas.includes(key)) return;
                    setSentIdeas((prev) => [...prev, key]);
                    onSendMapIdea(message.mapIdea!);
                  }}
                >
                  {sentIdeas.includes(`${message.mapIdea.name}|${message.mapIdea.prompt}`)
                    ? t(lang, "ส่งไปให้ Map Builder แล้ว", "Already sent to Map Builder")
                    : t(lang, "ไอเดียนี้น่าสนใจนะ ส่งไปให้ Map Builder สร้างต่อเลยไหม?", "This idea looks good. Send it to Map Builder?")}
                </button>
              ) : null}
            </article>
          ))}
          {mood === "thinking" ? (
            <div className="nova-thinking" aria-label={t(lang, "กำลังคิด", "Thinking")}>
              <i /><i /><i />
              <span>{t(lang, `${botName} กำลังเรียบเรียงเหตุผล`, `${botName} is composing a reasoned reply`)}</span>
            </div>
          ) : null}
        </div>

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
            placeholder={t(lang, "พิมพ์คุยกับ NOVA ได้ทุกเรื่อง", "Type anything to NOVA")}
          />
          <button className="nova-send" type="submit" aria-label={t(lang, "ส่ง", "Send")}>
            ↑
          </button>
        </form>
      </div>
    </section>
  );
});

export default BotAssistant;

function greetingMessage(botName: string, lang: Lang): ChatMessage {
  return {
    id: "hello",
    role: "assistant",
    text: t(
      lang,
      `ว่าไง ฉันเอง ${botName} คุยเล่นก็ได้ ถามจริงจังก็ได้ พิมพ์มาได้เลย`,
      `Hey, I'm ${botName}. Casual or serious, just type whenever.`,
    ),
  };
}

function loadChat(): ChatMessage[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(CHAT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ChatMessage[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && (item.role === "user" || item.role === "assistant") && typeof item.text === "string")
      .map((item) => ({
        ...item,
        sources: Array.isArray(item.sources)
          ? item.sources.filter((source) => source && typeof source.url === "string" && /^https?:\/\//.test(source.url))
          : [],
        googleSearchUrl:
          typeof item.googleSearchUrl === "string" && /^https:\/\/(www\.)?google\.com\/search\?/.test(item.googleSearchUrl)
            ? item.googleSearchUrl
            : "",
      }))
      .slice(-80);
  } catch {
    return [];
  }
}

function saveChat(messages: ChatMessage[]) {
  localStorage.setItem(CHAT_KEY, JSON.stringify(messages.slice(-80)));
}

function getSpeechCtor() {
  if (typeof window === "undefined") return null;
  const host = window as Window & {
    SpeechRecognition?: new () => SpeechRec;
    webkitSpeechRecognition?: new () => SpeechRec;
  };
  return host.SpeechRecognition || host.webkitSpeechRecognition || null;
}
