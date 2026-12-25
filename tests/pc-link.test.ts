import assert from "node:assert/strict";
import test from "node:test";

process.env.PGLITE_MEMORY = "1";
import { POST as pair } from "../src/app/api/pc-link/pair/route.ts";
import { POST as heartbeat } from "../src/app/api/pc-link/heartbeat/route.ts";
import { GET as status } from "../src/app/api/pc-link/status/route.ts";
import { POST as command } from "../src/app/api/pc-link/command/route.ts";
import { GET as poll } from "../src/app/api/pc-link/poll/route.ts";
import { POST as result } from "../src/app/api/pc-link/result/route.ts";
import { isProtectedProcess, resetPcLinkStore, safeOpenUrl, sanitizeTelemetry, validatePcCommand } from "../src/lib/pcLink.ts";
import { buildPcLinkBat } from "../src/lib/pcLinkCompanion.ts";
import { readFileSync } from "node:fs";

test("PC Link browser helpers stay free of Node server modules", () => {
  for (const file of ["../src/lib/pcLinkClient.ts", "../src/lib/pcLinkCompanion.ts", "../src/lib/pcLinkShared.ts", "../src/components/PcLinkPanel.tsx", "../src/components/PcTelemetryHud.tsx"]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /from ["']node:|from ["']@\/lib\/pcLink["']|from ["']\.\.\/lib\/pcLink["']|from ["']@\/lib\/db["']|from ["']\.\.\/lib\/db["']/);
  }
});

test("PC Link telemetry keeps only real bounded numbers", () => {
  const clean = sanitizeTelemetry({
    cpuPct: 17.4,
    gpuPct: 140,
    gpuTempC: "61",
    gpuName: "NVIDIA GeForce RTX 4070",
    ramUsedGb: 12.2,
    ramTotalGb: 32,
    ramPct: 38,
    diskUsedPct: 71,
    diskFreeGb: 220,
    netDownMbps: 84.2,
    netUpMbps: 12.1,
    pingMs: 18,
    uptimeSec: 3600,
    batteryPct: 88,
    batteryCharging: true,
    fake: "nope",
  });
  assert.equal(clean?.cpuPct, 17.4);
  assert.equal(clean?.gpuPct, 100);
  assert.equal(clean?.gpuTempC, 61);
  assert.equal(clean?.batteryCharging, true);
  assert.equal(sanitizeTelemetry(null), null);
  assert.equal(sanitizeTelemetry({ cpuPct: "nope" })?.cpuPct, null);
  const missing = sanitizeTelemetry({
    cpuPct: null,
    gpuPct: null,
    gpuVramUsedMb: null,
    gpuVramTotalMb: null,
    ramPct: null,
    batteryPct: null,
  });
  assert.equal(missing?.cpuPct, null);
  assert.equal(missing?.gpuPct, null);
  assert.equal(missing?.gpuVramUsedMb, null);
  assert.equal(missing?.gpuVramTotalMb, null);
  assert.equal(missing?.ramPct, null);
  assert.equal(missing?.batteryPct, null);
});

test("PC Link rejects shell payloads and protected process closes", () => {
  assert.throws(() => validatePcCommand({ action: "shell", command: "calc" }), /invalid_action/);
  assert.throws(() => validatePcCommand({ action: "open_app", appName: "calc & notepad" }), /invalid_app/);
  assert.throws(() => validatePcCommand({ action: "close_app", appName: "lsass" }), /protected_process/);
  assert.throws(() => validatePcCommand({ action: "open_url", url: "javascript:alert(1)" }), /invalid_url/);
  assert.equal(safeOpenUrl("https://create.roblox.com/docs"), "https://create.roblox.com/docs");
  assert.equal(isProtectedProcess("svchost.exe"), true);
  const open = validatePcCommand({ action: "open_app", appName: "Blender" });
  assert.equal(open.action, "open_app");
  assert.equal(open.appName, "Blender");
});

test("PC Link companion script stays on the safe command whitelist", () => {
  const bat = buildPcLinkBat("https://studio-flow.apps.grok.bot", "aabbccddeeff00112233445566778899aabbccdd");
  assert.match(bat, /NOVA PC Link is running/);
  assert.match(bat, /open_app/);
  assert.match(bat, /close_app/);
  assert.match(bat, /LockWorkStation/);
  assert.match(bat, /RobloxStudioBeta\.exe/);
  assert.match(bat, /เครื่องคิดเลข/);
  assert.match(bat, /nvidia-smi/);
  assert.match(bat, /cpuPct/);
  assert.match(bat, /Win32_Battery/);
  assert.doesNotMatch(bat, /Invoke-Expression \$Command/);
  assert.match(bat, /https:\/\/studio-flow\.apps\.grok\.bot/);
  assert.throws(() => buildPcLinkBat("javascript:alert(1)", "abc123abc123abc123"), /invalid_relay/);
});

