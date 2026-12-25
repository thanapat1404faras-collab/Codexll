import type { MapSpec } from "./types";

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

export async function parseLinkedMap(file: File): Promise<LinkedMap> {
  const form = new FormData();
  form.set("action", "parse");
  form.set("file", file);
  const res = await fetch("/api/roblox-file", { method: "POST", body: form });
  const data = (await res.json()) as LinkedMap & { error?: string };
  if (!res.ok) throw new Error(data.error || "parse_failed");
  return data;
}

export async function mergeLinkedMap(file: File, artifacts: unknown, mapName: string): Promise<SavedMap> {
  const form = new FormData();
  form.set("action", "merge");
  form.set("file", file);
  form.set("artifacts", JSON.stringify(artifacts));
  form.set("mapName", mapName);
  const res = await fetch("/api/roblox-file", { method: "POST", body: form });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || "merge_failed");
  }
  return {
    fileName: decodeURIComponent(res.headers.get("X-File-Name") || file.name),
    bytes: new Uint8Array(await res.arrayBuffer()),
    format: res.headers.get("X-File-Format") === "binary" ? "binary" : "xml",
    note: decodeURIComponent(res.headers.get("X-Save-Note") || ""),
  };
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
