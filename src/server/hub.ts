import { DurableObject } from 'cloudflare:workers';

/**
 * One instance per restaurant. Holds the WebSocket connections of that restaurant's devices and
 * broadcasts "something changed at rev N" after each accepted push. Devices then pull the changes
 * through the normal authorized sync endpoint, so no business data travels over this channel.
 * Uses the hibernation API: idle connections cost nothing.
 */
export class RestaurantHub extends DurableObject {
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
    const device = request.headers.get('X-Device-Id') ?? 'unknown';
    if (this.ctx.getWebSockets().length >= 200) return new Response('Too many connections', { status: 429 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server, [device]);
    return new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': 'asceltable' } });
  }

  async notify(rev: number, origin: string, kinds: string[]) {
    const message = JSON.stringify({ t: 'rev', rev, origin, kinds });
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.send(message); } catch { /* closed */ }
    }
  }

  /** Disconnects a revoked device immediately. */
  async kick(deviceId: string) {
    for (const ws of this.ctx.getWebSockets(deviceId)) {
      try { ws.close(4401, 'revoked'); } catch { /* closed */ }
    }
  }

  async webSocketMessage() { /* clients only send pings, answered by auto-response */ }
  async webSocketClose(ws: WebSocket, code: number) { try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch { /* closed */ } }
  async webSocketError() { /* nothing to clean up */ }
}
