import type { MapEmitter, MapLight, MapPart, MapSpec, ThemeId } from "./types";

export function detectTheme(prompt: string): ThemeId {
  const p = prompt.toLowerCase();
  if (/lava|ลาวา|ดันเจี้ยน|dungeon/.test(p)) return "dungeon";
  if (
    /cyber|neon|นีออน|เมือง|รถ|vehicle|ไซเบอร์|sci-?fi|อนาคต|tycoon|rp\b/.test(p)
  ) {
    return "cyber";
  }
  if (/dungeon|บอส|ดันเจี้ยน|ไฟ|หมอก|boss|lava|ลาวา|สยอง|horror/.test(p)) {
    return "dungeon";
  }
  return "fantasy";
}

export function themeTitle(theme: ThemeId, lang: "th" | "en") {
  if (theme === "cyber") return lang === "th" ? "เมืองนีออนไซเบอร์" : "Neon Cyber City";
  if (theme === "dungeon") return lang === "th" ? "ดันเจี้ยนบอสไฟ" : "Ember Boss Dungeon";
  return lang === "th" ? "ออบบี้เกาะลอยฟ้า" : "Sky Island Obby";
}

export function themeSlug(theme: ThemeId) {
  if (theme === "cyber") return "NeonCyberCity";
  if (theme === "dungeon") return "EmberBossDungeon";
  return "SkyIslandObby";
}

function part(
  id: string,
  name: string,
  position: [number, number, number],
  size: [number, number, number],
  color: string,
  material: MapPart["material"],
  extra?: Partial<MapPart>,
): MapPart {
  return {
    id,
    name,
    shape: extra?.shape ?? "block",
    size,
    position,
    color,
    material,
    anchored: extra?.anchored ?? true,
    transparency: extra?.transparency,
    canCollide: extra?.canCollide,
    rotationY: extra?.rotationY,
  };
}

export function buildMap(theme: ThemeId, title: string): MapSpec {
  if (theme === "cyber") return cyberMap(title);
  if (theme === "dungeon") return dungeonMap(title);
  return fantasyMap(title);
}

function fantasyMap(title: string): MapSpec {
  const parts: MapPart[] = [
    part("spawn", "SpawnIsland", [0, 0, 0], [28, 3, 28], "#6fbf73", "Grass"),
    part("spawnPad", "SpawnPad", [0, 2, 0], [8, 0.6, 8], "#f4e7b2", "SmoothPlastic"),
    part("crystal", "SpawnCrystal", [0, 6, 0], [2.2, 6, 2.2], "#9b7bff", "Neon", {
      shape: "ball",
      canCollide: false,
    }),
  ];

  const hops: [number, number, number][] = [
    [16, 3, 4],
    [26, 5, -6],
    [36, 7, 6],
    [48, 6, -2],
    [58, 8, 8],
    [70, 10, 0],
  ];
  hops.forEach((pos, i) => {
    parts.push(
      part(`hop${i}`, `SkyPad_${i + 1}`, pos, [8, 1.4, 8], i % 2 ? "#7ad0c8" : "#8fb7ff", "SmoothPlastic"),
    );
    parts.push(
      part(
        `glow${i}`,
        `PadGlow_${i + 1}`,
        [pos[0], pos[1] + 1.1, pos[2]],
        [6.4, 0.2, 6.4],
        "#d7b6ff",
        "Neon",
        { canCollide: false, transparency: 0.25 },
      ),
    );
  });

  parts.push(
    part("bridge", "CrystalBridge", [42, 6.4, 2], [18, 0.6, 3.2], "#c9b6ff", "Glass", {
      transparency: 0.35,
    }),
    part("check", "CheckpointIsle", [82, 11, 0], [16, 2.4, 16], "#5aa36a", "Grass"),
    part("checkPad", "Checkpoint", [82, 12.4, 0], [6, 0.5, 6], "#ffe08a", "Neon"),
    part("finish", "FinishIsle", [108, 14, 0], [22, 3, 22], "#4f9d6a", "Grass"),
    part("gateL", "FinishPillarL", [102, 19, -6], [2, 10, 2], "#f0d48a", "Neon"),
    part("gateR", "FinishPillarR", [102, 19, 6], [2, 10, 2], "#f0d48a", "Neon"),
    part("beam", "FinishBeam", [102, 24, 0], [2, 1.2, 14], "#fff1b8", "Neon", { canCollide: false }),
    part("cloud1", "Cloud_A", [20, -6, 18], [22, 3, 14], "#e8eefc", "SmoothPlastic", {
      canCollide: false,
      transparency: 0.2,
    }),
    part("cloud2", "Cloud_B", [64, -4, -20], [26, 3, 16], "#dfe7fb", "SmoothPlastic", {
      canCollide: false,
      transparency: 0.25,
    }),
    part("garden", "GardenIsle", [18, 2, 22], [14, 2, 14], "#5aa36a", "Grass"),
    part("lookout", "LookoutDeck", [70, 12, -18], [12, 1.2, 12], "#8fb7ff", "SmoothPlastic"),
    part("cave", "CaveMouth", [-18, 3, -16], [10, 6, 4], "#6d7a88", "Slate"),
    part("shrine", "SkyShrine", [108, 16, 16], [6, 4, 6], "#c9b6ff", "Neon", { canCollide: false }),
  );

  const lights: MapLight[] = [
    { name: "SpawnMagic", position: [0, 8, 0], color: "#b794ff", brightness: 3, range: 28 },
    { name: "PathLight", position: [48, 10, 0], color: "#8ad7ff", brightness: 2.2, range: 24 },
    { name: "FinishLight", position: [108, 20, 0], color: "#ffe29a", brightness: 3.4, range: 30 },
  ];
  const emitters: MapEmitter[] = [
    { name: "SpawnSparkles", position: [0, 4, 0], color: "#d7b6ff", rate: 18, kind: "sparkle" },
    { name: "PathMotes", position: [48, 9, 0], color: "#9be7ff", rate: 12, kind: "sparkle" },
    { name: "FinishAura", position: [108, 16, 0], color: "#ffe9a8", rate: 22, kind: "sparkle" },
  ];

  return {
    name: title || "SkyIslandObby",
    theme: "fantasy",
    ambient: "#8ea0d8",
    fog: "#1a1630",
    clockTime: 17.2,
    parts,
    lights,
    emitters,
  };
}

