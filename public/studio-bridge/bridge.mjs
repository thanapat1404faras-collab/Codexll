#!/usr/bin/env node
/**
 * Roblox AI Studio Flow — local bridge
 * Listens on 127.0.0.1:4848 and relays map bundles from the web app to the Studio plugin.
 */
import http from "node:http";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HOST = "127.0.0.1";
const PORT = Number(process.env.STUDIO_FLOW_PORT || 4848);
const TOKEN = process.env.SYNC_TOKEN || randomBytes(8).toString("hex");
const ROOT = dirname(fileURLToPath(import.meta.url));

try {
  writeFileSync(join(ROOT, "studio-flow-token.txt"), TOKEN + "\n", "utf8");
} catch {
  /* token file is optional */
}

let pending = null;
let lastAck = null;
let lastPluginPoll = 0;

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin || "";
  if (allowOrigin(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin || "*");
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Studio-Flow-Token");
  res.setHeader("Access-Control-Allow-Private-Network", "true");
  res.setHeader("Access-Control-Max-Age", "600");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);

  try {
    if (req.method === "GET" && url.pathname === "/health") {
      json(res, 200, {
        ok: true,
        studioConnected: Date.now() - lastPluginPoll < 8000,
        lastPluginPollMs: lastPluginPoll ? Date.now() - lastPluginPoll : -1,
        pending: Boolean(pending),
        lastAck,
      });
      return;
    }

    if (!tokenOk(req, url)) {
      json(res, 401, { ok: false, error: "bad_token" });
      return;
    }

    if (req.method === "POST" && url.pathname === "/push") {
      const body = await readJson(req);
      if (!body || !body.mapName || !Array.isArray(body.parts)) {
        json(res, 400, { ok: false, error: "invalid_bundle" });
        return;
      }
      pending = { ...body, id: body.id || randomBytes(6).toString("hex"), queuedAt: Date.now() };
      lastAck = null;
      json(res, 200, { ok: true, id: pending.id });
      return;
    }

    if (req.method === "GET" && url.pathname === "/poll") {
      lastPluginPoll = Date.now();
      if (!pending) {
        json(res, 200, { ok: true, bundle: null });
        return;
      }
      const bundle = pending;
      pending = null;
      json(res, 200, { ok: true, bundle });
      return;
    }

    if (req.method === "POST" && url.pathname === "/ack") {
      const body = await readJson(req);
      lastAck = {
        id: body?.id || "",
        ok: Boolean(body?.ok),
        parts: Number(body?.parts || 0),
        scripts: Number(body?.scripts || 0),
        vfx: Number(body?.vfx || 0),
        error: body?.error ? String(body.error).slice(0, 240) : "",
        at: Date.now(),
      };
      json(res, 200, { ok: true });
      return;
    }

    if (req.method === "GET" && url.pathname === "/status") {
      json(res, 200, { ok: true, pending: Boolean(pending), lastAck });
      return;
    }

    json(res, 404, { ok: false, error: "not_found" });
  } catch (err) {
    json(res, 500, { ok: false, error: err instanceof Error ? err.message : "bridge_error" });
  }
});

server.listen(PORT, HOST, () => {
  console.log("");
  console.log("Roblox AI Studio Flow bridge");
  console.log(`Listening on http://${HOST}:${PORT}`);
  console.log(`Sync Token: ${TOKEN}`);
  console.log("Paste this token into the web app and the Studio plugin.");
  console.log("Keep this window open while syncing.");
  console.log("");
});

function tokenOk(req, url) {
  const header = String(req.headers["x-studio-flow-token"] || "");
  const query = url.searchParams.get("token") || "";
  return header === TOKEN || query === TOKEN;
}

function allowOrigin(origin) {
  if (!origin) return true;
  try {
    const u = new URL(origin);
    if (u.hostname === "localhost" || u.hostname === "127.0.0.1") return true;
    if (u.protocol === "https:" && u.hostname === "studio-flow.apps.grok.bot") return true;
    if (u.protocol === "https:" && u.hostname.endsWith(".apps.grok.bot")) return true;
    return false;
  } catch {
    return false;
  }
}

function json(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(data);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 2_000_000) {
        reject(new Error("payload_too_large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}
