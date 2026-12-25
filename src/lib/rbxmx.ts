import type { LuauScript, MapPart, MapSpec } from "./types";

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

export function buildRbxmx(map: MapSpec, scripts: LuauScript[], vfxScript: string, blenderPlaceholders: MapPart[] = []): string {
  let ref = 0;
  const next = () => `RBX${ref++}`;
  const items: string[] = [];

  const modelRef = next();
  const children: string[] = [];

  for (const part of map.parts) {
    children.push(partXml(part, next()));
  }

  for (const light of map.lights) {
    const host = next();
    const lightRef = next();
    children.push(`<Item class="Part" referent="${host}">
      <Properties>
        <string name="Name">${xml(light.name)}</string>
        <bool name="Anchored">true</bool>
        <bool name="CanCollide">false</bool>
        <float name="Transparency">1</float>
        <token name="Material">256</token>
        ${cframe(light.position)}
        ${size([0.4, 0.4, 0.4])}
      </Properties>
      <Item class="PointLight" referent="${lightRef}">
        <Properties>
          <string name="Name">PointLight</string>
          <float name="Brightness">${light.brightness}</float>
          <float name="Range">${light.range}</float>
          ${color3("Color", light.color)}
        </Properties>
      </Item>
    </Item>`);
  }

  for (const emitter of map.emitters) {
    const host = next();
    const pe = next();
    children.push(`<Item class="Part" referent="${host}">
      <Properties>
        <string name="Name">${xml(emitter.name)}</string>
        <bool name="Anchored">true</bool>
        <bool name="CanCollide">false</bool>
        <float name="Transparency">1</float>
        ${cframe(emitter.position)}
        ${size([1, 1, 1])}
      </Properties>
      <Item class="ParticleEmitter" referent="${pe}">
        <Properties>
          <string name="Name">Emitter</string>
          <float name="Rate">${emitter.rate}</float>
          <float name="LightEmission">${emitter.kind === "fog" ? 0.1 : 0.75}</float>
          <NumberRange name="Lifetime"><min>1.1</min><max>2.3</max></NumberRange>
          <NumberRange name="Speed"><min>${emitter.kind === "fog" ? 0.3 : 1.4}</min><max>${emitter.kind === "fog" ? 1 : 3.8}</max></NumberRange>
          ${colorSequence(emitter.color)}
        </Properties>
      </Item>
    </Item>`);
  }

  if (blenderPlaceholders.length) {
    const folderRef = next();
    const markers = blenderPlaceholders.map((part) => partXml(part, next())).join("\n");
    children.push(`<Item class="Folder" referent="${folderRef}">
      <Properties><string name="Name">AI_Blender_Models</string></Properties>
      ${markers}
    </Item>`);
  }

  const fxRef = next();
  children.push(scriptXml("AtmosphereFX", "Script", vfxScript, fxRef));
  for (const script of scripts.filter((s) => s.name !== "AtmosphereFX")) {
    children.push(scriptXml(script.name, script.className, script.source, next()));
  }

  items.push(`<Item class="Model" referent="${modelRef}">
    <Properties>
      <string name="Name">${xml(map.name)}</string>
    </Properties>
    ${children.join("\n")}
  </Item>`);

  return `<roblox xmlns:xmime="http://www.w3.org/2005/05/xmlmime" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://www.roblox.com/roblox.xsd" version="4">
  <Meta name="ExplicitAutoJoints">true</Meta>
  <External>null</External>
  <External>nil</External>
  ${items.join("\n")}
</roblox>
`;
}

function partXml(part: MapPart, referent: string) {
  const klass = part.shape === "wedge" ? "WedgePart" : "Part";
  const shapeToken =
    part.shape === "ball" ? 0 : part.shape === "cylinder" ? 2 : 1;
  return `<Item class="${klass}" referent="${referent}">
    <Properties>
      <string name="Name">${xml(part.name)}</string>
      <bool name="Anchored">${part.anchored}</bool>
      <bool name="CanCollide">${part.canCollide !== false}</bool>
      <float name="Transparency">${part.transparency ?? 0}</float>
      <token name="Material">${MATERIALS[part.material]}</token>
      <token name="shape">${shapeToken}</token>
      ${color3("Color", part.color)}
      ${cframe(part.position, part.rotationY ?? 0)}
      ${size(part.size)}
    </Properties>
  </Item>`;
}

function scriptXml(name: string, className: string, source: string, referent: string) {
  return `<Item class="${className}" referent="${referent}">
    <Properties>
      <string name="Name">${xml(name)}</string>
      <ProtectedString name="Source"><![CDATA[${source.replace(/]]>/g, "]]]]><![CDATA[>")}]]></ProtectedString>
    </Properties>
  </Item>`;
}

function cframe(pos: [number, number, number], rotY = 0) {
  const r = (rotY * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return `<CoordinateFrame name="CFrame">
        <X>${pos[0]}</X><Y>${pos[1]}</Y><Z>${pos[2]}</Z>
        <R00>${c}</R00><R01>0</R01><R02>${s}</R02>
        <R10>0</R10><R11>1</R11><R12>0</R12>
        <R20>${-s}</R20><R21>0</R21><R22>${c}</R22>
      </CoordinateFrame>`;
}

function size(v: [number, number, number]) {
  return `<Vector3 name="size"><X>${v[0]}</X><Y>${v[1]}</Y><Z>${v[2]}</Z></Vector3>`;
}

function color3(name: string, hex: string) {
  const [r, g, b] = rgb(hex);
  return `<Color3 name="${name}"><R>${(r / 255).toFixed(4)}</R><G>${(g / 255).toFixed(4)}</G><B>${(b / 255).toFixed(4)}</B></Color3>`;
}

function colorSequence(hex: string) {
  const [r, g, b] = rgb(hex);
  return `<ColorSequence name="Color"><![CDATA[0 ${(r / 255).toFixed(4)} ${(g / 255).toFixed(4)} ${(b / 255).toFixed(4)} 0 1 ${(r / 255).toFixed(4)} ${(g / 255).toFixed(4)} ${(b / 255).toFixed(4)} 0 ]]></ColorSequence>`;
}

function rgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function xml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
