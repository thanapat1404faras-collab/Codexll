import { MAX_ROBLOX_FILE_BYTES, mergeRobloxFile, parseRobloxFile } from "./robloxFileClient";
import type { ArtifactBundle, MapSpec } from "./types";

export type LinkedMap = {
  fileName: string;
  format: "binary" | "xml";
  kind: "place" | "model";
  counts: { models: number; scripts: number; effects: number; parts: number };
  summary: Record<string, unknown>;
  preview: MapSpec;
};

export type SavedMap = {
  fileName: string;
  bytes: Uint8Array;
  format: "binary" | "xml";
  note: string;
};

type PickerWindow = Window & {
  showOpenFilePicker?: (options: {
    multiple?: boolean;
    excludeAcceptAllOption?: boolean;
    types?: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<FileSystemFileHandle[]>;
};

const MAP_ACCEPT: Record<string, string[]> = {
  "application/octet-stream": [".rbxl", ".rbxm", ".rbxlx", ".rbxmx"],
  "application/xml": [".rbxlx", ".rbxmx"],
  "text/xml": [".rbxlx", ".rbxmx"],
};

const ACCEPT = ".rbxl,.rbxlx,.rbxm,.rbxmx";

export function mapAccept() {
  return ACCEPT;
}

export async function pickMapFile(): Promise<{ file: File; handle: FileSystemFileHandle | null }> {
  const picker = (window as PickerWindow).showOpenFilePicker;
  if (picker) {
    try {
      const [handle] = await picker({
        multiple: false,
        excludeAcceptAllOption: false,
        types: [
          {
            description: "Roblox map",
            accept: MAP_ACCEPT,
          },
        ],
      });
      const file = await handle.getFile();
      return { file, handle };
    } catch (error) {
      if (error instanceof DOMException && (error.name === "AbortError" || error.name === "NotAllowedError" || error.name === "SecurityError")) {
        throw error;
      }
    }
  }
  const file = await pickWithInput();
  return { file, handle: null };
}

export function isPickerGestureError(error: unknown) {
  return error instanceof DOMException && (error.name === "SecurityError" || error.name === "NotAllowedError");
}

export function isPickerAbort(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError";
}

export { MAX_ROBLOX_FILE_BYTES };

export async function parseLinkedMap(file: File): Promise<LinkedMap> {
  if (file.size > MAX_ROBLOX_FILE_BYTES) throw new Error("file_too_large");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const parsed = parseRobloxFile(bytes, file.name || "map.rbxl");
  return {
    fileName: file.name || "map.rbxl",
    format: parsed.format,
    kind: parsed.kind,
    counts: parsed.counts,
    summary: parsed.summary,
    preview: parsed.preview,
  };
}

export async function mergeLinkedMap(file: File, artifacts: unknown, mapName: string): Promise<SavedMap> {
  const bundle = artifacts as ArtifactBundle;
  if (!bundle?.map || !Array.isArray(bundle.map.parts) || !Array.isArray(bundle.scripts)) {
    throw new Error("invalid_artifacts");
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  return mergeRobloxFile(bytes, file.name || "map.rbxl", bundle, mapName);
}

export async function writeLinkedFile(handle: FileSystemFileHandle, bytes: Uint8Array) {
  const writableHandle = handle as FileSystemFileHandle & {
    queryPermission?: (descriptor: { mode: "readwrite" }) => Promise<PermissionState>;
    requestPermission?: (descriptor: { mode: "readwrite" }) => Promise<PermissionState>;
    createWritable: () => Promise<FileSystemWritableFileStream>;
  };
  if (writableHandle.queryPermission) {
    const current = await writableHandle.queryPermission({ mode: "readwrite" });
    if (current !== "granted") {
      const next = await writableHandle.requestPermission?.({ mode: "readwrite" });
      if (next !== "granted") throw new Error("write_denied");
    }
  }
  const writable = await writableHandle.createWritable();
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  await writable.write(copy);
  await writable.close();
}

function pickWithInput() {
  return new Promise<File>((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ACCEPT;
    input.onchange = () => {
      const file = input.files?.[0];
      input.value = "";
      if (file) resolve(file);
      else reject(new DOMException("No file selected", "AbortError"));
    };
    input.oncancel = () => {
      input.value = "";
      reject(new DOMException("No file selected", "AbortError"));
    };
    input.click();
  });
}
