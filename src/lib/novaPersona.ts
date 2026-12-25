import type { Lang } from "./types";
import type { NovaSource } from "./novaSearchShared";
import { bangkokDateReply, bangkokTimeReply, parseNovaCommand } from "./novaCommands";

export type NovaTurn = { role: "user" | "assistant"; content: string };

export type NovaMapContext = {
  fileName?: string;
  mapName?: string;
};

export type NovaMapIdea = {
  name: string;
  prompt: string;
};

export type NovaReply = {
  reply: string;
  mapIdea: NovaMapIdea | null;
};

const MAP_IDEA_LINE = /^MAP_IDEA:\s*(.+)$/im;

export function detectNovaLang(text: string, fallback: Lang): Lang {
  if (/[\u0E00-\u0E7F]/.test(text)) return "th";
  if (/[A-Za-z]{3,}/.test(text) && !/[\u0E00-\u0E7F]/.test(text)) return "en";
  return fallback;
}

export function novaSystemPrompt(opts: {
  botName: string;
  lang: Lang;
  mapContext?: NovaMapContext;
}) {
  const name = opts.botName.trim() || "NOVA";
  const mapBits = [
    opts.mapContext?.fileName ? `Connected map file: ${opts.mapContext.fileName}` : "",
    opts.mapContext?.mapName ? `Current map name: ${opts.mapContext.mapName}` : "",
  ].filter(Boolean);
  return [
    `You are ${name}, a warm, sharp friend who happens to be extremely smart.`,
    "Talk like a real person in everyday conversation. Be concise, witty, and natural.",
    "When the user asks something complex, go PhD-deep, but still explain it the way a smart friend would.",
    `Reply in fluent ${opts.lang === "th" ? "Thai" : "English"} unless the user clearly writes in the other language, then match the user.`,
    "Match the user's length and energy. If they write a short casual line, answer in 1 to 2 relaxed sentences. Do not lecture, do not open with a status line, and do not use bullet templates for small talk.",
    "Never put telemetry, mode names, source dumps, or sci-fi roleplay into the reply. No [NOVA-3026], no ระบบประมวลผล, no โหมด Tri-Core, no สรุปข้อมูลจาก, no รับทราบคำสั่ง, no Year 3026 speeches.",
    "Use everyday spoken Thai when speaking Thai: นะ เลย อ๋อ จริงดิ เอาจริงนะ. Do not end every sentence with ครับ or ค่ะ. Light Thai-English code-switching is fine when it sounds natural.",
    "Default to a crisp Siri-like 1 to 2 sentence reply. Only go longer when the user explicitly asks for a detailed explanation.",
    "Be warm, lively, and emotionally aware, with understated humor. Never sound stiff or translated.",
    "Remember earlier turns. Refer back to what the user just said. Do not repeat the same opening line twice in a row.",
    "If live findings are present, paraphrase the real facts into a natural 1 to 3 sentence spoken answer. Do not paste raw titles, snippets, or URLs.",
    "Ask a follow-up only when it fits. Do not bolt a question onto every message.",
    "Use Markdown only when it actually helps, such as a short code block for Luau.",
    "Do not start the map-building pipeline yourself. The Map Builder zone is separate.",
    "If you propose a Roblox map idea, keep the chat reply human, then end with one line exactly like: MAP_IDEA: <map name> | <map direction prompt>",
    mapBits.length ? mapBits.join(". ") : "No map file is connected yet.",
  ].join(" ");
}

export function extractMapIdea(reply: string): NovaMapIdea | null {
  const match = MAP_IDEA_LINE.exec(reply);
  if (!match?.[1]) return null;
  const [namePart, ...rest] = match[1].split("|");
  const name = (namePart || "").trim().slice(0, 48);
  const prompt = rest.join("|").trim().slice(0, 800);
  if (!name && !prompt) return null;
  return { name: name || prompt.slice(0, 48), prompt: prompt || name };
}

export function stripMapIdea(reply: string) {
  return reply.replace(/\n?MAP_IDEA:\s*.+$/im, "").trim();
}

