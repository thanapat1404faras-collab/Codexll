export type DivisionId = "map" | "nova" | "research" | "apps" | "sheet";

export type DivisionCard = {
  id: DivisionId;
  nameTh: string;
  nameEn: string;
  leadTh: string;
  leadEn: string;
  dutyTh: string;
  dutyEn: string;
  speedTh: string;
  speedEn: string;
};

export const DIVISIONS: DivisionCard[] = [
  {
    id: "map",
    nameTh: "แผนกสร้างเกม",
    nameEn: "Game Forge Division",
    leadTh: "Grok + GPT 6.3 Astra",
    leadEn: "Grok + GPT 6.3 Astra",
    dutyTh: "สร้างเกมและแมพ Roblox Studio ทั้งไฟล์ แนวทาง และทีมผลิต",
    dutyEn: "Builds Roblox Studio games and maps from files, direction, and the production team.",
    speedTh: "งานผลิตหลายขั้น",
    speedEn: "Multi-stage production",
  },
  {
    id: "nova",
    nameTh: "แผนก AI พูดคุย",
    nameEn: "NOVA Companion Division",
    leadTh: "NOVA",
    leadEn: "NOVA",
    dutyTh: "คุยเล่น ปรึกษา และสั่งงานด้วยเสียงแบบเป็นธรรมชาติ",
    dutyEn: "Casual talk, advice, and voice commands.",
    speedTh: "ตอบสั้นทันที",
    speedEn: "Short instant replies",
  },
  {
    id: "research",
    nameTh: "แผนก AI ค้นหาข้อมูล",
    nameEn: "Deep Search Division",
    leadTh: "GPT 6.3 Astra + Grok",
    leadEn: "GPT 6.3 Astra + Grok",
    dutyTh: "ค้นเว็บลึก ตรวจแหล่ง และสรุปคำตอบผู้บริหาร",
    dutyEn: "Deep web research, source checks, and concise executive answers.",
    speedTh: "ค้นสดพร้อมแหล่ง",
    speedEn: "Live search with sources",
  },
  {
    id: "apps",
    nameTh: "แผนกแอปในเครื่อง",
    nameEn: "Local Apps Launcher",
    leadTh: "ตัวเปิดแอปในเครื่อง",
    leadEn: "Local Apps Launcher",
    dutyTh: "เปิดแอปในเครื่อง 9 ตัว และดูสถานะเครื่องกับเครือข่าย",
    dutyEn: "Nine local app launchers plus live device and network status.",
    speedTh: "เปิดแอปทันที",
    speedEn: "Instant local launch",
  },
];

export const FORGE_UNITS = [
  { id: "planner", titleTh: "วางผังและสถาปัตยกรรม", titleEn: "Layout / Architecture Planner" },
  { id: "sculptor", titleTh: "ปั้นโมเดล Blender 5.3", titleEn: "Blender 5.3 3D Sculptor" },
  { id: "vfx", titleTh: "แสงและเอฟเฟกต์", titleEn: "VFX & Lighting Specialist" },
  { id: "animator", titleTh: "แอนิเมชันและท่าทาง", titleEn: "Character Animation / Pose Lead" },
  { id: "scripter", titleTh: "วิศวกรระบบ Luau", titleEn: "Luau Systems Engineer" },
  { id: "hunter", titleTh: "นักล่าบัคและทดสอบเล่น", titleEn: "Bug Hunter / Playtester" },
  { id: "packager", titleTh: "คนแก้บัค", titleEn: "Bug Fixer" },
] as const;
