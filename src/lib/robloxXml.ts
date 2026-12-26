import type { ArtifactBundle, LuauScript, MapPart, MapSpec } from "./types";

export type MapKind = "place" | "model";

export type MapTreeNode = {
  name: string;
  className: string;
  children: MapTreeNode[];
};

export type ParsedRobloxMap = {
  kind: MapKind;
  xml: string;
  counts: {
    models: number;
    scripts: number;
    effects: number;
    parts: number;
  };
  tree: {
    Workspace: MapTreeNode[];
    Lighting: MapTreeNode[];
    ServerScriptService: MapTreeNode[];
    ReplicatedStorage: MapTreeNode[];
  };
  summary: Record<string, unknown>;
};

const EFFECT_CLASSES = new Set([
  "ParticleEmitter",
  "Beam",
  "Trail",
  "PointLight",
  "SpotLight",
  "SurfaceLight",
  "Atmosphere",
  "BloomEffect",
  "Sky",
  "ColorCorrectionEffect",
  "SunRaysEffect",
]);

const SCRIPT_CLASSES = new Set(["Script", "LocalScript", "ModuleScript"]);
const PART_CLASSES = new Set(["Part", "MeshPart", "WedgePart", "UnionOperation", "CornerWedgePart", "TrussPart"]);

const MATERIALS: Record<MapPart["material"], number> = {
  SmoothPlastic: 272,
  Neon: 288,
  Slate: 800,
  Grass: 1280,
  Metal: 1088,
  Glass: 1568,
  Wood: 512,
  Concrete: 816,
  Basalt: 788,
};

export function isBinaryRobloxFile(name: string, bytes?: Uint8Array) {
  const lower = name.toLowerCase();
  if (lower.endsWith(".rbxl") || lower.endsWith(".rbxm")) return true;
  if (!bytes || bytes.length < 8) return false;
  const head = String.fromCharCode(...bytes.slice(0, 8));
  return head.startsWith("<roblox!");
}

export function parseRobloxXml(xml: string, fileName = "map.rbxlx"): ParsedRobloxMap {
  const trimmed = xml.trim();
  if (!trimmed.includes("<roblox") || trimmed.startsWith("<roblox!")) {
    throw new Error("not_xml_map");
  }
  const roots = readItems(trimmed);
  const kind: MapKind = roots.some((item) => item.className === "Workspace") ? "place" : "model";
  const counts = { models: 0, scripts: 0, effects: 0, parts: 0 };
  walk(roots, (item) => {
    if (item.className === "Model") counts.models += 1;
    if (SCRIPT_CLASSES.has(item.className)) counts.scripts += 1;
    if (EFFECT_CLASSES.has(item.className)) counts.effects += 1;
    if (PART_CLASSES.has(item.className)) counts.parts += 1;
  });

  const tree = {
    Workspace: kind === "place" ? serviceChildren(roots, "Workspace") : roots.slice(0, 24).map(toTree),
    Lighting: serviceChildren(roots, "Lighting"),
    ServerScriptService: serviceChildren(roots, "ServerScriptService"),
    ReplicatedStorage: serviceChildren(roots, "ReplicatedStorage"),
  };

  const summary = {
    fileName,
    kind,
    counts,
    workspace: namesOf(tree.Workspace),
    lighting: namesOf(tree.Lighting),
    scripts: collectNames(roots, SCRIPT_CLASSES).slice(0, 16),
    zones: namesOf(tree.Workspace).slice(0, 12),
  };

  return { kind, xml: trimmed, counts, tree, summary };
}