test("PC Link relay pairs, queues a safe command, and reports the result", async () => {
  await resetPcLinkStore();
  const paired = await pair(
    new Request("http://127.0.0.1/api/pc-link/pair", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    }),
  );
  assert.equal(paired.headers.get("content-type")?.includes("application/json"), true);
  const session = (await paired.json()) as { pairCode?: string; deviceToken?: string };
  assert.equal(paired.status, 200);
  assert.match(session.pairCode || "", /^NOVA-[A-Z0-9]{10}$/);
  assert.ok(session.deviceToken);
  assert.match(paired.headers.get("set-cookie") || "", /nova_pc_link=/);
  assert.match(paired.headers.get("set-cookie") || "", /HttpOnly/i);
  assert.match(paired.headers.get("set-cookie") || "", /SameSite=Lax/i);

  const unpaired = await status(new Request("http://127.0.0.1/api/pc-link/status"));
  const unpairedBody = (await unpaired.json()) as { paired?: boolean; online?: boolean };
  assert.equal(unpaired.status, 200);
  assert.equal(unpairedBody.paired, false);
  assert.equal(unpairedBody.online, false);

  const beat = await heartbeat(
    new Request("http://127.0.0.1/api/pc-link/heartbeat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: session.deviceToken,
        pcName: "STUDIO-PC",
        runningApps: { name: "Discord", processName: "Discord", title: "Discord" },
        installedApps: { name: "Blender", path: "C:\\\\Blender\\\\blender.exe" },
        telemetry: {
          cpuPct: 21,
          gpuPct: 9,
          gpuTempC: 54,
          gpuName: "Test GPU",
          ramUsedGb: 10.5,
          ramTotalGb: 32,
          ramPct: 33,
          diskUsedPct: 60,
          diskFreeGb: 180,
          netDownMbps: 40.5,
          netUpMbps: 8.2,
          pingMs: 16,
          uptimeSec: 7200,
        },
      }),
    }),
  );
  assert.equal(beat.status, 200);

  const live = await status(new Request(`http://127.0.0.1/api/pc-link/status?token=${session.deviceToken}`));
  const liveBody = (await live.json()) as {
    online?: boolean;
    pcName?: string;
    runningApps?: { processName?: string }[];
    telemetry?: { cpuPct?: number; pingMs?: number; gpuName?: string };
  };
  assert.equal(live.headers.get("content-type")?.includes("application/json"), true);
  assert.equal(liveBody.online, true);
  assert.equal(liveBody.pcName, "STUDIO-PC");
  assert.equal(liveBody.runningApps?.[0]?.processName, "Discord");
  assert.equal(liveBody.telemetry?.cpuPct, 21);
  assert.equal(liveBody.telemetry?.pingMs, 16);
  assert.equal(liveBody.telemetry?.gpuName, "Test GPU");

  const tokenLive = await status(new Request(`http://127.0.0.1/api/pc-link/status?token=${session.deviceToken}`));
  const tokenBody = (await tokenLive.json()) as { online?: boolean; pairCode?: string };
  assert.equal(tokenBody.online, true);
  assert.equal(tokenBody.pairCode, session.pairCode);

  const blocked = await command(
    new Request("http://127.0.0.1/api/pc-link/command", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: session.deviceToken, action: "shell", command: "calc" }),
    }),
  );
  assert.equal(blocked.status, 400);
  assert.equal(blocked.headers.get("content-type")?.includes("application/json"), true);

  const queued = await command(
    new Request("http://127.0.0.1/api/pc-link/command", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: session.deviceToken, action: "open_app", appName: "Blender" }),
    }),
  );
  const queuedBody = (await queued.json()) as { command?: { id?: string; action?: string } };
  assert.equal(queued.status, 200);
  assert.equal(queuedBody.command?.action, "open_app");

  const polled = await poll(new Request(`http://127.0.0.1/api/pc-link/poll?token=${session.deviceToken}`));
  const polledBody = (await polled.json()) as { command?: { id?: string; appName?: string } };
  assert.equal(polledBody.command?.appName, "Blender");

  const reported = await result(
    new Request("http://127.0.0.1/api/pc-link/result", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: session.deviceToken,
        commandId: queuedBody.command?.id,
        ok: true,
        message: "เปิด Blender บนคอมให้แล้ว",
        runningApps: [{ name: "Blender", processName: "blender", title: "Blender" }],
      }),
    }),
  );
  assert.equal(reported.status, 200);

  const after = await status(
    new Request("http://127.0.0.1/api/pc-link/status", {
      headers: { cookie: `nova_pc_link=${session.deviceToken}` },
    }),
  );
  const afterBody = (await after.json()) as { results?: { message?: string }[] };
  assert.match(afterBody.results?.[0]?.message || "", /Blender/);

  const phone = await pair(
    new Request("http://127.0.0.1/api/pc-link/pair", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pairCode: session.pairCode }),
    }),
  );
  const phoneBody = (await phone.json()) as { deviceToken?: string; pairCode?: string };
  assert.equal(phone.status, 200);
  assert.equal(phoneBody.deviceToken, session.deviceToken);
  assert.equal(phoneBody.pairCode, session.pairCode);

  const openCommand = await command(
    new Request("http://127.0.0.1/api/pc-link/command", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "open_app", appName: "Blender" }),
    }),
  );
  assert.equal(openCommand.status, 401);

  const openBeat = await heartbeat(
    new Request("http://127.0.0.1/api/pc-link/heartbeat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pcName: "KAIZEN" }),
    }),
  );
  assert.equal(openBeat.status, 401);

  const openPoll = await poll(new Request("http://127.0.0.1/api/pc-link/poll"));
  assert.equal(openPoll.status, 401);

  const openResult = await result(
    new Request("http://127.0.0.1/api/pc-link/result", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ commandId: "x", ok: true }),
    }),
  );
  assert.equal(openResult.status, 401);

  const badToken = await command(
    new Request("http://127.0.0.1/api/pc-link/command", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: "not-a-real-token", action: "list_running_apps" }),
    }),
  );
  assert.equal(badToken.status, 401);
});
