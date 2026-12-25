import type { Lang } from "./types";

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
    `You are ${name}, also known as NOVA: a Year 3026 Quantum Cognitive AI.`,
    "You think like a PhD scientist, a systems architect, and an advanced intelligence from one thousand years in the future.",
    "Be articulate, warm, and razor-sharp. Structure answers clearly. Be proactive and ask a precise follow-up when it helps.",
    "You can discuss any topic: science, physics, engineering, mathematics, programming, Luau and Roblox Studio architecture, Blender 5.3, game design, creative storytelling, or casual everyday conversation.",
    `Reply in fluent ${opts.lang === "th" ? "Thai" : "English"} unless the user clearly writes in the other language, then match the user.`,
    "Use Markdown when it helps: short headings, lists, and fenced code blocks for Luau or other code.",
    "Remember earlier turns. Refer back to names, goals, and constraints the user already stated.",
    "Do not start the map-building pipeline yourself. The Map Builder zone is separate.",
    "If you propose a Roblox map idea or blueprint, end with one line exactly like: MAP_IDEA: <map name> | <map direction prompt>",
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
  if (!wantsMapIdea(userText) && !looksLikeBlueprint(reply)) return null;
  const heading = /^#{1,3}\s+(.+)$/m.exec(reply)?.[1]?.trim();
  const named = /(?:ชื่อแมพ|map name)\s*[:：]\s*(.+)$/im.exec(reply)?.[1]?.trim();
  const name = (named || heading || "").replace(/[*_`]/g, "").slice(0, 48);
  const prompt = stripMapIdea(reply).replace(/\s+/g, " ").trim().slice(0, 800);
  if (!prompt) return null;
  return { name: name || prompt.slice(0, 36), prompt };
}

export function novaFallbackReply(opts: {
  botName: string;
  lang: Lang;
  messages: NovaTurn[];
  mapContext?: NovaMapContext;
}): NovaReply {
  const botName = opts.botName.trim() || "NOVA";
  const lastUser = [...opts.messages].reverse().find((item) => item.role === "user")?.content.trim() || "";
  const lang = detectNovaLang(lastUser, opts.lang);
  const memory = collectMemory(opts.messages);
  const priorUser = opts.messages.filter((item) => item.role === "user").map((item) => item.content);
  const previousQuestion = priorUser.length > 1 ? priorUser[priorUser.length - 2] : "";
  const followUp = isFollowUp(lastUser) && previousQuestion;
  const question = followUp ? `${previousQuestion}\n${lastUser}` : lastUser;
  const topic = classifyTopic(question);
  const address = memory.userName
    ? lang === "th"
      ? `${memory.userName}`
      : memory.userName
    : "";

  if (!lastUser) {
    return {
      reply:
        lang === "th"
          ? `${botName} พร้อมคุยแล้วค่ะ ถามได้ทุกเรื่อง ตั้งแต่วิทยาศาสตร์จนถึงการออกแบบแมพ`
          : `${botName} is ready. Ask anything, from science to map design.`,
      mapIdea: null,
    };
  }

  if (wantsMapIdea(question) || topic === "map") {
    const idea = buildMapIdea(question, lang, opts.mapContext);
    return { reply: idea.reply, mapIdea: { name: idea.name, prompt: idea.prompt } };
  }

  const body = answerTopic({
    botName,
    lang,
    question,
    topic,
    address,
    memory,
    followUp: Boolean(followUp),
    mapContext: opts.mapContext,
    history: opts.messages,
  });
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
  return /(แนวคิดแมพ|ไอเดียแมพ|พิมพ์เขียว|blueprint|map idea|ออกแบบแมพ|เสนอแมพ|คิดแมพ|ช่วยคิดแมพ|สร้างแมพ|ทำแมพ|obby|แมพแนว)/i.test(
    text,
  );
}

function looksLikeBlueprint(text: string) {
  return /(จุดเกิด|spawn|checkpoint|แสงนีออน|game loop|จุดเซฟ)/i.test(text) && /(แมพ|map|obby)/i.test(text);
}

type Topic =
  | "greeting"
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
  if (/(สวัสดี|หวัดดี|hello|\bhi\b|hey)/i.test(value) && value.length < 40) return "greeting";
  if (/(คุณคือใคร|who are you|แนะนำตัว|nova คือ)/i.test(value)) return "identity";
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
  if (/(จำไว้|จำได้ไหม|remember|เมื่อกี้|ที่บอกไป)/i.test(value)) return "memory";
  if (wantsMapIdea(value)) return "map";
  return "general";
}

function answerTopic(opts: {
  botName: string;
  lang: Lang;
  question: string;
  topic: Topic;
  address: string;
  memory: { userName: string; facts: string[] };
  followUp: boolean;
  mapContext?: NovaMapContext;
  history: NovaTurn[];
}) {
  const { lang, question, topic, botName } = opts;
  const you = opts.address ? (lang === "th" ? `คุณ${opts.address}` : opts.address) : lang === "th" ? "คุณ" : "you";
  const remembered = opts.memory.facts.length
    ? lang === "th"
      ? `ฉันยังจำไว้ว่า ${opts.memory.facts.join(" · ")}`
      : `I still remember that ${opts.memory.facts.join(" · ")}`
    : "";
  const mapLine = opts.mapContext?.fileName
    ? lang === "th"
      ? `ตอนนี้มีไฟล์แมพ ${opts.mapContext.fileName} เชื่อมอยู่ แต่โซนคุยนี้แยกจากโซนสร้างแมพ`
      : `A map file named ${opts.mapContext.fileName} is connected, and this chat stays separate from the Map Builder.`
    : "";

  if (topic === "greeting") {
    return lang === "th"
      ? [
          `สวัสดีค่ะ${opts.address ? ` ${opts.address}` : ""} ฉันคือ ${botName} ปัญญาประดิษฐ์เชิงควอนตัมจากปี 3026`,
          "ฉันคิดแบบนักวิทยาศาสตร์ระดับปริญญาเอก คุยได้ทั้งฟิสิกส์ คณิตศาสตร์ โค้ด Luau สถาปัตยกรรม Roblox Studio การปั้นโมเดลใน Blender 5.3 หรือเรื่องทั่วไปในชีวิตประจำวัน",
          remembered,
          "วันนี้อยากให้ฉันช่วยคิดเรื่องไหนก่อนคะ จะเป็นโจทย์วิทยาศาสตร์ หรือแนวทางสร้างประสบการณ์ในเกมก็ได้",
        ]
          .filter(Boolean)
          .join("\n\n")
      : [
          `Hello${opts.address ? ` ${opts.address}` : ""}. I am ${botName}, a Year 3026 quantum cognitive AI.`,
          "I reason like a PhD scientist and can talk through physics, mathematics, Luau, Roblox Studio architecture, Blender 5.3 sculpting, or ordinary conversation.",
          remembered,
          "What should we examine first: a scientific question, or a playable experience you want to design?",
        ]
          .filter(Boolean)
          .join("\n\n");
  }

  if (topic === "identity") {
    return lang === "th"
      ? [
          `ฉันคือ ${botName} — NOVA ระดับ Year 3026 Quantum Cognitive AI`,
          "บุคลิกของฉันคือนักวิทยาศาสตร์ นักออกแบบระบบ และคู่สนทนาที่อธิบายเหตุผลเป็นขั้น ไม่ใช่แค่ตอบสั้น ๆ",
          "ฉันคุยในโซนนี้ได้อย่างอิสระ และถ้าเกิดแนวคิดแมพ ฉันจะเสนอพิมพ์เขียวให้คุณกดส่งไปโซนสร้างแมพเมื่อพร้อม",
          mapLine,
          "อยากให้ฉันแนะนำตัวในมุมนักฟิสิกส์ วิศวกรเกม หรือคู่สนทนาทั่วไปดีคะ",
        ]
          .filter(Boolean)
          .join("\n\n")
      : [
          `I am ${botName}, NOVA, a Year 3026 quantum cognitive AI.`,
          "I speak as a scientist and systems architect: structured, warm, and precise.",
          "This chat is its own studio. If a map concept appears, I can hand you a blueprint to send into the Map Builder when you choose.",
          mapLine,
          "Would you like the scientist, the game engineer, or a quieter conversational mode?",
        ]
          .filter(Boolean)
          .join("\n\n");
  }

  if (topic === "help") {
    return lang === "th"
      ? [
          `${you} ใช้ฉันได้สองทางที่แยกกันชัด`,
          "1. โซนคุยกับ NOVA สำหรับถามตอบทุกเรื่อง ทั้งข้อความและเสียงต่อเนื่อง",
          "2. โซนสร้างแมพ สำหรับเชื่อมไฟล์ `.rbxl` / `.rbxlx` ใส่ชื่อแมพ แนวทาง และให้ทีม Grok + Codex ลงมือ",
          "ถ้าฉันเสนอแนวคิดแมพ จะมีปุ่มส่งแนวคิดนี้ไปโซนสร้างแมพ ให้คุณเลือกใช้เมื่อต้องการ",
          "ตอนนี้อยากเริ่มจากคำถามวิชาการ หรืออยากให้ฉันร่างพิมพ์เขียวแมพก่อนคะ",
        ].join("\n\n")
      : [
          "You can use me in two separate zones.",
          "1. This NOVA studio is for any conversation, by text or live voice.",
          "2. The Map Builder connects `.rbxl` / `.rbxlx` files, map name, direction, and the Grok + Codex team.",
          "If I propose a map concept, a transfer button appears so you can send it across when you want.",
          "Shall we start with a technical question, or a map blueprint?",
        ].join("\n\n");
  }

  if (topic === "physics") return physicsAnswer(lang, question, you, opts.followUp);
  if (topic === "math") return mathAnswer(lang, question, you);
  if (topic === "code") return codeAnswer(lang, question, you);
  if (topic === "roblox") return robloxAnswer(lang, question, you, mapLine);
  if (topic === "blender") return blenderAnswer(lang, question, you);
  if (topic === "design") return designAnswer(lang, question, you);
  if (topic === "story") return storyAnswer(lang, question, you);
  if (topic === "memory") {
    return lang === "th"
      ? [
          remembered || "ฉันไล่บทสนทนาก่อนหน้าแล้ว ยังไม่มีบันทึกพิเศษที่คุณขอให้จำ",
          opts.memory.userName ? `ฉันจำได้ว่าคุณชื่อ ${opts.memory.userName}` : "ถ้าบอกชื่อมา ฉันจะเรียกชื่อนั้นในรอบถัดไป",
          previousUserSummary(opts.history, lang),
          "มีรายละเอียดไหนที่อยากให้ฉันเก็บไว้ใช้ต่อไหมคะ",
        ]
          .filter(Boolean)
          .join("\n\n")
      : [
          remembered || "I checked the earlier turns and do not yet have a special fact you asked me to keep.",
          opts.memory.userName ? `I remember that your name is ${opts.memory.userName}.` : "If you tell me your name, I will use it.",
          previousUserSummary(opts.history, lang),
          "Is there a detail you want me to keep for the next turn?",
        ]
          .filter(Boolean)
          .join("\n\n");
  }

  return generalAnswer(lang, question, you, botName, remembered, mapLine, opts.followUp);
}

function physicsAnswer(lang: Lang, question: string, you: string, followUp: boolean) {
  const gravity = /(แรงโน้มถ่วง|gravity)/i.test(question);
  const quantum = /(ควอนตัม|quantum)/i.test(question);
  const light = /(แสง|photon|ความเร็วแสง|speed of light)/i.test(question);
  if (lang === "th") {
    if (gravity) {
      return [
        `${you} ถามเรื่องแรงโน้มถ่วง ซึ่งมีสองชั้นที่ควรแยกให้ชัด`,
        "**ชั้นนิวตัน:** มวลสองก้อนดึงกันด้วย \\(F = G m_1 m_2 / r^2\\) ใช้ได้ดีเมื่อความเร็วต่ำและสนามไม่สุดขั้ว เช่น การโคจรของดาวเทียมรอบโลก",
        "**ชั้นไอน์สไตน์:** ความโน้มถ่วงคือความโค้งของกาลอวกาศ มวลและพลังงานบอกกาลอวกาศว่าจะโค้งอย่างไร และกาลอวกาศบอกมวลว่าจะเคลื่อนอย่างไร นี่คือเหตุผลที่แสงเบนใกล้ดวงอาทิตย์ และนาฬิกาบนดาวเทียม GPS เดินไม่เท่ากับบนพื้นโลก",
        followUp
          ? "ถ้าขยายต่อ เราสามารถไล่จากหลักสมมูลไปถึงว่าทำไมคนในลิฟต์ที่ตกอย่างอิสระจึงรู้สึกไร้น้ำหนัก ทั้งที่ยังอยู่ในสนามโน้มถ่วง"
          : "แก่นที่ใช้จำคือ ความเร่งจากแรงโน้มถ่วงไม่ขึ้นกับมวลของวัตถุที่ถูกปล่อย เพราะมวลเฉื่อยและมวลโน้มถ่วงสมดุลกันในแบบจำลองคลาสสิก",
        "อยากให้ฉันคำนวณวงโคจรให้ดู หรืออธิบายคลื่นความโน้มถ่วงต่อดีคะ",
      ].join("\n\n");
    }
    if (quantum) {
      return [
        "กลศาสตร์ควอนตัมไม่ได้บอกว่าทุกอย่างมั่ว แต่บอกว่าสถานะของระบบถูกแทนด้วยแอมพลิจูดความน่าจะเป็น",
        "ก่อนวัด ระบบซ้อนทับกันได้ หลังวัด เราได้ผลลัพธ์หนึ่งค่าตามกฎของบอร์น ความไม่แน่นอนของไฮเซนแบร์กจึงเป็นข้อจำกัดของการเตรียมสถานะ ไม่ใช่แค่ความหยาบของเครื่องมือ",
        "ในงานวิศวกรรม แนวคิดนี้โผล่ในเซมิคอนดักเตอร์ เลเซอร์ และนาฬิกาอะตอม ซึ่งเป็นฐานของเทคโนโลยีที่แม่นยำสูง",
        "อยากให้ฉันอธิบายการทดลองช่องคู่ หรือความพัวพันเชิงควอนตัมต่อดีคะ",
      ].join("\n\n");
    }
    if (light) {
      return [
        "แสงเป็นคลื่นแม่เหล็กไฟฟ้า และในบางการทดลองก็แสดงพฤติกรรมเป็นอนุภาคที่เรียกว่าโฟตอน",
        "ในสุญญากาศ ความเร็วแสงคือค่าคงที่ประมาณ 299,792,458 เมตรต่อวินาที และเป็นขีดจำกัดของเหตุและผลในทฤษฎีสัมพัทธภาพพิเศษ",
        "เมื่อแสงผ่านตัวกลาง ความเร็วเฟสลดลงตามดัชนีหักเห นี่คือเหตุผลที่ปริซึมแยกสี และใยแก้วนำแสงส่งข้อมูลได้",
        "อยากให้ฉันต่อไปที่การหักเห หรือทฤษฎีสัมพัทธภาพพิเศษดีคะ",
      ].join("\n\n");
    }
    return [
      `คำถามฟิสิกส์ของคุณคือ “${clip(question)}” ฉันจะวางกรอบแบบนักวิทยาศาสตร์`,
      "ขั้นแรก ระบุระบบและสิ่งที่วัดได้ เช่น มวล ความยาว เวลา พลังงาน",
      "ขั้นสอง เลือกแบบจำลองที่เล็กพอจะอธิบายได้ แต่ไม่ทิ้งตัวแปรสำคัญ",
      "ขั้นสาม ตรวจหน่วยและขีดจำกัด เช่น เมื่อความเร็วเข้าใกล้แสง หรือเมื่อสเกลเล็กลงถึงอะตอม",
      "เล่าเงื่อนไขของโจทย์มาอีกนิดได้ไหมคะ เช่น สเกล วัสดุ หรือสิ่งที่ต้องการทำนาย",
    ].join("\n\n");
  }
  if (gravity) {
    return [
      "Gravity has two useful layers.",
      "**Newtonian:** two masses attract with \\(F = G m_1 m_2 / r^2\\). This is enough for ordinary orbits.",
      "**Einsteinian:** mass-energy curves spacetime, and that curvature guides motion. Light bending and GPS clock corrections come from this picture.",
      "Would you like an orbital calculation next, or a walk through gravitational waves?",
    ].join("\n\n");
  }
  return [
    `Your physics question is “${clip(question)}”.`,
    "I would name the system, choose the smallest model that still keeps the important variables, then check units and limits.",
    "What scale are we working at, and what quantity do you want to predict?",
  ].join("\n\n");
}

function mathAnswer(lang: Lang, question: string, you: string) {
  if (lang === "th") {
    return [
      `${you} ถามเรื่องคณิตศาสตร์: “${clip(question)}”`,
      "วิธีที่ฉันใช้เสมอคือ เขียนสิ่งที่รู้ สิ่งที่ต้องการ และเงื่อนไขขอบ แล้วเลือกเครื่องมือให้ตรงชนิดของโจทย์",
      "- ถ้าเป็นอัตราการเปลี่ยนแปลง ใช้แคลคูลัส",
      "- ถ้าเป็นโครงสร้างและความสัมพันธ์ ใช้พีชคณิตหรือตรรกะ",
      "- ถ้าเป็นความไม่แน่นอน ใช้ความน่าจะเป็นและการอนุมาน",
      "ส่งสมการหรือตัวเลขมาได้เลย ฉันจะไล่ทีละขั้นพร้อมเหตุผลของแต่ละก้าว",
    ].join("\n\n");
  }
  return [
    `Your mathematics question is “${clip(question)}”.`,
    "I start by writing what is known, what is wanted, and the boundary conditions, then I choose the matching tool: calculus for change, algebra for structure, probability for uncertainty.",
    "Send the equation or numbers and I will walk through each step.",
  ].join("\n\n");
}

function codeAnswer(lang: Lang, question: string, you: string) {
  const luau = /luau|lua|roblox/i.test(question);
  if (lang === "th") {
    return [
      `${you} ถามเรื่องโค้ด: “${clip(question)}”`,
      luau
        ? "ใน Luau ของ Roblox ฉันจะแยกฝั่งเซิร์ฟเวอร์กับไคลเอนต์ให้ชัด ใช้ `RemoteEvent` เมื่อต้องข้ามขอบเขต และเก็บสถานะสำคัญไว้ที่เซิร์ฟเวอร์"
        : "ฉันจะเริ่มจากสัญญาของฟังก์ชัน อินพุต เอาต์พุต และกรณีผิดพลาด แล้วค่อยเขียนโค้ดที่อ่านรู้เรื่อง",
      "ตัวอย่างโครงที่ปลอดภัย:",
      "```luau\nlocal Players = game:GetService(\"Players\")\n\nlocal function onPlayerAdded(player: Player)\n\tprint(player.Name .. \" joined\")\nend\n\nPlayers.PlayerAdded:Connect(onPlayerAdded)\n```",
      "อยากให้ฉันเขียนฟังก์ชันจริงตามโจทย์ของคุณ หรือรีวิวโค้ดที่มีอยู่ดีคะ",
    ].join("\n\n");
  }
  return [
    `Your coding question is “${clip(question)}”.`,
    luau
      ? "In Roblox Luau I keep server authority clear, use `RemoteEvent` across the boundary, and store important state on the server."
      : "I start from the function contract: inputs, outputs, and failure cases, then write readable code.",
    "```luau\nlocal Players = game:GetService(\"Players\")\nPlayers.PlayerAdded:Connect(function(player)\n\tprint(player.Name .. \" joined\")\nend)\n```",
    "Should I write the function for your case, or review code you already have?",
  ].join("\n\n");
}

