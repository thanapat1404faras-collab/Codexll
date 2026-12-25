const MAX_SPOKEN = 280;

export function cleanSpeechText(input: string, max = MAX_SPOKEN) {
  let text = String(input || "");
  text = text.replace(/```[\s\S]*?```/g, " ");
  text = text.replace(/`[^`]*`/g, " ");
  text = text.replace(/!\[[^\]]*\]\([^)]+\)/g, " ");
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, "$1");
  text = text.replace(/https?:\/\/\S+/gi, " ");
  text = text.replace(/www\.\S+/gi, " ");
  text = text.replace(/MAP_IDEA:\s*.+$/gim, " ");
  text = text.replace(/\{[\s\S]*\}|\[[\s\S]*\]/g, " ");
  text = text.replace(/^#{1,6}\s+/gm, " ");
  text = text.replace(/[*_~`>#]+/g, " ");
  text = text.replace(/^\s*[-+]\s+/gm, " ");
  text = text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, " ");
  text = text.replace(/[|\\/<>]/g, " ");
  text = text.replace(/\s+/g, " ").trim();
  if (!max || text.length <= max) return text;
  const clipped = text.slice(0, max);
  const stop = Math.max(clipped.lastIndexOf(" "), clipped.lastIndexOf("。"), clipped.lastIndexOf("."));
  return (stop > 80 ? clipped.slice(0, stop) : clipped).trim();
}

export function splitSpeechChunks(input: string, size = 180) {
  const text = cleanSpeechText(input, 1800);
  if (!text) return [];
  const sentences = text
    .split(/(?<=[.!?。！？]|ค่ะ|ครับ|นะคะ|นะครับ|นะ|เลย)\s+|\n+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  for (const sentence of sentences.length ? sentences : [text]) {
    if (sentence.length <= size) {
      chunks.push(sentence);
      continue;
    }
    chunks.push(...chunkSpeechText(sentence, size));
  }
  return chunks;
}

export function chunkSpeechText(text: string, size = 160) {
  const chunks: string[] = [];
  let rest = text.trim();
  while (rest.length > size) {
    const slice = rest.slice(0, size);
    const cut = Math.max(slice.lastIndexOf(" "), slice.lastIndexOf("."), slice.lastIndexOf("。"), slice.lastIndexOf(","));
    const take = cut > 40 ? cut : size;
    chunks.push(rest.slice(0, take).trim());
    rest = rest.slice(take).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}
