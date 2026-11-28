import { createHash, randomBytes } from "node:crypto";
import { request as httpRequest, type IncomingMessage } from "node:http";
import type { Socket } from "node:net";
import { AsyncLocalStorage } from "node:async_hooks";

const sessions = new AsyncLocalStorage<string>();
const nativeFetch = globalThis.fetch.bind(globalThis);
const NativeWebSocket = globalThis.WebSocket;

export const rawFetch = nativeFetch;
export const OWNER_EMAIL = "owner@example.com";
export const OWNER_PASSWORD = "password-password";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

install();

export async function signInOwner(control: string): Promise<string> {
  const setup = await nativeFetch(`${control}/api/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: OWNER_EMAIL,
      display_name: "Owner",
      password: OWNER_PASSWORD,
    }),
  });
  if (setup.status !== 201 && setup.status !== 409) {
    throw new Error(`setup failed ${setup.status}: ${await setup.text()}`);
  }
  return login(control, OWNER_EMAIL, OWNER_PASSWORD);
}

export async function login(control: string, email: string, password: string): Promise<string> {
  const response = await nativeFetch(`${control}/api/session`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (response.status !== 200) {
    throw new Error(`login failed ${response.status}: ${await response.text()}`);
  }
  return cookiePair(response);
}

export function withSession<T>(cookie: string, fn: () => Promise<T>): Promise<T> {
  return sessions.run(cookie, fn);
}

export async function runSignedIn<T>(control: string, fn: () => Promise<T>): Promise<T> {
  return withSession(await signInOwner(control), fn);
}

function install(): void {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const cookie = sessions.getStore();
    if (cookie === undefined) {
      return nativeFetch(input, init);
    }
    const url = input instanceof Request ? input.url : String(input);
    if (!url.includes("/api/") && !url.includes("/ws/")) {
      return nativeFetch(input, init);
    }
    const headers = new Headers(init?.headers);
    if (input instanceof Request) {
      input.headers.forEach((value, key) => {
        if (!headers.has(key)) {
          headers.set(key, value);
        }
      });
    }
    if (!headers.has("cookie") && !headers.has("authorization")) {
      headers.set("cookie", cookie);
    }
    return nativeFetch(input, { ...init, headers });
  }) as typeof fetch;

  const Patched = function WebSocketPatch(url: string | URL, protocols?: string | string[]) {
    const cookie = sessions.getStore();
    if (cookie === undefined) {
      return new NativeWebSocket(url, protocols);
    }
    return openCookieSocket(String(url), cookie);
  };
  globalThis.WebSocket = Patched as unknown as typeof WebSocket;
}

function cookiePair(response: Response): string {
  const rows = response.headers.getSetCookie?.() ?? [];
  const raw = rows.find((row) => row.startsWith("mockrathon_session=")) ?? response.headers.get("set-cookie") ?? "";
  const pair = raw.split(";")[0]?.trim() ?? "";
  if (!pair.startsWith("mockrathon_session=")) {
    throw new Error("login response did not set mockrathon_session");
  }
  return pair;
}

function openCookieSocket(target: string, cookie: string): EventTarget & { close: () => void; readyState: number } {
  const targetUrl = new URL(target);
  const events = new EventTarget();
  const key = randomBytes(16).toString("base64");
  const handle: { readyState: number; close: () => void } = {
    readyState: 0,
    close() {
      socket?.destroy();
      handle.readyState = 3;
    },
  };
  let socket: Socket | undefined;
  let pending = Buffer.alloc(0);
  const req = httpRequest({
    protocol: targetUrl.protocol === "wss:" ? "https:" : "http:",
    hostname: targetUrl.hostname,
    port: targetUrl.port,
    path: `${targetUrl.pathname}${targetUrl.search}`,
    headers: {
      Connection: "Upgrade",
      Upgrade: "websocket",
      "Sec-WebSocket-Key": key,
      "Sec-WebSocket-Version": "13",
      Cookie: cookie,
    },
  });
  req.once("upgrade", (response: IncomingMessage, upgraded: Socket) => {
    const expected = createHash("sha1").update(key + WS_GUID).digest("base64");
    if (response.headers["sec-websocket-accept"] !== expected) {
      upgraded.destroy();
      events.dispatchEvent(new Event("error"));
      return;
    }
    socket = upgraded;
    handle.readyState = 1;
    events.dispatchEvent(new Event("open"));
    upgraded.on("data", (chunk: Buffer) => {
      pending = Buffer.concat([pending, chunk] as readonly Uint8Array[]);
      const parsed = parseFrames(pending);
      pending = Buffer.from(parsed.rest);
      for (const frame of parsed.frames) {
        if (frame.opcode === 0x1) {
          events.dispatchEvent(new MessageEvent("message", { data: frame.payload.toString("utf8") }));
        } else if (frame.opcode === 0x8) {
          upgraded.end();
        } else if (frame.opcode === 0x9) {
          upgraded.write(maskFrame(0x8a, frame.payload));
        }
      }
    });
    upgraded.on("error", () => events.dispatchEvent(new Event("error")));
    upgraded.on("close", () => {
      handle.readyState = 3;
    });
  });
  req.once("response", () => events.dispatchEvent(new Event("error")));
  req.once("error", () => events.dispatchEvent(new Event("error")));
  req.end();
  return Object.assign(events, handle);
}

function parseFrames(buffer: Buffer): { frames: { opcode: number; payload: Buffer }[]; rest: Buffer } {
  const frames: { opcode: number; payload: Buffer }[] = [];
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const opcode = buffer[offset] & 0x0f;
    const masked = (buffer[offset + 1] & 0x80) !== 0;
    let length = buffer[offset + 1] & 0x7f;
    let header = 2;
    if (length === 126) {
      if (offset + 4 > buffer.length) {
        break;
      }
      length = buffer.readUInt16BE(offset + 2);
      header = 4;
    } else if (length === 127) {
      if (offset + 10 > buffer.length) {
        break;
      }
      length = Number(buffer.readBigUInt64BE(offset + 2));
      header = 10;
    }
    const maskLen = masked ? 4 : 0;
    const start = offset + header + maskLen;
    if (start + length > buffer.length) {
      break;
    }
    const payload = Buffer.from(buffer.subarray(start, start + length));
    if (masked) {
      const mask = buffer.subarray(offset + header, offset + header + 4);
      for (let index = 0; index < payload.length; index += 1) {
        payload[index] ^= mask[index % 4];
      }
    }
    frames.push({ opcode, payload });
    offset = start + length;
  }
  return { frames, rest: buffer.subarray(offset) };
}

function maskFrame(opcode: number, payload: Buffer): Buffer {
  const mask = randomBytes(4);
  const frame = Buffer.alloc(6 + payload.length);
  frame[0] = opcode;
  frame[1] = 0x80 | payload.length;
  mask.copy(frame, 2);
  for (let index = 0; index < payload.length; index += 1) {
    frame[6 + index] = payload[index] ^ mask[index % 4];
  }
  return frame;
}
