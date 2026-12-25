"use client";

import { t } from "@/lib/catalog";
import type { ZeroErrorEntry } from "@/lib/zeroError";
import type { Lang } from "@/lib/types";

export default function ZeroErrorLog({ lang, entries }: { lang: Lang; entries: ZeroErrorEntry[] }) {
  return (
    <section className="zero-error-log" aria-label={t(lang, "บันทึกควบคุมคุณภาพ", "Zero-Error Audit Log")}>
      <header>
        <p className="nova-kicker">{t(lang, "ZERO-ERROR SUPERVISOR", "ZERO-ERROR SUPERVISOR")}</p>
        <h3>{t(lang, "บันทึกควบคุมคุณภาพ", "Zero-Error Audit Log")}</h3>
      </header>
      {entries.length ? (
        <ol>
          {entries.slice(0, 8).map((entry) => (
            <li key={entry.id}>
              <b>{entry.terminated}</b>
              <span>→ {entry.replacement}</span>
              <small>{entry.reason}</small>
            </li>
          ))}
        </ol>
      ) : (
        <p className="muted">{t(lang, "ยังไม่มีเอเจนต์ที่ถูกปลด ไม่มีตัวที่ผิดพลาดค้างอยู่", "No agents have been terminated. No faulty agents remain.")}</p>
      )}
    </section>
  );
}
