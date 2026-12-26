import type { MapPart, MapSpec, ReferenceBlueprint } from "./types";

export const BLENDER_VERSION = "5.3";
export const STUD_METERS = 0.28;

export type BlenderModelSpec = {
  name: string;
  kind: "cube" | "cylinder" | "sphere";
  silhouette: string;
  sizeStuds: [number, number, number];
  positionStuds: [number, number, number];
  baseColor: string;
  roughness: number;
  metallic: number;
  emission: string;
};

export function blenderScriptName(mapName: string) {
  return `blender53_${safeStem(mapName)}.py`;
}

export function blenderBatName(mapName: string) {
  return `blender53_${safeStem(mapName)}.bat`;
}

export function designHeroModels(
  mapName: string,
  design: Record<string, unknown> | null | undefined,
  map: MapSpec,
  reference?: ReferenceBlueprint | null,
): BlenderModelSpec[] {
  const palette = paletteFrom(design, reference, map);
  const designed = parseDesignedModels(design?.models, palette);
  if (designed.length) return designed;
  const props = propNames(design, reference);
  const hero = props[0] || "HeroProp";
  const models: BlenderModelSpec[] = [
    model(hero, "cube", "readable hero silhouette", [6, 10, 6], [-16, 5, 18], palette[0], 0.42, 0.08, palette[0]),
    model(props[1] || "Landmark", "cylinder", "tall landmark", [4, 12, 4], [0, 6, 18], palette[1] || palette[0], 0.35, 0.18, palette[1] || palette[0]),
    model(props[2] || "AccentProp", "sphere", "compact accent prop", [3, 3, 3], [16, 1.5, 18], palette[2] || palette[0], 0.28, 0.55, "#000000"),
    model(props[3] || "ZoneBeacon", "cylinder", "multi-zone wayfinding beacon", [2.4, 8, 2.4], [28, 4, -16], palette[1] || palette[0], 0.22, 0.35, palette[0]),
  ];
  return models.map((item, index) => ({ ...item, name: asciiName(item.name, `Model_${index + 1}`) }));
}

export function blenderPlaceholders(models: BlenderModelSpec[]): MapPart[] {
  return models.map((spec, index) => ({
    id: `blender-${index}`,
    name: spec.name,
    shape: spec.kind === "cylinder" ? "cylinder" : spec.kind === "sphere" ? "ball" : "block",
    size: spec.sizeStuds,
    position: spec.positionStuds,
    color: spec.baseColor,
    material: spec.metallic >= 0.4 ? "Metal" : spec.emission !== "#000000" ? "Neon" : "SmoothPlastic",
    anchored: true,
    transparency: 0.35,
    canCollide: false,
  }));
}

export function buildBlenderScript(opts: {
  mapName: string;
  models: BlenderModelSpec[];
}) {
  const collection = opts.mapName.trim() || "StudioFlowMap";
  const payload = JSON.stringify(opts.models);
  return `# Blender 5.3 hero asset manifest
import json
import os

import bmesh
import bpy

STUD = ${STUD_METERS}
MAP_NAME = ${JSON.stringify(collection)}
MODELS = json.loads(${JSON.stringify(payload)})
EXPORT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "exports")


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablock in (bpy.data.meshes, bpy.data.materials, bpy.data.collections):
        for item in list(datablock):
            datablock.remove(item)


def ensure_collection(name):
    collection = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(collection)
    return collection


def hex_rgb(value):
    text = str(value or "#ffffff").lstrip("#")
    if len(text) != 6:
        text = "ffffff"
    return tuple(int(text[i:i + 2], 16) / 255 for i in (0, 2, 4))


def principled(name, spec):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    bsdf = material.node_tree.nodes.get("Principled BSDF")
    base = hex_rgb(spec.get("baseColor"))
    emission = hex_rgb(spec.get("emission"))
    bsdf.inputs["Base Color"].default_value = (*base, 1.0)
    bsdf.inputs["Roughness"].default_value = float(spec.get("roughness", 0.4))
    bsdf.inputs["Metallic"].default_value = float(spec.get("metallic", 0.0))
    if "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        strength = 0.0 if spec.get("emission") in (None, "", "#000000") else 1.4
        bsdf.inputs["Emission Strength"].default_value = strength
    elif "Emission" in bsdf.inputs:
        bsdf.inputs["Emission"].default_value = (*emission, 1.0)
    return material


def add_primitive(spec, index):
    size = [max(0.2, float(v) * STUD) for v in spec.get("sizeStuds", [2, 2, 2])]
    placed = spec.get("positionStuds") or [index * 8, 0, 0]
    location = (float(placed[0]) * STUD, float(placed[2]) * STUD, float(placed[1]) * STUD)
    kind = spec.get("kind")
    if kind == "cylinder":
        bpy.ops.mesh.primitive_cylinder_add(radius=size[0] / 2, depth=size[1], location=location)
    elif kind == "sphere":
        bpy.ops.mesh.primitive_uv_sphere_add(radius=max(size) / 2, location=location)
    else:
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=location)
        obj = bpy.context.active_object
        obj.scale = (size[0], size[2], size[1])
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        return obj
    return bpy.context.active_object


def sculpt(obj):
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    bevel = obj.modifiers.new("Bevel", "BEVEL")
    bevel.width = 0.03
    bevel.segments = 2
    subdiv = obj.modifiers.new("Subdivision", "SUBSURF")
    subdiv.levels = 1
    subdiv.render_levels = 1

    bpy.ops.mesh.primitive_cube_add(size=0.35, location=(obj.location.x, obj.location.y, obj.location.z + 0.2))
    cutter = bpy.context.active_object
    cutter.name = obj.name + "_Cut"
    boolean = obj.modifiers.new("Boolean", "BOOLEAN")
    boolean.operation = "DIFFERENCE"
    boolean.object = cutter

    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    for modifier in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=modifier.name)
    bpy.data.objects.remove(cutter, do_unlink=True)

    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=66.0, island_margin=0.02)
    bpy.ops.object.mode_set(mode="OBJECT")


def link_only(obj, collection):
    for owner in list(obj.users_collection):
        owner.objects.unlink(obj)
    collection.objects.link(obj)


def export_model(obj):
    os.makedirs(EXPORT_DIR, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    fbx = os.path.join(EXPORT_DIR, obj.name + ".fbx")
    glb = os.path.join(EXPORT_DIR, obj.name + ".glb")
    bpy.ops.export_scene.fbx(filepath=fbx, use_selection=True, apply_scale_options="FBX_SCALE_UNITS")
    bpy.ops.export_scene.gltf(filepath=glb, export_format="GLB", use_selection=True)


def main():
    clear_scene()
    collection = ensure_collection(MAP_NAME)
    bpy.context.scene.unit_settings.system = "METRIC"
    bpy.context.scene.unit_settings.scale_length = 1.0
    for index, spec in enumerate(MODELS):
        obj = add_primitive(spec, index)
        obj.name = spec.get("name") or ("Model_%d" % (index + 1))
        sculpt(obj)
        material = principled(obj.name + "_PBR", spec)
        if obj.data.materials:
            obj.data.materials[0] = material
        else:
            obj.data.materials.append(material)
        link_only(obj, collection)
        export_model(obj)
    print("Exported", len(MODELS), "models to", EXPORT_DIR)


if __name__ == "__main__":
    main()
`;
}