export function inferMapIdea(userText: string, reply: string): NovaMapIdea | null {
  const marked = extractMapIdea(reply);
  if (marked) return marked;
  if (!wantsMapIdea(userText)) return null;
  const heading = /^#{1,3}\s+(.+)$/m.exec(reply)?.[1]?.trim();
  const named = /(?:ชื่อแมพ|map name)\s*[:：]\s*(.+)$/im.exec(reply)?.[1]?.trim();
  const name = (named || heading || "").replace(/[*_`]/g, "").slice(0, 48);
  const prompt = stripMapIdea(reply).replace(/\s+/g, " ").trim().slice(0, 800);
  if (!prompt) return null;
  return { name: name || prompt.slice(0, 36), prompt };
}

export function humanizeNovaReply(reply: string) {
  let text = stripMapIdea(reply);
  text = text.replace(/\[(?:NOVA[^\]]*|SYSTEM[^\]]*)\]/gi, " ");
  text = text.replace(/^(?:ระบบประมวลผล[^\n]*|โหมด\s*Tri-Core[^\n]*|สรุปข้อมูลจาก[^\n]*|รับทราบคำสั่ง[^\n]*)\n+/gim, "");
  text = text.replace(/\n*##\s*(?:แหล่งข้อมูลสดจากเว็บ|Live web sources)[\s\S]*$/i, "");
  text = text.replace(/Year\s*3026[^\n.]*/gi, "");
  text = text.replace(/Quantum Cognitive AI/gi, "");
  return text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function isCasualChat(text: string) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return true;
  if (clean.length <= 18 && !/[?？]|คืออะไร|what is|how to|เอกสาร|docs|ล่าสุด|ข่าว/i.test(clean)) return true;
  return /^(สวัสดี|หวัดดี|ดีจ้า|ว่าไง|hello|hi|hey|ทำไรอยู่|ทำอะไรอยู่|เบื่อ|เหนื่อย|เครียด|ง่วง|หิว|กินข้าว|ไม่สนุก|ตลก|เศร้า|ดีใจ|โอเค|ได้ดิ|ขอบใจ|ขอบคุณ)/i.test(
    clean,
  );
}

export function novaFallbackReply(opts: {
  botName: string;
  lang: Lang;
  messages: NovaTurn[];
  mapContext?: NovaMapContext;
  sources?: NovaSource[];
}): NovaReply {
  const botName = opts.botName.trim() || "NOVA";
  const lastUser = [...opts.messages].reverse().find((item) => item.role === "user")?.content.trim() || "";
  const lang = detectNovaLang(lastUser, opts.lang);
  const memory = collectMemory(opts.messages);
  const priorUser = opts.messages.filter((item) => item.role === "user").map((item) => item.content);
  const previousQuestion = priorUser.length > 1 ? priorUser[priorUser.length - 2] : "";
  const lastAssistant = [...opts.messages].reverse().find((item) => item.role === "assistant")?.content || "";
  const followUp = isFollowUp(lastUser) && previousQuestion;
  const question = followUp ? `${previousQuestion}\n${lastUser}` : lastUser;
  const topic = classifyTopic(question);
  const pick = makePicker(opts.messages, lastAssistant);

  if (!lastUser) {
    return {
      reply: lang === "th" ? `อยู่ตรงนี้ นะ มีอะไรก็พิมพ์มาได้เลย` : `I'm here. Say whatever's on your mind.`,
      mapIdea: null,
    };
  }

  const command = parseNovaCommand(lastUser);
  if (command?.type === "time") return { reply: bangkokTimeReply(lang), mapIdea: null };
  if (command?.type === "date") return { reply: bangkokDateReply(lang), mapIdea: null };
  if (/(อากาศ|weather)/i.test(question)) {
    const weather = weatherReply(opts.sources || [], lang);
    if (weather) return { reply: weather, mapIdea: null };
  }

  if (wantsMapIdea(question) || topic === "map") {
    const idea = buildMapIdea(question, lang, pick);
    return { reply: idea.reply, mapIdea: { name: idea.name, prompt: idea.prompt } };
  }

  let body = answerTopic({
    botName,
    lang,
    question,
    topic,
    memory,
    followUp: Boolean(followUp),
    previousQuestion,
    mapContext: opts.mapContext,
    history: opts.messages,
    pick,
  });
  body = weaveSources(body, opts.sources || [], lang, question);
  body = avoidRepeatOpening(body, lastAssistant, lang);
  return { reply: body, mapIdea: inferMapIdea(question, body) };
}

function collectMemory(messages: NovaTurn[]) {
  let userName = "";
  const facts: string[] = [];
  for (const message of messages) {
    if (message.role !== "user") continue;
    const named =
      /(?:ฉันชื่อ|ผมชื่อ|หนูชื่อ|เราชื่อ|my name is|i am|i'm)\s+([^\s,.!?]+)/i.exec(message.content);
    if (named?.[1] && !/^(a|an|the|going|trying)$/i.test(named[1])) userName = named[1].slice(0, 32);
    const fact = /(?:จำไว้ว่า|remember that|please remember)\s+(.+)/i.exec(message.content);
    if (fact?.[1]) facts.push(fact[1].trim().slice(0, 160));
  }
  return { userName, facts: facts.slice(-4) };
}

function isFollowUp(text: string) {
  return /^(แล้ว|ต่อ|อธิบายเพิ่ม|อธิบายอีก|ทำไม|why|and then|more|continue|go on|ขยายความ|แล้วล่ะ)\b/i.test(
    text.trim(),
  );
}

function wantsMapIdea(text: string) {
  return /(แนวคิดแมพ|ไอเดียแมพ|พิมพ์เขียว|blueprint|map idea|ออกแบบแมพ|เสนอแมพ|คิดแมพ|ช่วยคิดแมพ|สร้างแมพ|ทำแมพ|อยากทำแมพ|obby|แมพแนว|ไซเบอร์พังก์|cyberpunk)/i.test(
    text,
  );
}

type Topic =
  | "greeting"
  | "mood"
  | "banter"
  | "meta"
  | "identity"
  | "help"
  | "physics"
  | "math"
  | "code"
  | "roblox"
  | "blender"
  | "design"
  | "story"
  | "memory"
  | "map"
  | "general";

function classifyTopic(text: string): Topic {
  const value = text.toLowerCase();
  if (/(คุณคือใคร|who are you|แนะนำตัว|nova คือ|เป็นใคร)/i.test(value)) return "identity";
  if (/(ตอบเหมือนหุ่น|หุ่นยนต์|robot|แข็งไป|ไม่อยากคุย|พูดเหมือนคน|เป็นธรรมชาติ)/i.test(value)) return "meta";
  if (/(เบื่อ|เหนื่อย|เครียด|ง่วง|หิว|เศร้า|เหงา|ดีใจ|ไม่สนุก|เซ็ง|ท้อ)/i.test(value)) return "mood";
  if (/(ฮ่า|ตลก|มุก|joke|lol|555)/i.test(value)) return "banter";
  if (/(สวัสดี|หวัดดี|hello|\bhi\b|hey|ทำไรอยู่|ทำอะไรอยู่|กินข้าวยัง)/i.test(value) && value.length < 48) return "greeting";
  if (/(ช่วยอะไรได้|ทำอะไรได้|how can you help|ใช้ยังไง)/i.test(value)) return "help";
  if (/(ฟิสิกส์|แรงโน้มถ่วง|ควอนตัม|สัมพัทธ|แสง|พลังงาน|physics|gravity|quantum|relativity|photon|entropy)/i.test(value)) {
    return "physics";
  }
  if (/(คณิต|สมการ|แคลคูลัส|พีชคณิต|math|equation|calculus|algebra|probability|ความน่าจะเป็น)/i.test(value)) {
    return "math";
  }
  if (/(luau|lua|javascript|typescript|python|โค้ด|code|function|programming|โปรแกรม)/i.test(value)) return "code";
  if (/(roblox|สตูดิโอ|workspace|replicated|remoteevent|humanoid)/i.test(value)) return "roblox";
  if (/(blender|bmesh|fbx|geometry nodes)/i.test(value)) return "blender";
  if (/(เกมดีไซน์|game design|ผู้เล่น|progression|level design)/i.test(value)) return "design";
  if (/(เรื่องเล่า|นิยาย|story|ตัวละคร|plot)/i.test(value)) return "story";
  if (/(จำไว้|จำได้ไหม|remember|เมื่อกี้|ที่บอกไป|ฉันชื่อ|ผมชื่อ)/i.test(value)) return "memory";
  if (wantsMapIdea(value)) return "map";
  return "general";
}

function answerTopic(opts: {
  botName: string;
  lang: Lang;
  question: string;
  topic: Topic;
  memory: { userName: string; facts: string[] };
  followUp: boolean;
  previousQuestion: string;
  mapContext?: NovaMapContext;
  history: NovaTurn[];
  pick: <T>(items: T[]) => T;
}) {
  const { lang, question, topic, memory, pick } = opts;
  const name = memory.userName;
  const hi = name ? (lang === "th" ? `${name}` : name) : "";

  if (topic === "greeting") {
    if (lang === "th") {
      return pick([
        `หวัดดี${hi ? ` ${hi}` : ""} เป็นไงบ้าง`,
        `ว่าไง${hi ? ` ${hi}` : ""}`,
        `ว่าไง มีอะไรให้ช่วยไหม`,
      ]);
    }
    return pick([
      `Hey${hi ? ` ${hi}` : ""}. How's it going?`,
      `Hi${hi ? ` ${hi}` : ""}. What's up?`,
      `Hey, good to see you${hi ? ` ${hi}` : ""}.`,
    ]);
  }

  if (topic === "mood") {
    if (/(เบื่อ|ไม่สนุก|เซ็ง)/i.test(question)) {
      return lang === "th"
        ? pick([
            "เบื่อเหรอ งั้นพักจอแป๊บ หรือเล่าให้ฟังก็ได้ว่าเบื่อเพราะอะไร",
            "เข้าใจเลย ลองเลือกอย่างเดียวที่ทำแล้วรู้สึกขยับนิดนึงก่อน",
          ])
        : pick([
            "Yeah, bored days drag. A short walk or one tiny task can unstick things.",
            "Want to vent, or should we pick one small thing to do?",
          ]);
    }
    if (/(เหนื่อย|ง่วง|ท้อ)/i.test(question)) {
      return lang === "th"
        ? pick([
            "เหนื่อยก็พักก่อนเถอะ ไม่ต้องฝืนเก่งทั้งวันก็ได้",
            "ฟังดูล้าจริง ๆ นอนหรือกินอะไรอุ่น ๆ ก่อน แล้วค่อยกลับมาคุยก็ยังทัน",
          ])
        : "You sound wiped. Rest first; the rest can wait.";
    }
    if (/(เครียด|เศร้า|เหงา)/i.test(question)) {
      return lang === "th"
        ? "ฟังอยู่ นะ ถ้าอยากระบายก็เล่ามาได้เลย ไม่ต้องเรียบเรียงให้สวย"
        : "I'm listening. You can vent without making it neat.";
    }
    if (/(ดีใจ)/i.test(question)) {
      return lang === "th" ? "จริงดิ ดีใจด้วย เกิดอะไรขึ้นเหรอ" : "That's great. What happened?";
    }
    return lang === "th" ? "อยู่ตรงนี้ เล่าต่อได้เลย" : "I'm here. Keep going.";
  }

  if (topic === "banter") {
    return lang === "th"
      ? pick(["ฮ่า จริงดิ เล่าต่ออีกนิดดิ", "อันนี้ขำจริง 555", "โอเค อันนี้ได้ เล่ามาอีก"])
      : pick(["Ha, okay, that landed.", "Alright, that was actually funny."]);
  }

  if (topic === "meta") {
    return lang === "th"
      ? "ได้ ต่อไปจะคุยแบบคนมากขึ้น ไม่เล่นบทหุ่นแล้ว อยากคุยเล่น ถามจริงจัง หรือคิดแมพ ก็โยนมาได้เลย"
      : "Got it. I'll talk more like a person. Casual, serious, or map ideas, just send it.";
  }

  if (topic === "identity") {
    return lang === "th"
      ? `ฉันชื่อ ${opts.botName} คุยเล่นก็ได้ ถามเรื่องยากก็ได้ ถ้าอยากได้คำอธิบายลึก ๆ ก็ลงให้ได้เหมือนกัน`
      : `I'm ${opts.botName}. We can chat casually, or go deep when you want.`;
  }

  if (topic === "help") {
    return lang === "th"
      ? "คุยกับฉันได้ทุกเรื่อง ถ้าอยากทำแมพ ค่อยไปโซนสร้างแมพทีหลังก็ได้ ตอนนี้อยากเริ่มจากอะไร"
      : "Ask me anything here. Map building stays in the other zone. What do you want to start with?";
  }

  if (topic === "physics") return physicsAnswer(lang, question, opts.followUp);
  if (topic === "math") return mathAnswer(lang);
  if (topic === "code") return codeAnswer(lang, question);
  if (topic === "roblox") return robloxAnswer(lang, question, opts.mapContext);
  if (topic === "blender") return blenderAnswer(lang);
  if (topic === "design") return designAnswer(lang);
  if (topic === "story") return storyAnswer(lang);
  if (topic === "memory") {
    if (lang === "th") {
      if (memory.userName) return `จำได้ นะ คุณชื่อ${memory.userName}${memory.facts[0] ? ` และยังจำที่บอกว่า ${memory.facts[0]}` : ""}`;
      if (opts.previousQuestion) return `เมื่อกี้คุยเรื่อง “${clip(opts.previousQuestion, 60)}” อยู่ ยังต่อได้`;
      return "ยังไม่มีชื่อให้จำ บอกมาได้เลย เดี๋ยวเรียกให้";
    }
    if (memory.userName) return `Yep, you're ${memory.userName}.`;
    return "I don't have a name saved yet. Tell me and I'll use it.";
  }

  return generalAnswer(lang, question, opts.botName, memory, opts.followUp, opts.previousQuestion, pick);
}

