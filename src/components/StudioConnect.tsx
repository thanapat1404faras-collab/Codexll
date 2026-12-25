"use client";

import { useEffect, useState } from "react";
import { Cable, Download, Settings2 } from "lucide-react";
import { t } from "@/lib/catalog";
import {
  fetchHealth,
  isLocalApp,
  loadBridgePrefs,
  localHealth,
  saveBridgePrefs,
  type BridgeHealth,
  type BridgePrefs,
} from "@/lib/studioSync";
import type { Lang } from "@/lib/types";

const PLUGIN_PATH = "%LOCALAPPDATA%\\Roblox\\Plugins";

export function StudioStatusBadge({
  lang,
  connected,
  bridgeUp,
}: {
  lang: Lang;
  connected: boolean;
  bridgeUp: boolean;
}) {
  const label = connected
    ? t(lang, "เชื่อมต่อแล้ว", "Connected")
    : bridgeUp
      ? t(lang, "รอปลั๊กอิน", "Waiting for plugin")
      : t(lang, "ยังไม่เชื่อมต่อ", "Not connected");
  return (
    <span className={`studio-badge ${connected ? "on" : bridgeUp ? "wait" : ""}`}>
      <i />
      {label}
    </span>
  );
}

export function StudioConnectModal({
  lang,
  open,
  prefs,
  health,
  onClose,
  onPrefs,
  onTest,
  testing,
  testNote,
}: {
  lang: Lang;
  open: boolean;
  prefs: BridgePrefs;
  health: BridgeHealth | null;
  onClose: () => void;
  onPrefs: (prefs: BridgePrefs) => void;
  onTest: () => void;
  testing: boolean;
  testNote: string;
}) {
  const [copied, setCopied] = useState(false);
  if (!open) return null;

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal connect-modal" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>{t(lang, "เชื่อม Roblox Studio", "Connect Roblox Studio")}</h2>
          <button type="button" onClick={onClose}>×</button>
        </header>
        <p className="muted">
          {t(
            lang,
            "แอปนี้เป็นแบบส่วนตัว Roblox Studio จึงคุยกับเว็บโดยตรงไม่ได้ ใช้สะพานบนเครื่องที่ 127.0.0.1:4848 แทน",
            "This app is private, so Roblox Studio cannot call it directly. Use the local bridge at 127.0.0.1:4848.",
          )}
        </p>

        <section className="setup-step">
          <h3>1. {t(lang, "ติดตั้งปลั๊กอิน", "Install the plugin")}</h3>
          <p>{t(lang, "ดาวน์โหลด RobloxAIStudioBridge.lua แล้ววางในโฟลเดอร์ Plugins จากนั้นเปิด Allow HTTP Requests ใน Game Settings > Security", "Download RobloxAIStudioBridge.lua into the Plugins folder, then enable Allow HTTP Requests in Game Settings > Security.")}</p>
          <div className="run-row">
            <a className="file-btn" href="/studio-bridge/RobloxAIStudioBridge.lua" download>
              <Download size={14} /> RobloxAIStudioBridge.lua
            </a>
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(PLUGIN_PATH);
                setCopied(true);
              }}
            >
              {copied ? t(lang, "คัดลอกแล้ว", "Copied") : t(lang, "คัดลอกพาธ Plugins", "Copy Plugins path")}
            </button>
          </div>
          <code className="path-chip">{PLUGIN_PATH}</code>
        </section>

        <section className="setup-step">
          <h3>2. {t(lang, "เปิดสะพานบนเครื่อง", "Start the local bridge")}</h3>
          <p>{t(lang, "ดาวน์โหลดไฟล์ทั้งหมดไว้โฟลเดอร์เดียวกัน แล้วดับเบิลคลิก start-bridge.bat บน Windows หรือรัน start-bridge.sh บน Mac/Linux จากนั้นคัดลอก Sync Token ที่หน้าต่างแสดง", "Download every bridge file into one folder, then double-click start-bridge.bat on Windows or run start-bridge.sh on Mac/Linux. Copy the Sync Token printed in that window.")}</p>
          <div className="run-row">
            <a className="file-btn" href="/studio-bridge/start-bridge.bat" download>start-bridge.bat</a>
            <a className="file-btn" href="/studio-bridge/start-bridge.sh" download>start-bridge.sh</a>
            <a className="file-btn" href="/studio-bridge/bridge.mjs" download>bridge.mjs</a>
            <a className="file-btn" href="/studio-bridge/start-bridge.ps1" download>start-bridge.ps1</a>
          </div>
        </section>

        <section className="setup-step">
          <h3>3. {t(lang, "ทดสอบการเชื่อมต่อ", "Test the connection")}</h3>
          <label>
            Bridge URL
            <input
              value={prefs.url}
              onChange={(e) => onPrefs({ ...prefs, url: e.target.value })}
            />
          </label>
          <label>
            Sync Token
            <input
              value={prefs.token}
              onChange={(e) => onPrefs({ ...prefs, token: e.target.value })}
              placeholder={t(lang, "วางโทเคนจากหน้าต่าง bridge", "Paste the token from the bridge window")}
            />
          </label>
          <div className="run-row">
            <button className="primary" type="button" onClick={onTest} disabled={testing}>
              <Cable size={14} />
              {testing ? t(lang, "กำลังทดสอบ...", "Testing...") : t(lang, "ทดสอบการเชื่อมต่อ", "Test connection")}
            </button>
            <StudioStatusBadge lang={lang} connected={Boolean(health?.studioConnected)} bridgeUp={Boolean(health?.ok)} />
          </div>
          {testNote ? <p className="muted">{testNote}</p> : null}
          {isLocalApp() ? (
            <p className="muted">
              {t(
                lang,
                "ถ้ารันเว็บนี้บนเครื่องเดียวกัน ปลั๊กอินยังใช้ bridge พอร์ต 4848 เป็นหลัก",
                "When this site is running locally, the plugin still uses the bridge on port 4848.",
              )}
            </p>
          ) : null}
        </section>
      </div>
    </div>
  );
}

export function useBridgeHealth(prefs: BridgePrefs) {
  const [health, setHealth] = useState<BridgeHealth | null>(null);

  useEffect(() => {
    let stop = false;
    async function tick() {
      try {
        const next = await fetchHealth(prefs.url);
        if (!stop) setHealth(next);
      } catch {
        if (isLocalApp()) {
          const local = await localHealth();
          if (!stop) setHealth(local);
        } else if (!stop) {
          setHealth(null);
        }
      }
    }
    tick();
    const id = window.setInterval(tick, 2000);
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, [prefs.url]);

  return health;
}

export function useBridgePrefs() {
  const [prefs, setPrefs] = useState<BridgePrefs>(loadBridgePrefs);
  useEffect(() => {
    setPrefs(loadBridgePrefs());
  }, []);
  function update(next: BridgePrefs) {
    setPrefs(next);
    saveBridgePrefs(next);
  }
  return [prefs, update] as const;
}

export function ConnectGear({ onClick }: { onClick: () => void }) {
  return (
    <button className="icon-btn" type="button" onClick={onClick} aria-label="Studio connection settings" title="ตั้งค่าการเชื่อมต่อ">
      <Settings2 size={16} />
    </button>
  );
}
