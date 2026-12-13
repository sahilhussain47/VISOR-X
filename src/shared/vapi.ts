export interface VapiToolCallItem {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

/**
 * Normalizes Indian local numbers (10-digit) or international numbers into E.164 format.
 * Returns null if the phone number is empty or invalid.
 */
export function normalizeToE164(
  raw: string,
  defaultCountryCode = '+91'
): string | null {
  const cleaned = raw.trim().replace(/[\s()-]/g, '');
  if (!cleaned) return null;

  if (cleaned.startsWith('+')) {
    const digits = cleaned.slice(1);
    if (!/^[1-9]\d{6,14}$/.test(digits)) return null;
    return `+${digits}`;
  }

  const digitsOnly = cleaned.replace(/\D/g, '');
  if (/^[6-9]\d{9}$/.test(digitsOnly)) {
    const cc = defaultCountryCode.startsWith('+')
      ? defaultCountryCode
      : `+${defaultCountryCode}`;
    return `${cc}${digitsOnly}`;
  }
  if (/^0[6-9]\d{9}$/.test(digitsOnly)) {
    const cc = defaultCountryCode.startsWith('+')
      ? defaultCountryCode
      : `+${defaultCountryCode}`;
    return `${cc}${digitsOnly.slice(1)}`;
  }
  if (/^91[6-9]\d{9}$/.test(digitsOnly)) {
    return `+${digitsOnly}`;
  }
  if (/^[1-9]\d{9,14}$/.test(digitsOnly)) {
    return `+${digitsOnly}`;
  }
  return null;
}

/**
 * Extracts the latest patient/user message text from a Vapi Custom LLM
 * OpenAI-compatible `messages` array.
 */
export function extractLatestUserUtteranceFromChatMessages(
  messages: Array<{ role?: string; content?: unknown }>
): string {
  if (!Array.isArray(messages)) return '';
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg?.role !== 'user') continue;
    if (typeof msg.content === 'string') {
      const trimmed = msg.content.trim();
      if (trimmed) return trimmed;
    } else if (Array.isArray(msg.content)) {
      const joined = msg.content
        .map((part) => {
          if (typeof part === 'string') return part;
          if (
            part &&
            typeof part === 'object' &&
            'text' in part &&
            typeof (part as { text?: unknown }).text === 'string'
          ) {
            return (part as { text: string }).text;
          }
          return '';
        })
        .join(' ')
        .trim();
      if (joined) return joined;
    }
  }
  return '';
}

function parseToolArgs(rawArgs: unknown): Record<string, unknown> {
  if (rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)) {
    return rawArgs as Record<string, unknown>;
  }
  if (typeof rawArgs === 'string') {
    try {
      const parsed = JSON.parse(rawArgs);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

/**
 * Normalizes Vapi `tool-calls` (`toolCallList`, `toolWithToolCallList`) and
 * legacy `function-call` webhook payloads into a uniform array.
 */
export function extractVapiToolCalls(
  message: Record<string, unknown>
): VapiToolCallItem[] {
  const results: VapiToolCallItem[] = [];

  const toolCallList = message.toolCallList;
  if (Array.isArray(toolCallList)) {
    for (const item of toolCallList) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const fn = (obj.function as Record<string, unknown> | undefined) ?? undefined;
      const name = String(fn?.name ?? obj.name ?? '').trim();
      const id = String(obj.id ?? obj.toolCallId ?? `tc-${results.length + 1}`);
      if (!name) continue;
      results.push({
        id,
        name,
        arguments: parseToolArgs(fn?.arguments ?? obj.arguments ?? obj.parameters),
      });
    }
  }

  if (results.length === 0 && Array.isArray(message.toolWithToolCallList)) {
    for (const item of message.toolWithToolCallList) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const tc = (obj.toolCall as Record<string, unknown> | undefined) ?? obj;
      const fn = (tc.function as Record<string, unknown> | undefined) ?? undefined;
      const name = String(obj.name ?? fn?.name ?? tc.name ?? '').trim();
      const id = String(tc.id ?? obj.id ?? `tc-${results.length + 1}`);
      if (!name) continue;
      results.push({
        id,
        name,
        arguments: parseToolArgs(fn?.arguments ?? tc.parameters ?? tc.arguments),
      });
    }
  }

  if (results.length === 0 && message.functionCall && typeof message.functionCall === 'object') {
    const fc = message.functionCall as Record<string, unknown>;
    const name = String(fc.name ?? '').trim();
    if (name) {
      results.push({
        id: String(fc.id ?? 'fc-1'),
        name,
        arguments: parseToolArgs(fc.parameters ?? fc.arguments),
      });
    }
  }

  return results;
}

export function formatOpenAiChatCompletionResponse(
  content: string,
  model = 'visorx-gemini-receptionist'
) {
  return {
    id: `chatcmpl-vapi-${Date.now()}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content,
        },
        finish_reason: 'stop',
      },
    ],
  };
}

export function formatOpenAiSseChunks(
  content: string,
  model = 'visorx-gemini-receptionist'
): string[] {
  const id = `chatcmpl-vapi-${Date.now()}`;
  const created = Math.floor(Date.now() / 1000);
  const words = content.split(/(\s+)/).filter((part) => part.length > 0);
  const frames: string[] = [];

  // Group into small natural chunks (4 tokens per SSE frame) for low-latency TTS synthesis
  for (let i = 0; i < words.length; i += 4) {
    const chunkText = words.slice(i, i + 4).join('');
    frames.push(
      `data: ${JSON.stringify({
        id,
        object: 'chat.completion.chunk',
        created,
        model,
        choices: [
          {
            index: 0,
            delta: i === 0 ? { role: 'assistant', content: chunkText } : { content: chunkText },
            finish_reason: null,
          },
        ],
      })}\n\n`
    );
  }

  frames.push(
    `data: ${JSON.stringify({
      id,
      object: 'chat.completion.chunk',
      created,
      model,
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
    })}\n\n`
  );
  frames.push('data: [DONE]\n\n');
  return frames;
}

export function buildVapiTransientAssistant(params: {
  hospitalName: string;
  greeting: string;
  serverUrl: string;
  customLlmBaseUrl: string;
  voiceId?: string;
}) {
  return {
    name: 'VISOR-X Hospital Receptionist',
    firstMessage: params.greeting,
    firstMessageMode: 'assistant-speaks-first',
    serverUrl: params.serverUrl,
    serverMessages: [
      'status-update',
      'transcript',
      'tool-calls',
      'end-of-call-report',
      'hang',
    ],
    transcriber: {
      provider: 'deepgram',
      model: 'nova-2',
      language: 'multi',
    },
    model: {
      provider: 'custom-llm',
      url: params.customLlmBaseUrl,
      model: 'visorx-gemini-receptionist',
      messages: [
        {
          role: 'system',
          content: `You are VISOR-X, the autonomous receptionist at ${params.hospitalName} (24x7 Helpline: +1 442 250 1119). Handle intake, scheduling, and immediate emergency escalation cleanly.`,
        },
      ],
    },
    voice: {
      provider: 'vapi',
      voiceId: params.voiceId || 'Neha',
    },
    silenceTimeoutSeconds: 30,
    maxDurationSeconds: 900,
    backgroundSound: 'off',
  };
}
