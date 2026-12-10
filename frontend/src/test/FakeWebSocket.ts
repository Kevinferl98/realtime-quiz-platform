import { ServerMessage } from "../types/roomMessages";

/**
 * In-memory stand-in for the browser WebSocket. Tests drive it from the
 * "server" side with open(), receive(), fail() and serverClose(), and read
 * what the client sent from `sent`.
 */
export class FakeWebSocket {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSING = 2;
    static readonly CLOSED = 3;

    static instances: FakeWebSocket[] = [];

    static get last(): FakeWebSocket {
        const socket = FakeWebSocket.instances.at(-1);
        if (!socket) throw new Error("No WebSocket has been created");
        return socket;
    }

    readyState = FakeWebSocket.CONNECTING;
    sent: unknown[] = [];

    onopen: (() => void) | null = null;
    onmessage: ((event: { data: string }) => void) | null = null;
    onerror: (() => void) | null = null;
    onclose: (() => void) | null = null;

    constructor(readonly url: string) {
        FakeWebSocket.instances.push(this);
    }

    send(data: string): void {
        if (this.readyState !== FakeWebSocket.OPEN) {
            throw new Error("send() called on a socket that is not open");
        }
        this.sent.push(JSON.parse(data));
    }

    /** Client-initiated close: like a browser, the close event fires later. */
    close(): void {
        if (this.readyState === FakeWebSocket.CLOSED) return;
        this.readyState = FakeWebSocket.CLOSED;
        queueMicrotask(() => this.onclose?.());
    }

    open(): void {
        this.readyState = FakeWebSocket.OPEN;
        this.onopen?.();
    }

    receive(message: ServerMessage | { type: string }): void {
        this.onmessage?.({ data: JSON.stringify(message) });
    }

    fail(): void {
        this.onerror?.();
    }

    serverClose(): void {
        this.readyState = FakeWebSocket.CLOSED;
        this.onclose?.();
    }

    sentOfType(type: string): unknown[] {
        return this.sent.filter((m) => (m as { type: string }).type === type);
    }
}
