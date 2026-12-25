"use client";

import { useState } from "react";
import { t } from "@/lib/catalog";
import { DIVISIONS, type DivisionId } from "@/lib/enterprise";
import type { Lang } from "@/lib/types";

export default function EnterpriseOrgChart({
  lang,
  active,
  onOpen,
}: {
  lang: Lang;
  active: DivisionId;
  onOpen: (id: DivisionId) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className="org-chart" aria-label={t(lang, "ผังองค์กรบริษัท AI", "Enterprise Org Chart")}>
      <header>
        <div>
          <p className="nova-kicker">{t(lang, "AETHERFORGE ENTERPRISE", "AETHERFORGE ENTERPRISE")}</p>
          <h2>{t(lang, "ผังองค์กรบริษัท AI", "Enterprise Org Chart")}</h2>
        </div>
        <button type="button" className="pill" onClick={() => setOpen((value) => !value)}>
          {open ? t(lang, "ย่อผังองค์กร", "Collapse") : t(lang, "เปิดผังองค์กร", "Expand")}
        </button>
      </header>
      {open ? (
        <div className="org-grid">
          {DIVISIONS.map((division) => (
            <button
              key={division.id}
              type="button"
              className={`org-card ${active === division.id ? "on" : ""}`}
              onClick={() => onOpen(division.id)}
            >
              <b>{lang === "th" ? division.nameTh : division.nameEn}</b>
              <span>{t(lang, "หัวหน้า", "Lead")}: {lang === "th" ? division.leadTh : division.leadEn}</span>
              <span>{lang === "th" ? division.dutyTh : division.dutyEn}</span>
              <em className="astra-badge">{t(lang, "GPT 6.3 Astra ร่วมงาน", "GPT 6.3 Astra co-pilot")}</em>
              <small>
                {lang === "th" ? division.speedTh : division.speedEn}
                {" · "}
                {t(lang, "สถานะปกติ", "Healthy")}
              </small>
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