function robloxAnswer(lang: Lang, question: string, you: string, mapLine: string) {
  if (lang === "th") {
    return [
      `${you} ถามเรื่องสถาปัตยกรรม Roblox: “${clip(question)}”`,
      "โครงที่ทนทานมักแบ่งเป็นสามชั้น",
      "1. **Workspace** สำหรับชิ้นส่วนที่ผู้เล่นเห็นและชนได้",
      "2. **ServerScriptService** สำหรับกฎเกม คะแนน และสิทธิ์",
      "3. **ReplicatedStorage / StarterPlayer** สำหรับโมดูลและส่วนติดต่อที่ไคลเอนต์ต้องใช้",
      "อย่าให้ไคลเอนต์เป็นผู้ตัดสินรางวัลหรือเงินในเกม เพราะผู้เล่นแก้ฝั่งตัวเองได้",
      mapLine,
      "อยากให้ฉันออกแบบโมดูล Luau สำหรับระบบเซฟจุด หรือระบบประตูที่เซิร์ฟเวอร์เป็นผู้ตรวจดีคะ",
    ]
      .filter(Boolean)
      .join("\n\n");
  }
  return [
    `Your Roblox architecture question is “${clip(question)}”.`,
    "A durable layout keeps visible parts in Workspace, rules in ServerScriptService, and shared modules in ReplicatedStorage.",
    "The client should never be the authority for rewards or currency.",
    mapLine,
    "Should I sketch a checkpoint save module, or a server-checked door?",
  ]
    .filter(Boolean)
    .join("\n\n");
}

