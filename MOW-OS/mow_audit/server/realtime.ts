import type { Response } from 'express';

interface SseClient {
  id: string;
  res: Response;
  channel: string;
}

const clients = new Set<SseClient>();

export function registerSseClient(res: Response, channel = 'all'): () => void {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const client: SseClient = {
    id: Math.random().toString(36).slice(2),
    res,
    channel,
  };
  clients.add(client);

  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, channel })}\n\n`);

  const keepAlive = setInterval(() => {
    try {
      res.write(`: ping\n\n`);
    } catch {
      clearInterval(keepAlive);
      clients.delete(client);
    }
  }, 25000);

  return () => {
    clearInterval(keepAlive);
    clients.delete(client);
  };
}

export function broadcastEvent(event: string, data: unknown, targetChannel = 'all'): void {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of clients) {
    if (targetChannel === 'all' || client.channel === 'all' || client.channel === targetChannel) {
      try {
        client.res.write(payload);
      } catch {
        clients.delete(client);
      }
    }
  }
}
