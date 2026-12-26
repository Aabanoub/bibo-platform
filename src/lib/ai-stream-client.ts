export interface StreamActionItem {
  type: string;
  success: boolean;
  message: string;
  data?: any;
}

export interface StreamAiChatResult {
  reply: string;
  action: StreamActionItem | null;
  actions: StreamActionItem[];
  meta?: {
    provider?: string;
    model?: string;
    toolSteps?: number;
    strategy?: string;
  };
}

/**
 * Shared client helper for streaming `/api/ai` SSE events with graceful JSON fallback.
 */
export async function streamAiChat(params: {
  messages: { role: string; content: string }[];
  persona?: string;
  userName?: string;
  attachments?: File[];
  onStatus?: (statusText: string) => void;
  onDelta?: (partialText: string) => void;
}): Promise<StreamAiChatResult> {
  const payloadObj = {
    messages: params.messages,
    persona: params.persona || 'executive-assistant',
    userName: params.userName,
    stream: true,
  };

  let res: Response;
  if (params.attachments && params.attachments.length > 0) {
    const formData = new FormData();
    formData.append('payload', JSON.stringify(payloadObj));
    for (const file of params.attachments) {
      formData.append('files', file, file.name);
    }
    res = await fetch('/api/ai', {
      method: 'POST',
      body: formData,
    });
  } else {
    res = await fetch('/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payloadObj),
    });
  }

  const contentType = res.headers.get('content-type') || '';

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || `AI request failed (${res.status})`);
  }

  // Fallback if response is plain JSON
  if (!contentType.includes('text/event-stream') || !res.body) {
    const data = await res.json();
    const actions: StreamActionItem[] = Array.isArray(data.actions)
      ? data.actions
      : data.action
      ? [data.action]
      : [];
    return {
      reply: data.reply || 'Done.',
      action: data.action || null,
      actions,
      meta: data.meta,
    };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let accumulated = '';
  let finalPayload: StreamAiChatResult | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split('\n\n');
    buffer = frames.pop() ?? '';

    for (const frame of frames) {
      const line = frame
        .split('\n')
        .find((l) => l.startsWith('data:'));
      if (!line) continue;

      const jsonStr = line.slice(5).trim();
      if (!jsonStr) continue;

      try {
        const evt = JSON.parse(jsonStr);
        if (evt.type === 'status' && typeof evt.text === 'string') {
          params.onStatus?.(evt.text);
        } else if (evt.type === 'delta' && typeof evt.text === 'string') {
          accumulated += evt.text;
          params.onDelta?.(accumulated);
        } else if (evt.type === 'error') {
          throw new Error(evt.error || 'AI stream failed');
        } else if (evt.type === 'done') {
          const actions: StreamActionItem[] = Array.isArray(evt.actions)
            ? evt.actions
            : evt.action
            ? [evt.action]
            : [];
          finalPayload = {
            reply: evt.reply || accumulated || 'Done.',
            action: evt.action || null,
            actions,
            meta: evt.meta,
          };
        }
      } catch (err) {
        if (err instanceof Error && err.message !== 'Unexpected end of JSON input') {
          if (jsonStr.includes('"type":"error"')) throw err;
        }
      }
    }
  }

  return (
    finalPayload || {
      reply: accumulated || 'Done.',
      action: null,
      actions: [],
    }
  );
}
