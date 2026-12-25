"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { t } from "@/lib/catalog";
import {
  filterLocalApps,
  launchLocalApp,
  loadHiddenApps,
  LOCAL_APP_CATEGORIES,
  saveHiddenApps,
  type LocalApp,
} from "@/lib/localApps";
import PcLinkPanel from "./PcLinkPanel";
import type { Lang } from "@/lib/types";

export default function LocalAppsZone({ lang }: { lang: Lang }) {
  const [query, setQuery] = useState("");
  const [hidden, setHidden] = useState<string[]>([]);
  const [customize, setCustomize] = useState(false);
  const [status, setStatus] = useState("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setHidden(loadHiddenApps());
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    saveHiddenApps(hidden);
  }, [hidden, ready]);

  const visible = useMemo(() => filterLocalApps(query, hidden, customize), [query, hidden, customize]);

  function toggleHidden(id: string) {
    setHidden((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  function openApp(app: LocalApp) {
    const launched = launchLocalApp(app.protocol);
    setStatus(
      launched
        ? t(
            lang,
            `กำลังเปิด ${app.name} ผ่าน ${app.protocol} ถ้าเบราว์เซอร์ถาม ให้กดอนุญาต`,
            `Opening ${app.name} via ${app.protocol}. Allow the browser prompt if it appears.`,
          )
        : t(lang, `เปิด ${app.name} ไม่สำเร็จ`, `Could not open ${app.name}`),
    );
  }

  return (
    <section className="apps-zone" aria-label={t(lang, "แผนกแอปและคอมพิวเตอร์", "Workstation Division")}>
      <header className="apps-toolbar">
        <div>
          <p className="nova-kicker">{t(lang, "WORKSTATION DIVISION", "WORKSTATION DIVISION")}</p>
          <h2>{t(lang, "แผนกแอปและคอมพิวเตอร์", "Workstation & PC Link Division")}</h2>
          <p>{t(lang, "แอปในเครื่อง 9 ตัวบน KAIZEN, NOVA PC Link และการควบคุมเปิดปิดจากระยะไกล", "Nine verified local apps on KAIZEN, NOVA PC Link, and remote open/close controls.")}</p>
        </div>
        <div className="apps-toolbar-actions">
          <label className="apps-search">
            <span className="sr-only">{t(lang, "ค้นหาแอป", "Search apps")}</span>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t(lang, "ค้นหาแอปหรือหมวด", "Search apps")}
            />
          </label>
          <button type="button" className={`pill ${customize ? "on" : ""}`} onClick={() => setCustomize((value) => !value)}>
            {customize ? t(lang, "เสร็จสิ้นการปรับแต่ง", "Done customizing") : t(lang, "ปรับแต่งการแสดงผล", "Customize")}
          </button>
        </div>
      </header>

      <PcLinkPanel lang={lang} />

      {LOCAL_APP_CATEGORIES.map((category) => {
        const apps = visible.filter((app) => app.category === category.id);
        if (!apps.length) return null;
        return (
          <section key={category.id} className="apps-group">
            <h3>{lang === "th" ? category.titleTh : category.titleEn}</h3>
            <div className="apps-grid">
              {apps.map((app) => {
                const isHidden = hidden.includes(app.id);
                return (
                  <article key={app.id} className={`app-card ${isHidden ? "dim" : ""}`}>
                    <div className="app-card-top">
                      <span className="app-icon">{appIcon(app.id)}</span>
                      {customize ? (
                        <label className="app-hide">
                          <input type="checkbox" checked={!isHidden} onChange={() => toggleHidden(app.id)} />
                          {isHidden ? t(lang, "ซ่อนอยู่", "Hidden") : t(lang, "แสดง", "Shown")}
                        </label>
                      ) : null}
                    </div>
                    <strong>{app.name}</strong>
                    <p>{lang === "th" ? app.descriptionTh : app.descriptionEn}</p>
                    <button type="button" className="primary-export app-launch" onClick={() => openApp(app)}>
                      {t(lang, "เปิดแอป", "Open app")}
                    </button>
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}

      {!visible.length ? <p className="muted">{t(lang, "ไม่พบแอปที่ตรงกับคำค้น", "No apps match that search.")}</p> : null}
      {status ? <p className="apps-status" role="status">{status}</p> : null}
    </section>
  );
}

function appIcon(id: string): ReactNode {
  switch (id) {
    case "roblox-studio":
      return (
        <svg viewBox="0 0 48 48" aria-hidden>
          <rect x="8" y="10" width="32" height="28" rx="6" fill="#12303a" stroke="#55E6FF" />
          <path d="M16 30V18h8.5c3.2 0 5.2 1.8 5.2 4.5S27.6 27 24.4 27H20v3h-4Zm4-6.2h3.8c1.2 0 1.9-.6 1.9-1.6s-.7-1.6-1.9-1.6H20v3.2Z" fill="#9AF4FF" />
          <circle cx="34" cy="16" r="3" fill="#C084FF" />
        </svg>
      );
    case "vscode":
      return (
        <svg viewBox="0 0 48 48" aria-hidden>
          <path d="M30 8 14 20.5 8 16.2v15.6L14 27.5 30 40l10-4.2V12.2L30 8Z" fill="#1b3f78" stroke="#7C8CFF" />
          <path d="M30 14.5v19L18.8 24 30 14.5Z" fill="#55E6FF" />
        </svg>
      );
    case "antigravity-ide":
      return (
        <svg viewBox="0 0 48 48" aria-hidden>
          <circle cx="24" cy="24" r="15" stroke="#C084FF" strokeWidth="1.6" fill="#16122a" />
          <path d="M24 11v26M13 24h22" stroke="#55E6FF" strokeWidth="1.4" />
          <circle cx="24" cy="24" r="4" fill="#9AF4FF" />
        </svg>
      );
    case "grok-bot":
      return (
        <svg viewBox="0 0 48 48" aria-hidden>
          <rect x="10" y="12" width="28" height="24" rx="10" fill="#102028" stroke="#55E6FF" />
          <circle cx="19" cy="24" r="2.4" fill="#9AF4FF" />
          <circle cx="29" cy="24" r="2.4" fill="#9AF4FF" />
          <path d="M18 30c2.2 2 9.8 2 12 0" stroke="#C084FF" strokeWidth="1.6" fill="none" />
        </svg>
      );
    case "discord":
      return (
        <svg viewBox="0 0 48 48" aria-hidden>
          <path d="M16 14c5-2 11-2 16 0l3 4c2 5 2 10 0 15l-4 2-2-3H19l-2 3-4-2c-2-5-2-10 0-15l3-4Z" fill="#2a3170" stroke="#7C8CFF" />
          <circle cx="20" cy="25" r="2.2" fill="#9AF4FF" />
          <circle cx="28" cy="25" r="2.2" fill="#9AF4FF" />
        </svg>
      );
    case "line":
      return (
        <svg viewBox="0 0 48 48" aria-hidden>
          <rect x="8" y="10" width="32" height="24" rx="12" fill="#123528" stroke="#55E6FF" />
          <path d="M18 34c2-3 4-4 6-4" stroke="#55E6FF" strokeWidth="1.6" />
          <circle cx="18" cy="22" r="1.8" fill="#9AF4FF" />
          <circle cx="24" cy="22" r="1.8" fill="#9AF4FF" />
          <circle cx="30" cy="22" r="1.8" fill="#9AF4FF" />
        </svg>
      );
    case "tiktok-live-studio":
      return (
        <svg viewBox="0 0 48 48" aria-hidden>
          <rect x="9" y="12" width="30" height="24" rx="6" fill="#1a1228" stroke="#C084FF" />
          <path d="M21 18v12l10-6-10-6Z" fill="#55E6FF" />
          <circle cx="34" cy="16" r="3" fill="#ff5d8f" />
        </svg>
      );
    case "roblox-player":
      return (
        <svg viewBox="0 0 48 48" aria-hidden>
          <rect x="11" y="11" width="26" height="26" rx="5" transform="rotate(12 24 24)" fill="#1a2744" stroke="#7C8CFF" />
          <rect x="20" y="20" width="8" height="8" rx="1.5" fill="#55E6FF" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 48 48" aria-hidden>
          <circle cx="24" cy="24" r="14" fill="#12202c" stroke="#55E6FF" />
          <circle cx="24" cy="24" r="6" fill="#7C8CFF" />
          <circle cx="31" cy="17" r="3" fill="#C084FF" />
        </svg>
      );
  }
}