export function mergeGeneratedIntoMap(xml: string, artifacts: ArtifactBundle): string {
  const parsed = parseRobloxXml(xml);
  let nextRef = 0;
  const used = new Set(xml.match(/referent="[^"]+"/g) ?? []);
  const ref = () => {
    let id = "";
    do {
      id = `AIREF${nextRef++}`;
    } while (used.has(`referent="${id}"`));
    used.add(`referent="${id}"`);
    return id;
  };

  const mapFolder = folderXml("AI_Generated_Map", artifacts.map.parts.map((part) => partXml(part, ref())), ref);
  const vfxFolder = folderXml(
    "AI_VFX",
    [
      ...artifacts.map.lights.map((light) => lightXml(light, ref)),
      ...artifacts.map.emitters.map((emitter) => emitterXml(emitter, ref)),
    ],
    ref,
  );
  const lightingBits = lightingXml(artifacts, ref, !parsed.xml.includes('class="Sky"'));
  const animationScripts = artifacts.scripts.filter((script) => script.parent === "AI_Animations");
  const gameplayScripts = artifacts.scripts.filter((script) => script.parent !== "AI_Animations");
  const serverScripts = gameplayScripts.filter((script) => script.className !== "ModuleScript" && script.className !== "LocalScript");
  const moduleScripts = gameplayScripts.filter((script) => script.className === "ModuleScript");
  const localScripts = gameplayScripts.filter((script) => script.className === "LocalScript");
  const serverFolder = folderXml(
    "AI_Scripts",
    [
      ...serverScripts.map((script) => scriptXml(script, ref())),
      ...(artifacts.vfxScript.trim() ? [scriptXml(
        {
          name: "AtmosphereFX",
          className: "Script",
          parent: "ServerScriptService",
          source: artifacts.vfxScript,
        },
        ref(),
      )] : []),
    ],
    ref,
  );
  const localFolder = folderXml(
    "StarterPlayerScripts",
    localScripts.map((script) => scriptXml(script, ref())),
    ref,
  );
  const moduleFolder = folderXml(
    "AI_Scripts",
    moduleScripts.map((script) => scriptXml(script, ref())),
    ref,
  );
  const animationFolder = folderXml(
    "AI_Animations",
    animationScripts.map((script) => scriptXml(script, ref())),
    ref,
  );
  const blenderFolder = folderXml(
    "AI_Blender_Models",
    (artifacts.blenderPlaceholders ?? []).map((part) => partXml(part, ref())),
    ref,
  );

  if (parsed.kind === "place") {
    let next = xml;
    next = insertIntoService(next, "Workspace", mapFolder + vfxFolder + animationFolder + blenderFolder);
    next = insertIntoService(next, "Lighting", lightingBits);
    next = insertIntoService(next, "ServerScriptService", serverFolder);
    next = insertIntoService(next, "ReplicatedStorage", moduleFolder);
    next = insertIntoStarterPlayerScripts(next, localFolder);
    return next;
  }

  return insertIntoFirstItem(xml, mapFolder + vfxFolder + animationFolder + blenderFolder + lightingBits + serverFolder + moduleFolder + localFolder);
}

type ItemNode = {
  className: string;
  name: string;
  children: ItemNode[];
};

function readItems(xml: string): ItemNode[] {
  const roots: ItemNode[] = [];
  const stack: ItemNode[] = [];
  let i = 0;
  while (i < xml.length) {
    if (xml.startsWith("<![CDATA[", i)) {
      const end = xml.indexOf("]]>", i + 9);
      i = end < 0 ? xml.length : end + 3;
      continue;
    }
    if (xml.startsWith("<!--", i)) {
      const end = xml.indexOf("-->", i + 4);
      i = end < 0 ? xml.length : end + 3;
      continue;
    }
    if (xml.startsWith("<Item ", i) || xml.startsWith("<Item>", i)) {
      const tagEnd = xml.indexOf(">", i);
      const tag = xml.slice(i, tagEnd + 1);
      const className = /class="([^"]+)"/.exec(tag)?.[1] || "Item";
      const node: ItemNode = { className, name: className, children: [] };
      if (stack.length) stack[stack.length - 1].children.push(node);
      else roots.push(node);
      if (!tag.endsWith("/>")) stack.push(node);
      i = tagEnd + 1;
      continue;
    }
    if (xml.startsWith("<string name=\"Name\">", i) && stack.length && stack[stack.length - 1].children.length === 0) {
      const parsedName = readXmlName(xml, i + 20);
      if (parsedName) {
        stack[stack.length - 1].name = parsedName.name;
        i = parsedName.end;
        continue;
      }
    }
    if (xml.startsWith("</Item>", i)) {
      stack.pop();
      i += 7;
      continue;
    }
    i += 1;
  }
  return roots;
}

function readXmlName(xml: string, from: number) {
  let start = from;
  while (start < xml.length && /\s/.test(xml[start])) start += 1;
  if (xml.startsWith("<![CDATA[", start)) {
    const end = xml.indexOf("]]>", start + 9);
    if (end < 0) return null;
    const close = xml.indexOf("</string>", end);
    return { name: decodeXml(xml.slice(start + 9, end)).trim(), end: close > 0 ? close + 9 : end + 3 };
  }
  const end = xml.indexOf("</string>", start);
  if (end < 0) return null;
  const raw = xml.slice(start, end).trim();
  const cdata = /^<!\[CDATA\[([\s\S]*)\]\]>$/.exec(raw);
  return { name: decodeXml(cdata ? cdata[1] : raw).trim(), end: end + 9 };
}

