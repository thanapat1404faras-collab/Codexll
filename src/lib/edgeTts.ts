import { randomUUID } from "node:crypto";
import WebSocket from "ws";
import { generateMuid, generateSecMsGec } from "./edgeGec";

const TRUSTED_CLIENT_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
const CHROMIUM_VERSION = "143.0.3650.75";
const WSS_URL = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}`;

export type NeuralVoice =
  | "th-TH-PremwadeeNeural"
  | "th-TH-NiwatNeural"
  | "th-TH-AcharaNeural"
  | "en-US-JennyNeural";

function edgeVoiceName(voice: NeuralVoice) {
  const match = /^([a-z]{2,})-([A-Z]{2,})-(.+Neural)$/.exec(voice);
  if (!match) return voice;
  return `Microsoft Server Speech Text to Speech Voice (${match[1]}-${match[2]}, ${match[3]})`;
}

function escapeXml(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function timestamp() {
  const now = new Date();
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${days[now.getUTCDay()]} ${months[now.getUTCMonth()]} ${pad(now.getUTCDate())} ${now.getUTCFullYear()} ${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}:${pad(now.getUTCSeconds())} GMT+0000 (Coordinated Universal Time)`;
}

function connectId() {
  return randomUUID().replace(/-/g, "");
}

export function synthesizeEdge(text: string, voice: NeuralVoice, rate: string, timeoutMs = 12000) {
  return new Promise<Buffer>((resolve, reject) => {
    const url =
      `${WSS_URL}&ConnectionId=${connectId()}` +
      `&Sec-MS-GEC=${generateSecMsGec()}` +
      `&Sec-MS-GEC-Version=2-${CHROMIUM_VERSION}`;
    const socket = new WebSocket(url, {
      perMessageDeflate: true,
      headers: {
        Pragma: "no-cache",
        "Cache-Control": "no-cache",
        Origin: "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0",
        "Accept-Encoding": "gzip, deflate, br, zstd",
        "Accept-Language": "en-US,en;q=0.9",
        Cookie: `muid=${generateMuid()};`,
      },
    });

    const chunks: Buffer[] = [];
    let settled = false;
    const timer = setTimeout(() => finish(new Error("edge_timeout")), timeoutMs);

    function finish(error?: Error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        /* already closed */
      }
      if (error) reject(error);
      else if (!chunks.length) reject(new Error("edge_empty"));
      else resolve(Buffer.concat(chunks));
    }

    socket.on("open", () => {
      const requestId = connectId();
      socket.send(
        `X-Timestamp:${timestamp()}\r\n` +
          "Content-Type:application/json; charset=utf-8\r\n" +
          "Path:speech.config\r\n\r\n" +
          '{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n',
      );
      const ssml =
        "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>" +
        `<voice name='${edgeVoiceName(voice)}'>` +
        `<prosody pitch='+0Hz' rate='${rate}' volume='+0%'>${escapeXml(text)}</prosody>` +
        "</voice></speak>";
      socket.send(
        `X-RequestId:${requestId}\r\n` +
          "Content-Type:application/ssml+xml\r\n" +
          `X-Timestamp:${timestamp()}Z\r\n` +
          "Path:ssml\r\n\r\n" +
          ssml,
      );
    });

    socket.on("unexpected-response", (_req, res) => {
      finish(new Error(`edge_http_${res.statusCode}`));
    });

    socket.on("message", (data, isBinary) => {
      if (!isBinary) {
        const textMessage = data.toString();
        if (textMessage.includes("Path:turn.end")) finish();
        return;
      }
      const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
      if (buffer.length < 2) return;
      const headerLength = buffer.readUInt16BE(0);
      if (headerLength + 2 > buffer.length) return;
      const header = buffer.subarray(2, headerLength + 2).toString("utf8");
      if (!header.includes("Path:audio")) return;
      const audio = buffer.subarray(headerLength + 2);
      if (audio.length) chunks.push(audio);
    });

    socket.on("error", (err) => finish(err instanceof Error ? err : new Error("edge_socket")));
    socket.on("close", (code) => {
      if (!settled) finish(chunks.length ? undefined : new Error(`edge_closed_${code}`));
    });
  });
}