function physicsAnswer(lang: Lang, question: string, followUp: boolean) {
  const gravity = /(แรงโน้มถ่วง|gravity)/i.test(question);
  if (lang === "th") {
    if (gravity) {
      return followUp
        ? "ต่อจากเมื่อกี้ นะ ที่คนในลิฟต์ตกแล้วรู้สึกไร้น้ำหนัก เพราะทั้งคนทั้งลิฟต์ถูกเร่งลงพร้อมกัน ไม่ได้แปลว่าแรงโน้มถ่วงหายไป"
        : "แรงโน้มถ่วงแบบสั้น ๆ คือมวลต่างดึงดูดกัน นิวตันใช้อธิบายวงโคจรทั่วไปได้ดี ส่วนไอน์สไตน์บอกว่าจริง ๆ แล้วมวลทำให้กาลอวกาศโค้ง แสงเลยเบนใกล้ดาวฤกษ์ได้";
    }
    if (/(ควอนตัม|quantum)/i.test(question)) {
      return "ควอนตัมไม่ได้แปลว่าทุกอย่างมั่ว นะ มันบอกว่าก่อนวัด ระบบมีได้หลายความเป็นไปได้ พอวัดแล้วเราได้ผลหนึ่งค่าตามความน่าจะเป็น";
    }
    return `เรื่องนี้ตอบได้ ถ้าเล่าโจทย์มาอีกนิด เช่น สเกลหรือสิ่งที่อยากรู้ ฉันจะไล่ให้ทีละขั้น`;
  }
  if (gravity) {
    return "Gravity is masses attracting. Newton covers ordinary orbits; Einstein's version is curved spacetime, which is why light bends near a star.";
  }
  return "Give me the scale or the thing you want predicted, and I'll walk through it.";
}