function decodeXml(value: string) {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

function walk(nodes: ItemNode[], visit: (node: ItemNode) => void) {
  for (const node of nodes) {
    visit(node);
    walk(node.children, visit);
  }
}

function serviceChildren(roots: ItemNode[], className: string): MapTreeNode[] {
  const service = roots.find((item) => item.className === className);
  if (!service) return [];
  return service.children.slice(0, 24).map(toTree);
}

function toTree(node: ItemNode): MapTreeNode {
  return {
    name: node.name,
    className: node.className,
    children: node.children.slice(0, 8).map(toTree),
  };
}

function namesOf(nodes: MapTreeNode[]) {
  return nodes.map((node) => node.name).slice(0, 16);
}

function collectNames(nodes: ItemNode[], classes: Set<string>) {
  const names: string[] = [];
  walk(nodes, (node) => {
    if (classes.has(node.className)) names.push(node.name);
  });
  return names;
}

function insertIntoService(xml: string, className: string, addition: string) {
  const open = findTopLevelItem(xml, className);
  if (!open) {
    const service = `<Item class="${className}" referent="AI_${className}">
      <Properties><string name="Name">${className}</string></Properties>
      ${addition}
    </Item>`;
    return xml.replace(/<\/roblox>\s*$/i, `${service}\n</roblox>`);
  }
  return xml.slice(0, open.closeIndex) + addition + xml.slice(open.closeIndex);
}

function insertIntoFirstItem(xml: string, addition: string) {
  const open = findFirstItem(xml);
  if (!open) return xml.replace(/<\/roblox>\s*$/i, `${addition}\n</roblox>`);
  return xml.slice(0, open.closeIndex) + addition + xml.slice(open.closeIndex);
}

function findTopLevelItem(xml: string, className: string) {
  let depth = 0;
  let i = 0;
  let start = -1;
  while (i < xml.length) {
    const next = nextTag(xml, i);
    if (!next) break;
    if (next.kind === "open") {
      if (depth === 0 && next.className === className) start = next.index;
      depth += 1;
    } else if (next.kind === "close") {
      depth -= 1;
      if (start >= 0 && depth === 0) return { closeIndex: next.index };
    }
    i = next.end;
  }
  return null;
}

function findFirstItem(xml: string) {
  let depth = 0;
  let i = 0;
  let start = -1;
  while (i < xml.length) {
    const next = nextTag(xml, i);
    if (!next) break;
    if (next.kind === "open") {
      if (depth === 0 && start < 0) start = next.index;
      depth += 1;
    } else if (next.kind === "close") {
      depth -= 1;
      if (start >= 0 && depth === 0) return { closeIndex: next.index };
    }
    i = next.end;
  }
  return null;
}

function nextTag(xml: string, from: number) {
  let i = from;
  while (i < xml.length) {
    if (xml.startsWith("<![CDATA[", i)) {
      const end = xml.indexOf("]]>", i + 9);
      i = end < 0 ? xml.length : end + 3;
      continue;
    }
    if (xml.startsWith("<Item ", i) || xml.startsWith("<Item>", i)) {
      const tagEnd = xml.indexOf(">", i);
      const tag = xml.slice(i, tagEnd + 1);
      return {
        kind: tag.endsWith("/>") ? ("self" as const) : ("open" as const),
        index: i,
        end: tagEnd + 1,
        className: /class="([^"]+)"/.exec(tag)?.[1] || "Item",
      };
    }
    if (xml.startsWith("</Item>", i)) {
      return { kind: "close" as const, index: i, end: i + 7, className: "" };
    }
    if (xml.startsWith("<roblox", i)) {
      const tagEnd = xml.indexOf(">", i);
      return { kind: "roblox" as const, index: i, end: tagEnd + 1, className: "" };
    }
    i += 1;
  }
  return null;
}

function folderXml(name: string, children: string[], ref: () => string) {
  return `<Item class="Folder" referent="${ref()}">
    <Properties><string name="Name">${escapeXml(name)}</string></Properties>
    ${children.join("\n")}
  </Item>`;
}

function partXml(part: MapPart, referent: string) {
  const shapeToken = part.shape === "ball" ? 0 : part.shape === "cylinder" ? 2 : 1;
  return `<Item class="Part" referent="${referent}">
    <Properties>
      <string name="Name">${escapeXml(part.name)}</string>
      <bool name="Anchored">${part.anchored}</bool>
      <bool name="CanCollide">${part.canCollide !== false}</bool>
      <float name="Transparency">${part.transparency ?? 0}</float>
      <token name="Material">${MATERIALS[part.material]}</token>
      <token name="shape">${shapeToken}</token>
      ${color3(part.color)}
      ${cframe(part.position)}
      <Vector3 name="size"><X>${part.size[0]}</X><Y>${part.size[1]}</Y><Z>${part.size[2]}</Z></Vector3>
    </Properties>
  </Item>`;
}

