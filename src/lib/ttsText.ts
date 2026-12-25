const MAX_SPOKEN = 280;

export function cleanSpeechText(input: string) {
  let text = String(input || "");
  text = text.replace(/```[\s\S]*?```/g, " ");
  text = text.replace(/`[^`]*`/g, " ");
  text = text.replace(/https?:\/\/\S+/gi, " ");
  text = text.replace(/\{[\s\S]*\}|\[[\s\S]*\]/g, " ");
  text = text.replace(/[#>*_~|-]{1,}/g, " ");
  text = text.replace(/\*\*?/g, " ");
  text = text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, " ");
  text = text.replace(/\s+/g, " ").trim();
  if (text.length <= MAX_SPOKEN) return text;
  const clipped = text.slice(0, MAX_SPOKEN);
  const stop = Math.max(clipped.lastIndexOf(" "), clipped.lastIndexOf("。"), clipped.lastIndexOf("."));
  return (stop > 80 ? clipped.slice(0, stop) : clipped).trim();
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