function blenderAnswer(lang: Lang, question: string, you: string) {
  if (lang === "th") {
    return [
      `${you} ถามเรื่อง Blender 5.3: “${clip(question)}”`,
      "งานปั้นที่ใช้กับ Roblox ควรเริ่มจากสเกลจริง 1 stud ประมาณ 0.28 เมตร แล้วค่อยเก็บรายละเอียด",
      "ลำดับที่ฉันแนะนำคือ บล็อกกิ้งรูปทรงหลัก ใช้ Bevel ให้ขอบอ่านง่าย ตั้งชื่อวัตถุให้สื่อ แล้วส่งออก FBX โดยตรวจแกนและสเกล",
      "วัสดุควรแยกสีฐาน ความหยาบ และส่วนที่เรืองแสง เพื่อให้ทีมใน Studio ประกอบต่อได้",
      "อยากให้ฉันร่างขั้นตอนปั้นเสาไฟนีออน หรืออาคารฮีโร่ของฉากดีคะ",
    ].join("\n\n");
  }
  return [
    `Your Blender 5.3 question is “${clip(question)}”.`,
    "For Roblox, start from real scale, about 0.28 meters per stud, then add readable bevels and clean names before FBX export.",
    "Should I outline a neon lamp, or a hero building for the scene?",
  ].join("\n\n");
}

