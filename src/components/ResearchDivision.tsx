"use client";

import { useEffect, useRef, useState } from "react";
import { t } from "@/lib/catalog";
import { safeHttpUrl } from "@/lib/novaSearchShared";
import { callResearchAi, type ResearchResult } from "@/lib/researchClient";
import type { ZeroErrorEntry } from "@/lib/zeroError";
import type { AppSettings, Lang } from "@/lib/types";
import ZeroErrorLog from "./ZeroErrorLog";

export default function ResearchDivision({
  lang,
  settings,
  seedQuery,
  onAudit,
  onActivity,
}: {
  lang: Lang;
  settings: AppSettings;
  seedQuery?: string;
  onAudit: (entries: ZeroErrorEntry[]) => void;
  onActivity?: (event: { action: string; result: string; busy?: boolean }) => void;
}) {
  const [query, setQuery] = useState(seedQuery || "");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ResearchResult | null>(null);
  const runSearchRef = useRef<(next?: string) => Promise<void>>(async () => undefined);

  useEffect(() => {
    if (seedQuery) setQuery(seedQuery);
  }, [seedQuery]);

  async function runSearch(next = query) {
    const clean = next.replace(/\s+/g, " ").trim();
    if (!clean || busy) return;
    setBusy(true);
    onActivity?.({ action: clean, result: "working", busy: true });
    try {
      const data = await callResearchAi({
        query: clean,
        lang,
        searchKeys: settings.demoForced
          ? { googleCseKey: "", googleCseCx: "", serperKey: "" }
          : {
              googleCseKey: settings.googleCseKey || "",
              googleCseCx: settings.googleCseCx || "",
              serperKey: settings.serperKey || "",
            },
      });
      setResult(data);
      if (data.audit.length) onAudit(data.audit);
      onActivity?.({ action: clean, result: data.reply.slice(0, 160), busy: false });
    } finally {
      setBusy(false);
    }
  }

  runSearchRef.current = runSearch;

  useEffect(() => {
    if (!seedQuery) return;
    void runSearchRef.current(seedQuery);
  }, [seedQuery]);

  return (
    <div className="research-panel">
      <header className="apps-toolbar">
        <div>
          <p className="nova-kicker">{t(lang, "DEEP SEARCH DIVISION", "DEEP SEARCH DIVISION")}</p>
          <h2>{t(lang, "แผนก AI ค้นหาข้อมูล", "Deep Search & Research Division")}</h2>
          <p>{t(lang, "GPT 6.3 Astra + Grok + ค้นเว็บสด ตรวจแหล่ง และสรุปคำตอบสั้นเป็นภาษาไทย", "GPT 6.3 Astra + Grok + live web search, source checks, and concise executive answers.")}</p>
        </div>
      </header>

      <form
        className="research-compose"
        onSubmit={(e) => {
          e.preventDefault();
          void runSearch();
        }}
      >
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t(lang, "ค้นหาข้อมูล เปรียบเทียบ หรือตรวจข้อเท็จจริง", "Search, compare, or fact-check")}
        />
        <button className="primary-export" type="submit" disabled={busy || !query.trim()}>
          {busy ? t(lang, "กำลังค้น", "Searching") : t(lang, "ค้นหา", "Search")}
        </button>
      </form>

      {result ? (
        <div className="research-result">
          <p className="research-answer">{result.reply}</p>
          <div className="research-breakdown">
            <b>{t(lang, "คำค้นที่แตกออก", "Query breakdown")}</b>
            <ul>
              {result.breakdown.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
          <div className="research-sources">
            {result.sources.map((source) => {
              const href = safeHttpUrl(source.url);
              if (!href) return null;
              return (
              <a key={href} className="research-source-card" href={href} target="_blank" rel="noopener noreferrer">
                <b>{source.title}</b>
                <span>{source.snippet || href}</span>
              </a>
              );
            })}
            {safeHttpUrl(result.googleSearchUrl) ? (
              <a className="research-source-card" href={safeHttpUrl(result.googleSearchUrl)} target="_blank" rel="noopener noreferrer">
                <b>{t(lang, "ค้นต่อใน Google", "Search Google")}</b>
                <span>{result.query}</span>
              </a>
            ) : null}
          </div>
          {result.brainsUsed.length ? (
            <p className="muted">{t(lang, "สมองที่ใช้", "Brains used")}: {result.brainsUsed.join(" + ")}</p>
          ) : null}
          <ZeroErrorLog lang={lang} entries={result.audit} />
        </div>
      ) : null}
    </div>
  );
}
