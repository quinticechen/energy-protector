// The Edge Function loads the official SDK through Deno's npm: imports, so it is not in node_modules.
// These are only the parts ai-labels uses, for type-checking under Node's tsc; not deployed.
declare module "npm:@anthropic-ai/sdk@1.25.0" {
  interface Message {
    model: string;
    stop_reason: string | null;
    content: { type: string; text?: string }[];
    usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null };
  }
  interface MessageRequest {
    model: string;
    max_tokens: number;
    betas: string[];
    fallbacks: "default";
    system: { type: "text"; text: string; cache_control?: { type: "ephemeral" } }[];
    messages: { role: "user"; content: string }[];
    output_config: { effort: "low" | "medium" | "high"; format: { type: "json_schema"; schema: Record<string, unknown> } };
  }
  export default class Anthropic {
    constructor(options: { apiKey: string; timeout: number; maxRetries: number });
    beta: { messages: { create(request: MessageRequest): Promise<Message> } };
    static AuthenticationError: new () => Error;
    static PermissionDeniedError: new () => Error;
    static RateLimitError: new () => Error;
  }
}