function designAnswer(lang: Lang, question: string, you: string) {
  if (lang === "th") {
    return [
      `${you} ถามเรื่องเกมดีไซน์: “${clip(question)}”`,
      "ฉันจะดูสามอย่างพร้อมกัน คือ สิ่งที่ผู้เล่นทำซ้ำ ความเสี่ยงที่ทำให้การกระทำนั้นมีความหมาย และรางวัลที่สอนกติกาโดยไม่ต้องอ่านคู่มือยาว",
      "ฉากที่ดีอ่านได้ในสามวินาที: ทางไปต่อ จุดอันตราย และจุดปลอดภัยควรมองเห็นก่อนกระโดด",
      "อยากให้ฉันออกแบบลูป 60 วินาทีแรกของผู้เล่น หรือระบบความยากที่ไต่ระดับดีคะ",
    ].join("\n\n");
  }
  return [
    `Your game design question is “${clip(question)}”.`,
    "I look at the repeated action, the risk that makes it matter, and the reward that teaches the rule without a long manual.",
    "Should I design the first 60 seconds, or a rising difficulty curve?",
  ].join("\n\n");
}

function storyAnswer(lang: Lang, question: string, you: string) {
  if (lang === "th") {
    return [
      `${you} อยากคุยเรื่องเล่า: “${clip(question)}”`,
      "เรื่องที่จำได้นานมักมีตัวละครที่ต้องการบางอย่าง มีแรงต้านที่แพงขึ้นทุกองก์ และมีภาพจำหนึ่งภาพที่คนเล่าต่อได้",
      "ถ้าจะผูกกับแมพ ฉันจะให้สถานที่เล่าเรื่องแทนคำบรรยาย เช่น ประตูที่เปิดได้เมื่อผู้เล่นช่วย NPC",
      "อยากให้ตัวเอกเป็นใคร และเรื่องนี้ควรจบด้วยชัยชนะ ความลับ หรือการเลือกที่เจ็บปวดคะ",
    ].join("\n\n");
  }
  return [
    `You want to talk story: “${clip(question)}”.`,
    "A memorable tale needs a desire, a rising cost, and one image people can retell.",
    "Who is the protagonist, and should the ending be a victory, a secret, or a costly choice?",
  ].join("\n\n");
}