function cyberMap(title: string): MapSpec {
  const parts: MapPart[] = [
    part("ground", "CityGround", [0, 0, 0], [140, 2, 90], "#2a3548", "Concrete"),
    part("road", "MainRoad", [0, 1.1, 0], [140, 0.3, 16], "#3d4a63", "SmoothPlastic"),
    part("spawn", "SpawnPlaza", [-52, 1.4, 0], [16, 0.6, 16], "#3de0d0", "Neon"),
  ];

  const towers: [number, number, number, number][] = [
    [-40, 10, -28, 18],
    [-18, 14, -30, 26],
    [8, 12, -26, 22],
    [32, 16, -32, 30],
    [54, 11, -24, 20],
    [-36, 9, 28, 16],
    [-8, 13, 30, 24],
    [22, 15, 27, 28],
    [48, 10, 26, 18],
  ];
  towers.forEach((t, i) => {
    parts.push(part(`b${i}`, `Tower_${i + 1}`, [t[0], t[1], t[2]], [12, t[1] * 2, 12], "#31415c", "Metal"));
    parts.push(
      part(
        `n${i}`,
        `NeonSign_${i + 1}`,
        [t[0], t[1] + 4, t[2] + (t[2] > 0 ? -6.2 : 6.2)],
        [8, 2.2, 0.4],
        i % 2 ? "#ff4fd8" : "#3de0ff",
        "Neon",
        { canCollide: false },
      ),
    );
  });

  for (let i = 0; i < 6; i += 1) {
    parts.push(
      part(`car${i}`, `ParkedCar_${i + 1}`, [-30 + i * 14, 2.2, 12], [6, 2, 3], i % 2 ? "#ff5d6c" : "#4d8dff", "Metal", {
        anchored: false,
      }),
    );
  }

  parts.push(
    part("ramp", "HighwayRamp", [60, 4, 0], [18, 1, 10], "#3a4458", "Concrete"),
    part("finish", "GaragePad", [68, 1.5, -18], [14, 0.6, 14], "#ffe08a", "Neon"),
    part("alley", "NeonAlley", [-8, 1.2, 22], [18, 0.4, 8], "#243044", "Concrete"),
    part("roof", "RooftopDeck", [22, 28, 27], [10, 0.8, 10], "#3d4a63", "Metal"),
    part("depot", "SupplyDepot", [48, 2, -8], [12, 4, 10], "#31415c", "Metal"),
    part("billboard", "SkyBillboard", [8, 22, -26], [14, 6, 0.6], "#3de0ff", "Neon", { canCollide: false }),
  );

  return {
    name: title || "NeonCyberCity",
    theme: "cyber",
    ambient: "#6d7ea8",
    fog: "#0b1220",
    clockTime: 0,
    parts,
    lights: [
      { name: "StreetA", position: [-20, 8, 0], color: "#3de0ff", brightness: 2.4, range: 26 },
      { name: "StreetB", position: [24, 8, 0], color: "#ff4fd8", brightness: 2.4, range: 26 },
      { name: "Plaza", position: [-52, 6, 0], color: "#7dffe8", brightness: 3, range: 22 },
    ],
    emitters: [
      { name: "HoloMotes", position: [-52, 4, 0], color: "#3de0ff", rate: 16, kind: "neon" },
      { name: "SignGlow", position: [8, 16, -20], color: "#ff4fd8", rate: 10, kind: "neon" },
    ],
  };
}

