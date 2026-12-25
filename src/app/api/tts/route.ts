import { NextRequest, NextResponse } from "next/server";
import { synthesizeEdge, type NeuralVoice } from "@/lib/edgeTts";
import { allowClientRequest, beginClientWork, endClientWork, readJsonLimited, sameOriginMutation } from "@/lib/netGuard";
import { privateJson } from "@/lib/requireViewer";
import { chunkSpeechText, cleanSpeechText } from "@/lib/ttsText";

export const runtime = "nodejs";

const VOICES: Record<string, NeuralVoice> = {
  premwadee: "th-TH-PremwadeeNeural",
  niwat: "th-TH-NiwatNeural",
  achara: "th-TH-AcharaNeural",
  jenny: "en-US-JennyNeural",
};

const cache = new Map<string, Buffer>();
const CACHE_LIMIT = 40;

type Body = {
  text?: string;
  voice?: string;
  speed?: number;
  lang?: string;
};

export async function POST(req: NextRequest) {
  if (!sameOriginMutation(req)) return privateJson({ error: "forbidden" }, 403);
  if (!allowClientRequest(req, "tts", 30)) {
    return privateJson({ error: "rate_limited" }, 429);
  }
  if (!beginClientWork(req, "tts", 2)) {
    return privateJson({ error: "rate_limited" }, 429);
  }

  try {
    return await handleTts(req);
  } finally {
    endClientWork(req, "tts");
  }
}

async function handleTts(req: NextRequest) {
  let body: Body;
  try {
    body = await readJsonLimited<Body>(req, 8_000);
  } catch (err) {
    const tooLarge = err instanceof Error && err.message === "payload_too_large";
    return privateJson({ error: tooLarge ? "payload_too_large" : "invalid_json" }, tooLarge ? 413 : 400);
  }

  const text = cleanSpeechText(String(body.text || ""));
  if (!text) return privateJson({ error: "empty_text" }, 400);

  const lang = body.lang === "en-US" ? "en-US" : "th-TH";
  const requested = String(body.voice || "premwadee");
  const voiceKey = lang === "en-US" ? "jenny" : requested in VOICES && requested !== "jenny" ? requested : "premwadee";
  const speed = body.speed === 0.9 || body.speed === 1.1 ? body.speed : 1;
  const rate = speed === 0.9 ? "-10%" : speed === 1.1 ? "+10%" : "+0%";
  const cacheKey = `${voiceKey}|${rate}|${lang}|${text}`;
  const cached = cache.get(cacheKey);
  if (cached) return audioResponse(cached, "cache");

  try {
    const audio = await synthesizeWithFallback(text, VOICES[voiceKey], rate, lang);
    remember(cacheKey, audio);
    return audioResponse(audio, "neural");
  } catch {
    return privateJson({ error: "tts_failed" }, 502);
  }
}

async function synthesizeWithFallback(text: string, voice: NeuralVoice, rate: string, lang: "th-TH" | "en-US") {
  const attempts: NeuralVoice[] =
    lang === "en-US"
      ? [voice]
      : [...new Set<NeuralVoice>([voice, "th-TH-PremwadeeNeural", "th-TH-NiwatNeural"])];
  for (const candidate of attempts) {
    for (let i = 0; i < 2; i += 1) {
      try {
        const audio = await synthesizeEdge(text, candidate, rate);
        if (isMp3(audio)) return audio;
      } catch {
        await sleep(400);
      }
    }
  }
  return synthesizeGoogle(text, lang);
}

async function synthesizeGoogle(text: string, lang: "th-TH" | "en-US") {
  const parts: Buffer[] = [];
  for (const chunk of chunkSpeechText(text)) {
    const url = new URL("https://translate.google.com/translate_tts");
    url.searchParams.set("ie", "UTF-8");
    url.searchParams.set("client", "tw-ob");
    url.searchParams.set("tl", lang === "en-US" ? "en" : "th");
    url.searchParams.set("q", chunk);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const response = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0" },
      redirect: "error",
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!response.ok) throw new Error("google_tts_failed");
    const audio = Buffer.from(await response.arrayBuffer());
    if (!isMp3(audio)) throw new Error("google_tts_invalid");
    parts.push(audio);
  }
  if (!parts.length) throw new Error("google_tts_empty");
  return Buffer.concat(parts);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function remember(key: string, audio: Buffer) {
  cache.set(key, audio);
  if (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
}

function isMp3(audio: Buffer) {
  if (audio.length < 4) return false;
  if (audio.subarray(0, 3).toString("ascii") === "ID3") return true;
  return audio[0] === 0xff && (audio[1] & 0xe0) === 0xe0;
}

function audioResponse(audio: Buffer, source: string) {
  return new NextResponse(new Uint8Array(audio), {
    status: 200,
    headers: {
      "Content-Type": "audio/mpeg",
      "Content-Length": String(audio.length),
      "Cache-Control": "private, no-store",
      "X-TTS-Source": source,
    },
  });
}
