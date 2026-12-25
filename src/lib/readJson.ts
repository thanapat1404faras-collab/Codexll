export async function readJson<T>(res: Response): Promise<T> {
  const type = res.headers.get("content-type") || "";
  const text = await res.text();
  if (!type.toLowerCase().includes("json")) {
    throw new Error(res.ok ? "invalid_response" : `http_${res.status}`);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(res.ok ? "invalid_response" : `http_${res.status}`);
  }
}