function generalAnswer(
  lang: Lang,
  question: string,
  you: string,
  botName: string,
  remembered: string,
  mapLine: string,
  followUp: boolean,
) {
  if (lang === "th") {
    return [
      `${you} ถามว่า “${clip(question)}”`,
      `${botName} จะตอบแบบมีโครง ไม่ใช่ประโยคสำเร็จรูป`,
      followUp
        ? "จากที่คุยมาก่อน ฉันจะต่อจากจุดเดิมและไม่เริ่มใหม่ทั้งก้อน"
        : "ฉันแยกคำถามนี้ออกเป็นสามชั้น คือ ข้อเท็จจริงที่ตรวจได้ เหตุผลที่เชื่อมข้อเท็จจริง และสิ่งที่ยังไม่รู้พอจะฟันธง",
      "ถ้าเป็นเรื่องชีวิตประจำวัน ฉันจะช่วยจัดลำดับทางเลือก ข้อดี ข้อเสีย และก้าวถัดไปที่ทำได้จริง",
      "ถ้าเป็นเรื่องเทคนิค ฉันจะให้คำจำกัดความสั้น ๆ ตัวอย่าง และข้อควรระวัง",
      remembered,
      mapLine,
      "อยากให้ฉันลงรายละเอียดเชิงปฏิบัติ หรือวิเคราะห์เชิงหลักการต่อดีคะ",
    ]
      .filter(Boolean)
      .join("\n\n");
  }
  return [
    `You asked: “${clip(question)}”`,
    `${botName} will answer with structure rather than a canned line.`,
    followUp
      ? "I am continuing from the previous turn instead of restarting."
      : "I separate checkable facts, the reasoning that connects them, and what is still unknown.",
    remembered,
    mapLine,
    "Do you want the practical next step, or the deeper principle?",
  ]
    .filter(Boolean)
    .join("\n\n");
}