function dungeonMap(title: string): MapSpec {
  const parts: MapPart[] = [
    part("floor", "DungeonFloor", [0, 0, 0], [90, 2, 70], "#2a211c", "Basalt"),
    part("spawn", "SpawnAltar", [-32, 1.4, 0], [10, 0.6, 10], "#c9844a", "Slate"),
    part("wallN", "WallNorth", [0, 8, -35], [90, 16, 2], "#3a2d28", "Slate"),
    part("wallS", "WallSouth", [0, 8, 35], [90, 16, 2], "#3a2d28", "Slate"),
    part("wallW", "WallWest", [-45, 8, 0], [2, 16, 70], "#3a2d28", "Slate"),
    part("wallE", "WallEast", [45, 8, 0], [2, 16, 70], "#3a2d28", "Slate"),
    part("lava", "LavaPool", [8, 1.05, 0], [28, 0.8, 18], "#ff5a1f", "Neon", { canCollide: false }),
    part("bridge", "BoneBridge", [8, 2.2, 0], [30, 0.8, 5], "#6b5344", "Wood"),
    part("boss", "BossDais", [30, 2, 0], [16, 2, 16], "#4a2a22", "Basalt"),
    part("core", "BossCore", [30, 6, 0], [3, 6, 3], "#ff7a32", "Neon", { shape: "ball", canCollide: false }),
  ];

  for (let i = 0; i < 6; i += 1) {
    const x = -24 + (i % 3) * 16;
    const z = i < 3 ? -18 : 18;
    parts.push(part(`pil${i}`, `Pillar_${i + 1}`, [x, 7, z], [3, 12, 3], "#4a3a32", "Slate", { shape: "block" }));
    parts.push(
      part(`torch${i}`, `Torch_${i + 1}`, [x, 12, z], [1, 1.4, 1], "#ff9a3c", "Neon", { canCollide: false }),
    );
  }

  parts.push(
    part("crypt", "SideCrypt", [-28, 2, 22], [12, 4, 10], "#3a2d28", "Slate"),
    part("armory", "ArmoryNook", [22, 2, -22], [10, 4, 8], "#4a3a32", "Basalt"),
    part("exit", "ExitGate", [40, 4, 0], [2, 8, 10], "#c9844a", "Slate"),
    part("brazier", "BossBrazier", [30, 3.4, 8], [2, 2.4, 2], "#ff7a32", "Neon", { canCollide: false }),
  );

  return {
    name: title || "EmberBossDungeon",
    theme: "dungeon",
    ambient: "#3a2218",
    fog: "#140c0a",
    clockTime: 18.4,
    parts,
    lights: [
      { name: "LavaGlow", position: [8, 4, 0], color: "#ff6a2a", brightness: 4, range: 32 },
      { name: "BossGlow", position: [30, 8, 0], color: "#ffb15a", brightness: 3.2, range: 24 },
      { name: "SpawnTorch", position: [-32, 6, 0], color: "#ff9a4a", brightness: 2, range: 18 },
    ],
    emitters: [
      { name: "LavaFire", position: [8, 2, 0], color: "#ff6a2a", rate: 28, kind: "fire" },
      { name: "HallFog", position: [0, 3, 0], color: "#8a7060", rate: 8, kind: "fog" },
      { name: "BossEmbers", position: [30, 5, 0], color: "#ffb15a", rate: 20, kind: "fire" },
    ],
  };
}