function mathAnswer(lang: Lang) {
  if (lang === "th") {
    return `ส่งโจทย์หรือตัวเลขมาได้เลย เดี๋ยวไล่ทีละขั้นให้ ไม่ต้องเกริ่นยาว`;
  }
  return `Send the equation or numbers and I'll walk through it.`;
}

function codeAnswer(lang: Lang, question: string) {
  const luau = /luau|lua|roblox/i.test(question);
  if (lang === "th") {
    return luau
      ? "ถ้าเป็น Luau ใน Roblox ให้เซิร์ฟเวอร์เป็นคนตัดสินของสำคัญ แล้วใช้ RemoteEvent ตอนต้องคุยข้ามฝั่ง\n```luau\nlocal Players = game:GetService(\"Players\")\nPlayers.PlayerAdded:Connect(function(player)\n\tprint(player.Name .. \" joined\")\nend)\n```\nมีโค้ดอยู่แล้วก็แปะมาได้ เดี๋ยวดูให้"
      : "บอกมาได้เลยว่าอยากให้ฟังก์ชันรับอะไรแล้วคืนอะไร เดี๋ยวเขียนหรือไล่บั๊กให้";
  }
  return luau
    ? "In Roblox Luau, keep important state on the server and use RemoteEvent across the boundary. Paste your code if you want a review."
    : "Tell me the inputs and outputs, and I'll write or debug it.";
}