function lightXml(light: MapSpec["lights"][number], ref: () => string) {
  const host = ref();
  const lightRef = ref();
  return `<Item class="Part" referent="${host}">
    <Properties>
      <string name="Name">${escapeXml(light.name)}</string>
      <bool name="Anchored">true</bool>
      <bool name="CanCollide">false</bool>
      <float name="Transparency">1</float>
      ${cframe(light.position)}
      <Vector3 name="size"><X>0.4</X><Y>0.4</Y><Z>0.4</Z></Vector3>
    </Properties>
    <Item class="PointLight" referent="${lightRef}">
      <Properties>
        <string name="Name">PointLight</string>
        <float name="Brightness">${light.brightness}</float>
        <float name="Range">${light.range}</float>
        ${color3(light.color)}
      </Properties>
    </Item>
  </Item>`;
}

function emitterXml(emitter: MapSpec["emitters"][number], ref: () => string) {
  const host = ref();
  const pe = ref();
  return `<Item class="Part" referent="${host}">
    <Properties>
      <string name="Name">${escapeXml(emitter.name)}</string>
      <bool name="Anchored">true</bool>
      <bool name="CanCollide">false</bool>
      <float name="Transparency">1</float>
      ${cframe(emitter.position)}
      <Vector3 name="size"><X>1</X><Y>1</Y><Z>1</Z></Vector3>
    </Properties>
    <Item class="ParticleEmitter" referent="${pe}">
      <Properties>
        <string name="Name">Emitter</string>
        <float name="Rate">${emitter.rate}</float>
      </Properties>
    </Item>
  </Item>`;
}

function lightingXml(artifacts: ArtifactBundle, ref: () => string, includeSky: boolean) {
  const theme = artifacts.theme;
  const density = theme === "dungeon" ? 0.42 : theme === "cyber" ? 0.34 : 0.28;
  const bloom = theme === "cyber" ? 1.15 : theme === "dungeon" ? 0.95 : 0.8;
  const sky = includeSky
    ? `<Item class="Sky" referent="${ref()}">
    <Properties><string name="Name">AI_Sky</string></Properties>
  </Item>`
    : "";
  return `<Item class="Atmosphere" referent="${ref()}">
    <Properties><string name="Name">AI_Atmosphere</string><float name="Density">${density}</float><float name="Haze">${theme === "dungeon" ? 2.4 : 1.2}</float></Properties>
  </Item>
  <Item class="BloomEffect" referent="${ref()}">
    <Properties><string name="Name">AI_Bloom</string><float name="Intensity">${bloom}</float><float name="Size">${theme === "cyber" ? 36 : 28}</float><float name="Threshold">0.82</float></Properties>
  </Item>
  ${sky}`;
}

function insertIntoStarterPlayerScripts(xml: string, addition: string) {
  const starter = findTopLevelItem(xml, "StarterPlayer");
  if (!starter) {
    const service = `<Item class="StarterPlayer" referent="AI_StarterPlayer">
      <Properties><string name="Name">StarterPlayer</string></Properties>
      ${addition}
    </Item>`;
    return xml.replace(/<\/roblox>\s*$/i, `${service}\n</roblox>`);
  }
  return xml.slice(0, starter.closeIndex) + addition + xml.slice(starter.closeIndex);
}

function scriptXml(script: LuauScript, referent: string) {
  return `<Item class="${script.className}" referent="${referent}">
    <Properties>
      <string name="Name">${escapeXml(script.name)}</string>
      <ProtectedString name="Source"><![CDATA[${script.source.replace(/]]>/g, "]]]]><![CDATA[>")}]]></ProtectedString>
    </Properties>
  </Item>`;
}

function cframe(pos: [number, number, number]) {
  return `<CoordinateFrame name="CFrame"><X>${pos[0]}</X><Y>${pos[1]}</Y><Z>${pos[2]}</Z><R00>1</R00><R01>0</R01><R02>0</R02><R10>0</R10><R11>1</R11><R12>0</R12><R20>0</R20><R21>0</R21><R22>1</R22></CoordinateFrame>`;
}

function color3(hex: string) {
  const h = hex.replace("#", "");
  const n = parseInt(h, 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  return `<Color3 name="Color"><R>${r.toFixed(4)}</R><G>${g.toFixed(4)}</G><B>${b.toFixed(4)}</B></Color3>`;
}

function escapeXml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