export function buildBlenderBat(mapName: string) {
  const script = blenderScriptName(mapName);
  return `@echo off
setlocal
set "SCRIPT=%~dp0${script}"
set "BLENDER=%ProgramFiles%\\Blender Foundation\\Blender 5.3\\blender.exe"
if not exist "%BLENDER%" (
  where blender >nul 2>nul
  if errorlevel 1 (
    echo Blender 5.3 was not found in Program Files or PATH.
    exit /b 1
  )
  set "BLENDER=blender"
)
if not exist "%SCRIPT%" (
  echo Missing %SCRIPT%
  exit /b 1
)
"%BLENDER%" --background --python "%SCRIPT%"
`;
}

function model(
  name: string,
  kind: BlenderModelSpec["kind"],
  silhouette: string,
  sizeStuds: [number, number, number],
  positionStuds: [number, number, number],
  baseColor: string,
  roughness: number,
  metallic: number,
  emission: string,
): BlenderModelSpec {
  return { name, kind, silhouette, sizeStuds, positionStuds, baseColor, roughness, metallic, emission };
}

function parseDesignedModels(value: unknown, palette: string[]): BlenderModelSpec[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 8).flatMap((item, index) => {
    if (!item || typeof item !== "object") return [];
    const rec = item as Record<string, unknown>;
    const sizeStuds = triple(rec.sizeStuds, [4, 6, 4]);
    const kind = rec.kind === "cylinder" || rec.kind === "sphere" ? rec.kind : "cube";
    return [{
      name: asciiName(String(rec.name || ""), `Model_${index + 1}`),
      kind,
      silhouette: String(rec.silhouette || "hero silhouette"),
      sizeStuds,
      positionStuds: triple(rec.positionStuds, [-16 + index * 16, sizeStuds[1] / 2, 18]),
      baseColor: hexColor(rec.baseColor, palette[index % palette.length] || "#55e6ff"),
      roughness: finite(rec.roughness, 0.4),
      metallic: finite(rec.metallic, 0.1),
      emission: hexColor(rec.emission, "#000000"),
    }];
  });
}

function triple(value: unknown, fallback: [number, number, number]): [number, number, number] {
  if (!Array.isArray(value) || value.length < 3) return fallback;
  const next = value.slice(0, 3).map((item) => Number(item));
  if (next.some((item) => !Number.isFinite(item))) return fallback;
  return [next[0], next[1], next[2]];
}

function finite(value: unknown, fallback: number) {
  const next = Number(value);
  return Number.isFinite(next) ? next : fallback;
}

function hexColor(value: unknown, fallback: string) {
  const text = String(value || "");
  return /^#[0-9a-fA-F]{6}$/.test(text) ? text : fallback;
}

function paletteFrom(design: Record<string, unknown> | null | undefined, reference: ReferenceBlueprint | null | undefined, map: MapSpec) {
  const fromDesign = Array.isArray(design?.palette) ? design.palette.map(String) : [];
  const fromReference = reference?.colorPalette ?? [];
  const colors = [...fromDesign, ...fromReference, map.parts[0]?.color || "#55e6ff"].filter((color) => /^#[0-9a-fA-F]{6}$/.test(color));
  return colors.length ? colors : ["#55e6ff", "#1b2430", "#44ffaa"];
}

function propNames(design: Record<string, unknown> | null | undefined, reference: ReferenceBlueprint | null | undefined) {
  const props = Array.isArray(design?.props)
    ? design.props.map((item) => (item && typeof item === "object" && "name" in item ? String((item as { name: unknown }).name) : String(item)))
    : [];
  return [...props, ...(reference?.props ?? []), ...(reference?.landmarks ?? [])].filter(Boolean);
}

function asciiName(value: string, fallback: string) {
  const cleaned = value.replace(/[^A-Za-z0-9_]/g, "").slice(0, 24);
  return cleaned || fallback;
}

function safeStem(value: string) {
  const cleaned = value.replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return cleaned || "map";
}