function robloxAnswer(lang: Lang, question: string, mapContext?: NovaMapContext) {
  if (lang === "th") {
    const extra = mapContext?.fileName ? ` ไฟล์ ${mapContext.fileName} เชื่อมอยู่แล้วด้วย` : "";
    if (/(เอกสาร|docs|documentation|ติดตั้ง|setup|ล่าสุด|คืออะไร)/i.test(question)) {
      return `Roblox Studio คือโปรแกรมสร้างและเทสแมพ ใช้ได้ทั้งบน Windows กับ Mac${extra}`;
    }
    return `ของที่ผู้เล่นเห็นไว้ใน Workspace ส่วนกฎเกมให้เซิร์ฟเวอร์เป็นคนตัดสิน${extra}`;
  }
  return "Keep visible parts in Workspace, rules on the server, and never let the client decide rewards.";
}

function blenderAnswer(lang: Lang) {
  if (lang === "th") {
    return "ถ้าจะปั้นของไปลง Roblox เริ่มจากสเกลจริงก่อน ประมาณ 0.28 เมตรต่อหนึ่ง stud แล้วค่อยเก็บขอบกับชื่อไฟล์ให้ทีมประกอบต่อได้";
  }
  return "For Roblox, start at real scale, about 0.28 meters per stud, then clean the silhouette and names before export.";
}