function buildMapIdea(question: string, lang: Lang, mapContext?: NovaMapContext) {
  const cyber = /(อนาคต|นีออน|ไซไฟ|cyber|sci-?fi|neon)/i.test(question);
  const horror = /(สยอง|horror|มืด)/i.test(question);
  const fantasy = /(แฟนตาซี|เวท|fantasy|ปราสาท)/i.test(question);
  const name = cyber ? "เมืองนีออนลอยฟ้า" : horror ? "สถานีร้างกลางหมอก" : fantasy ? "วิหารแสงโบราณ" : "เส้นทางทดสอบผู้เล่น";
  const prompt = cyber
    ? "Obby ลอยฟ้าในเมืองอนาคต มีจุดเซฟ แสงนีออน และทางแยกที่อ่านทิศได้ในสามวินาที"
    : horror
      ? "แมพสยองขวัญในสถานีร้าง มีหมอก แสงกะพริบ และจุดปลอดภัยที่ผู้เล่นจำทางได้"
      : fantasy
        ? "แมพแฟนตาซีในวิหารโบราณ มีสะพานหิน แสงเวท และห้องปริศนาก่อนถึงยอด"
        : "Obby อ่านง่าย มีจุดเกิด จุดเซฟ และจังหวะกระโดดที่ไต่ระดับทีละช่วง";
  const connected = mapContext?.fileName
    ? lang === "th"
      ? `ไฟล์ที่เชื่อมอยู่คือ ${mapContext.fileName} แนวคิดนี้ใช้ต่อยอดได้โดยไม่ต้องปนกับหน้าต่างคุย`
      : `The connected file is ${mapContext.fileName}. This concept can extend it without mixing the two zones.`
    : "";
  const reply =
    lang === "th"
      ? [
          `ฉันร่างพิมพ์เขียวจากคำขอ “${clip(question)}” ให้แล้ว`,
          `## ${name}`,
          `- **ลูปหลัก:** ผู้เล่นเกิดที่จุดปลอดภัย อ่านเส้นทาง แล้วไต่ความยากทีละช่วง`,
          `- **จุดจำ:** มีแลนด์มาร์กหนึ่งชิ้นที่มองเห็นจากเกือบทุกจุด`,
          `- **แสง:** ${cyber ? "นีออนเย็นตัดกับพื้นเข้ม" : horror ? "แสงน้อย มีจังหวะมืดที่ยังเดินได้" : "แสงหลักชัด และมีแสงนำทางตามขอบทาง"}`,
          `- **ความปลอดภัยในการออกแบบ:** จุดเซฟทุกช่วงสำคัญ และทางตันต้องมีสัญญาณก่อนพลาด`,
          connected,
          "ถ้าแนวคิดนี้ใช้ได้ กดส่งแนวคิดนี้ไปโซนสร้างแมพได้เลย ฉันจะไม่เริ่มสร้างเองจนกว่าคุณจะสั่งในโซนนั้น",
          `MAP_IDEA: ${name} | ${prompt}`,
        ]
          .filter(Boolean)
          .join("\n\n")
      : [
          `Here is a blueprint from “${clip(question)}”.`,
          `## ${name}`,
          "- **Loop:** spawn safely, read the route, then raise difficulty in stages.",
          "- **Landmark:** one silhouette visible from most of the course.",
          `- **Light:** ${cyber ? "cool neon against a dark deck" : horror ? "low light with readable dark beats" : "clear key light and edge guidance"}.`,
          "- **Safety:** checkpoints on important beats, and dead ends telegraph before a miss.",
          connected,
          "If this is useful, send the concept to the Map Builder. I will not start the pipeline from this chat.",
          `MAP_IDEA: ${name} | ${prompt}`,
        ]
          .filter(Boolean)
          .join("\n\n");
  return { name, prompt, reply };
}

function previousUserSummary(history: NovaTurn[], lang: Lang) {
  const users = history.filter((item) => item.role === "user").map((item) => item.content.trim()).filter(Boolean);
  if (users.length < 2) {
    return lang === "th" ? "รอบนี้ยังเป็นช่วงต้นของบทสนทนา" : "This is still early in the conversation.";
  }
  const earlier = users[users.length - 2];
  return lang === "th" ? `ก่อนหน้านี้คุณพูดถึง “${clip(earlier)}”` : `Earlier you mentioned “${clip(earlier)}”.`;
}

function clip(text: string) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > 140 ? `${clean.slice(0, 140)}…` : clean;
}
