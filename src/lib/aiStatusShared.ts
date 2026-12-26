export type AiEngineStatus = {
  configured: boolean;
  live: boolean;
  mode?: "fallback" | "configured";
  latencyMs?: number;
  checkedAt: string;
  error?: string;
};

export type AiStatusPayload = {
  grok: AiEngineStatus;
  codex: AiEngineStatus;
  checkedAt: string;
};