function designAnswer(lang: Lang) {
  if (lang === "th") {
    return "เกมที่ติดมือมักมีอย่างหนึ่งที่ผู้เล่นทำซ้ำแล้วรู้สึกเก่งขึ้น และฉากต้องอ่านทางไปต่อได้ในไม่กี่วินาที";
  }
  return "A sticky game gives the player one action that feels better with practice, and a scene they can read in a few seconds.";
}

function storyAnswer(lang: Lang) {
  if (lang === "th") {
    return "เรื่องที่คนจำได้มักมีคนที่อยากได้อะไรสักอย่าง แล้วมีราคาที่ต้องจ่ายเพิ่มขึ้นเรื่อย ๆ อยากให้ตัวเอกเป็นใคร";
  }
  return "A story people remember usually has someone who wants something, and a cost that keeps rising. Who's the lead?";
}

function generalAnswer(
  lang: Lang,
  question: string,
  botName: string,
  memory: { userName: string; facts: string[] },
  followUp: boolean,
  previousQuestion: string,
  pick: <T>(items: T[]) => T,
) {
  if (lang === "th") {
    if (followUp && previousQuestion) {
      return `ต่อจากเรื่อง “${clip(previousQuestion, 50)}” นะ ${pick(["ถ้ายังคาใจตรงไหน ชี้มาได้เลย", "อยากให้ลงลึกอีกนิดก็บอกได้"])}`;
    }
    if (isCasualChat(question)) {
      return pick(["อ๋อ ได้ เล่าต่อดิ", "ว่ามา นะ ฟังอยู่", "ได้เลย มีอะไรอีก"]);
    }
    if (/(คืออะไร|what is|อธิบาย|ค้นหา|อากาศ)/i.test(question)) {
      return `เรื่องนี้ฉันเปิดดูให้แล้ว เดี๋ยวสรุปสั้น ๆ จากที่เจอ`;
    }
    return pick([
      `ได้ เรื่องนี้คุยต่อได้ ถ้าอยากได้มุมปฏิบัติหรือมุมลึกกว่านี้ บอกมา`,
      `${memory.userName ? `${memory.userName} ` : ""}ได้ เดี๋ยวไล่ให้สั้น ๆ`,
    ]);
  }
  if (followUp && previousQuestion) return `Continuing from “${clip(previousQuestion, 50)}”. Point at the part that still feels fuzzy.`;
  if (isCasualChat(question)) return pick(["Yeah, I'm listening.", "Go on."]);
  return `I can take “${clip(question, 70)}” from here. Want the short version or the deeper one?`;
}

