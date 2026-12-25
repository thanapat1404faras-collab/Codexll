"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { AGENT_META, DEPARTMENTS, providerBadge, t } from "@/lib/catalog";
import type { AgentId, Lang, NodeStatus, ProviderId } from "@/lib/types";

type Props = {
  lang: Lang;
  statuses: Record<AgentId, NodeStatus>;
  enabled: Record<AgentId, boolean>;
  providers: Record<AgentId, ProviderId>;
  selected: AgentId | null;
  onSelect: (id: AgentId) => void;
};

const STATUS_TH: Record<NodeStatus, string> = {
  idle: "ยังไม่ได้ทำ",
  running: "กำลังทำ",
  done: "เสร็จแล้ว",
  error: "มีปัญหา",
  waiting: "รอคุณ",
  skipped: "ข้าม",
};

const STATUS_EN: Record<NodeStatus, string> = {
  idle: "Idle",
  running: "Running",
  done: "Done",
  error: "Issue",
  waiting: "Waiting",
  skipped: "Skipped",
};

export default function FlowBoard({ lang, statuses, enabled, providers, selected, onSelect }: Props) {
  const board = useRef<HTMLDivElement>(null);
  const nodes = useRef<Partial<Record<AgentId, HTMLButtonElement | null>>>({});
  const [paths, setPaths] = useState<string[]>([]);

  useLayoutEffect(() => {
    const root = board.current;
    if (!root) return;
    const draw = () => {
      const box = root.getBoundingClientRect();
      const order: AgentId[] = [
        "director",
        "planner",
        "artist",
        "vfx",
        "builder",
        "sculptor",
        "animator",
        "scripter",
        "hunter",
        "playtester",
        "packager",
      ];
      const next: string[] = [];
      const vertical = box.width < 900;
      for (let i = 0; i < order.length - 1; i += 1) {
        const a = nodes.current[order[i]];
        const b = nodes.current[order[i + 1]];
        if (!a || !b) continue;
        const ar = a.getBoundingClientRect();
        const br = b.getBoundingClientRect();
        if (vertical) {
          const x1 = ar.left + ar.width / 2 - box.left;
          const y1 = ar.bottom - box.top;
          const x2 = br.left + br.width / 2 - box.left;
          const y2 = br.top - box.top;
          const my = (y1 + y2) / 2;
          next.push(`M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}`);
          continue;
        }
        const x1 = ar.right - box.left;
        const y1 = ar.top + ar.height / 2 - box.top;
        const x2 = br.left - box.left;
        const y2 = br.top + br.height / 2 - box.top;
        const mx = (x1 + x2) / 2;
        next.push(`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`);
      }
      setPaths(next);
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(root);
    window.addEventListener("resize", draw);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", draw);
    };
  }, [statuses, enabled, selected, providers]);

  return (
    <div className="flow-board" ref={board}>
      <svg className="flow-wires" aria-hidden>
        {paths.map((d, i) => (
          <path key={d + i} d={d} className={i < 3 ? "wire live" : "wire"} />
        ))}
      </svg>
      {DEPARTMENTS.map((dept) => (
        <section key={dept.id} className={`dept dept-${dept.id}`}>
          <header>
            <span>{deptLabel(dept.id, lang)}</span>
            {dept.gate ? <em className="gate">{dept.gate}</em> : null}
          </header>
          <div className="dept-nodes">
            {dept.agents.map((id) => {
              const status = !enabled[id] ? "skipped" : statuses[id];
              return (
                <button
                  key={id}
                  ref={(el) => {
                    nodes.current[id] = el;
                  }}
                  className={`node status-${status} ${selected === id ? "selected" : ""} ${enabled[id] ? "" : "off"}`}
                  onClick={() => onSelect(id)}
                  type="button"
                >
                  <strong>{lang === "th" ? AGENT_META[id].titleTh : AGENT_META[id].titleEn}</strong>
                  <span className={`node-badge badge-${providers[id]}`}>{providerBadge(providers[id])}</span>
                  <em>{roleLines(id, lang)}</em>
                  <small>{lang === "th" ? STATUS_TH[status] : STATUS_EN[status]}</small>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

function roleLines(id: AgentId, lang: Lang) {
  const text = lang === "th" ? AGENT_META[id].shortTh : AGENT_META[id].shortEn;
  if (lang !== "th") return text;
  const breaks: Partial<Record<AgentId, string>> = {
    director: "ผู้กำกับและ\nออกแบบเกม",
    planner: "วางผังและ\nโครงสร้าง",
    artist: "ออกแบบฉากและ\nโมเดล 3D",
    vfx: "เอฟเฟกต์\nและแสง",
    builder: "สร้างโครงสร้าง\nในแมพ",
    sculptor: "ปั้นโมเดล\nBlender 5.3",
    animator: "แอนิเมชั่น\nและท่าทาง",
    scripter: "เขียนสคริปต์\nระบบเกม",
    hunter: "คนเทส\nหาบัค",
    playtester: "คนทดสอบ\nการเล่น",
    packager: "คนแก้บัคและ\nแพ็กไฟล์",
  };
  return breaks[id] ?? text;
}

function deptLabel(id: string, lang: Lang) {
  const map: Record<string, [string, string]> = {
    plan: ["วางแผน", "Plan"],
    design: ["ออกแบบแมพ", "Map Design"],
    art: ["โมเดลและเอฟเฟก", "3D & VFX"],
    code: ["เขียนโค้ด Luau", "Luau Code"],
    verify: ["ตรวจสอบและส่งออก", "Verify & Export"],
  };
  const pair = map[id] ?? [id, id];
  return t(lang, pair[0], pair[1]);
}
