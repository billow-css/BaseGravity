import { randomBytes, randomUUID } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';

const secret = () => randomBytes(24).toString('base64url');

// One BaseGravity window owns the session. Pairing and client credentials are distinct.
export class WorkBridge {
  #socket;
  #token;
  #pending;
  #code = secret();
  #ws = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });

  constructor(host, onLeave) {
    this.host = host;
    this.onLeave = onLeave;
  }

  get pairing() { return this.host.split(':')[1] + ':' + this.#code; }
  get connected() { return this.#socket?.readyState === WebSocket.OPEN; }
  authorized(header) { return this.connected && header === 'Bearer ' + this.#token; }

  upgrade(request, socket, head) {
    const h = request.headers;
    const origin = ['null', 'file://', 'http://' + this.host].includes(h.origin);
    if (this.#socket || !origin || h.host !== this.host || request.url !== '/workspace' ||
        h['sec-websocket-protocol'] !== 'bg.' + this.#code) return socket.destroy();
    this.#ws.handleUpgrade(request, socket, head, peer => {
      this.#socket = peer;
      this.#code = secret();
      this.#token = secret();
      peer.on('message', (raw, binary) => {
        if (peer !== this.#socket || binary) return;
        let reply;
        try { reply = JSON.parse(raw.toString()); } catch { return this.close(); }
        if (this.#pending && reply?.id === this.#pending.id) this.#pending.finish(reply);
      });
      const lost = () => { if (peer === this.#socket) this.close(); };
      peer.on('close', lost);
      peer.on('error', lost);
      peer.send(JSON.stringify({ token: this.#token }));
    });
  }

  call(tool, args, signal) {
    if (!this.connected) throw new Error('BaseGravity 工作台未连接');
    if (this.#pending) throw new Error('上一项操作尚未完成，请顺序调用。');
    if (signal?.aborted) throw new Error('操作已取消');
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const cancel = () => finish({ error: '操作取消或超时，请核对工作台状态。' });
      const timer = setTimeout(cancel, 15000);
      const finish = ({ error, result }) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
        if (this.#pending?.id !== id) return;
        this.#pending = null;
        if (error) reject(new Error(String(error).slice(0, 2048)));
        else resolve(result);
      };
      this.#pending = { id, finish };
      signal?.addEventListener('abort', cancel, { once: true });
      this.#socket.send(JSON.stringify({ id, tool, args }), err => { if (err) cancel(); });
    });
  }

  close() {
    this.#pending?.finish({ error: '工作台已断开' });
    const peer = this.#socket;
    this.#socket = this.#token = null;
    peer?.terminate();
    if (peer) this.onLeave();
  }
}