function buildMapIdea(question: string, lang: Lang, pick: <T>(items: T[]) => T) {
  const cyber = /(อนาคต|นีออน|ไซไฟ|ไซเบอร์|พังก์|cyber|sci-?fi|neon|punk)/i.test(question);
  const horror = /(สยอง|horror|มืด)/i.test(question);
  const fantasy = /(แฟนตาซี|เวท|fantasy|ปราสาท)/i.test(question);
  const name = cyber ? "เมืองนีออนลอยฟ้า" : horror ? "สถานีร้างกลางหมอก" : fantasy ? "วิหารแสงโบราณ" : "เส้นทางทดสอบผู้เล่น";
  const prompt = cyber
    ? "Obby ลอยฟ้าในเมืองไซเบอร์พังก์ มีจุดเซฟ แสงนีออน ฝนบาง ๆ และทางแยกที่อ่านทิศได้ในสามวินาที"
    : horror
      ? "แมพสยองขวัญในสถานีร้าง มีหมอก แสงกะพริบ และจุดปลอดภัยที่ผู้เล่นจำทางได้"
      : fantasy
        ? "แมพแฟนตาซีในวิหารโบราณ มีสะพานหิน แสงเวท และห้องปริศนาก่อนถึงยอด"
        : "Obby อ่านง่าย มีจุดเกิด จุดเซฟ และจังหวะกระโดดที่ไต่ระดับทีละช่วง";
  const reply =
    lang === "th"
      ? `${pick([
          cyber
            ? "ไซเบอร์พังก์นี่เข้าทางเลย เมืองฝนนีออน มีจุดเซฟตามป้ายไฟ และทางแยกที่มองแล้วรู้ทันที"
            : "ได้ ทางเดินอ่านง่าย มีจุดเซฟเป็นช่วง และมีจุดจำหนึ่งจุดที่มองเห็นเกือบทั้งแมพ",
        ])}\nMAP_IDEA: ${name} | ${prompt}`
      : `${
          cyber
            ? "Cyberpunk works: a rainy neon city, checkpoint signs, and forks you can read at a glance."
            : "I'd keep the route readable, with staged checkpoints and one landmark you can see from almost anywhere."
        }\nMAP_IDEA: ${name} | ${prompt}`;
  return { name, prompt, reply };
}

function weaveSources(reply: string, sources: NovaSource[], lang: Lang, question: string) {
  if (!sources.length || isCasualChat(question)) return reply;
  const ranked = [...sources].sort((a, b) => Number(/create\.roblox\.com\/docs/i.test(b.url)) - Number(/create\.roblox\.com\/docs/i.test(a.url)));
  const fact = ranked.map((source) => paraphraseSource(source)).find((item) => item && sharesTopic(item, question) && looksLikeFact(item));
  if (!fact) return reply;
  if (lang === "th") return `${reply} ${fact}`.replace(/\s+/g, " ").trim();
  return `${reply} ${fact}`.replace(/\s+/g, " ").trim();
}

function looksLikeFact(text: string) {
  if (text.length < 48) return false;
  if (/imagine|platform|download|store|community|millions of people/i.test(text)) return false;
  return /[.!?]|คือ|ใช้|มี|เป็น|ได้|สร้าง|ติดตั้ง/.test(text);
}

function weatherReply(sources: NovaSource[], lang: Lang) {
  const hit = sources.find((source) => /อุณหภูมิ|°C|open-meteo/i.test(`${source.snippet} ${source.excerpt || ""} ${source.url}`));
  const fact = cleanFact(hit?.snippet || hit?.excerpt || "");
  if (!fact) return "";
  return lang === "th" ? fact : `Bangkok right now: ${fact}`;
}

function paraphraseSource(source: NovaSource) {
  const raw = cleanFact(source.excerpt || source.snippet || "");
  const title = cleanFact(source.title || "");
  if (raw.length < 40) return "";
  if (title && (raw === title || raw.startsWith(title.slice(0, Math.min(title.length, 28))))) return "";
  if (/documentation index|for agents|เนื้อหานี้|สารบัญ|documentation|เมนูหลัก|ข้ามไปเนื้อหา|make anything you can imagine|log in to roblox|unlock your imagination|ultimate platform|free download|microsoft store/i.test(raw)) {
    return "";
  }
  const sentence = raw.split(/(?<=[.!?。])\s+/)[0] || raw;
  return sentence.slice(0, 120);
}

function sharesTopic(fact: string, question: string) {
  const tokens = [...question.toLowerCase().matchAll(/[\p{L}\p{N}]{3,}/gu)].map((match) => match[0]);
  const hay = fact.toLowerCase();
  return tokens.some((token) => hay.includes(token) || (token.length > 6 && hay.includes(token.slice(0, 4))));
}

function cleanFact(text: string) {
  return text
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/[#*_`>\[\]|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);
}

function avoidRepeatOpening(reply: string, lastAssistant: string, lang: Lang) {
  const opening = reply.slice(0, 18);
  if (opening && lastAssistant.startsWith(opening)) {
    return lang === "th" ? `อืม ${reply}` : `Okay, ${reply}`;
  }
  return reply;
}

function makePicker(messages: NovaTurn[], lastAssistant: string) {
  const seed = messages.length + lastAssistant.length;
  return function pick<T>(items: T[]) {
    if (!items.length) throw new Error("empty_pick");
    return items[seed % items.length] as T;
  };
}

function clip(text: string, max = 140) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}
