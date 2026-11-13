import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

import { useSession } from "@/features/auth/session";
import { api } from "@/lib/api";

export interface ScaleConfig {
  serial_enabled: boolean;
  baud_rate: number;
  data_bits: number;
  stop_bits: number;
  parity: "none" | "even" | "odd";
  poll_command: string;
  reading_unit: "kg" | "g";
  stable_readings: number;
  prompt_for_loose: boolean;
  embedded_enabled: boolean;
  embedded_prefixes: string;
  item_code_length: number;
  embedded_value: "weight" | "price";
  value_decimals: number;
}

export function useScaleConfig() {
  const session = useSession();
  return useQuery({
    queryKey: session.key("hardware", "scale"),
    queryFn: () => api<ScaleConfig>("/hardware/scale/"),
    staleTime: 300_000,
    enabled: session.can("pos.sell"),
  });
}

/** Units sold by weight/volume: adding one of these asks for the weight. */
export const LOOSE_UNITS = new Set(["KG", "G", "L", "ML"]);

// ---- Web Serial (Chrome/Edge). Minimal typings: not in TypeScript's DOM lib yet.
interface SerialPortLike {
  open(o: { baudRate: number; dataBits?: number; stopBits?: number; parity?: string }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  getInfo?(): { usbVendorId?: number; usbProductId?: number };
}
interface SerialLike {
  requestPort(): Promise<SerialPortLike>;
  getPorts(): Promise<SerialPortLike[]>;
}
const serial = (): SerialLike | undefined => (navigator as unknown as { serial?: SerialLike }).serial;

export interface ScaleState {
  supported: boolean;
  connected: boolean;
  connecting: boolean;
  /** Latest reading, always in kg */
  kg: number | null;
  stable: boolean;
  raw: string;
  error: string | null;
}

/**
 * One shared scale connection for the whole app (POS and settings see the same live reading).
 * Parses any line containing a number, e.g. "ST,GS,+0001.250kg", "  1.250 kg", "001250".
 */
const scale = (() => {
  let state: ScaleState = { supported: !!serial(), connected: false, connecting: false, kg: null, stable: false, raw: "", error: null };
  const listeners = new Set<() => void>();
  let port: SerialPortLike | null = null;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let poll: number | undefined;
  let same = 0;
  let cfg: ScaleConfig | null = null;
  let autoTried = false;

  const set = (patch: Partial<ScaleState>) => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  };

  const parse = (line: string) => {
    const m = line.match(/[-+]?\s*\d+(?:\.\d+)?/);
    if (!m) return;
    let value = Number(m[0].replace(/\s/g, ""));
    if (!Number.isFinite(value)) return;
    const unitIsGrams = /\d\s*g\b/i.test(line) && !/kg/i.test(line);
    if (unitIsGrams || (cfg?.reading_unit === "g" && !/kg/i.test(line))) value /= 1000;
    const kg = Math.round(value * 1000) / 1000;
    same = kg === state.kg ? same + 1 : 1;
    // Scales that flag stability send ST (stable) / US (unstable); otherwise repeat-count decides
    const flag = /^\s*(ST|US)/i.exec(line)?.[1]?.toUpperCase();
    const stable = flag ? flag === "ST" : same >= (cfg?.stable_readings ?? 3);
    set({ kg, stable, raw: line.trim().slice(0, 40), error: null });
  };

  const command = (c: string) =>
    new TextEncoder().encode(c.replace(/\\x([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\r/g, "\r").replace(/\\n/g, "\n"));

  async function open(p: SerialPortLike) {
    if (!cfg) return;
    set({ connecting: true, error: null });
    try {
      await p.open({ baudRate: cfg.baud_rate, dataBits: cfg.data_bits, stopBits: cfg.stop_bits, parity: cfg.parity });
      port = p;
      set({ connected: true, connecting: false });
      if (cfg.poll_command && p.writable) {
        const writer = p.writable.getWriter();
        const bytes = command(cfg.poll_command);
        poll = window.setInterval(() => void writer.write(bytes).catch(() => {}), 400);
      }
      void readLoop(p);
    } catch (e) {
      set({ connecting: false, connected: false, error: e instanceof Error ? e.message : String(e) });
    }
  }

  async function readLoop(p: SerialPortLike) {
    const decoder = new TextDecoder();
    let buffer = "";
    while (p.readable && port === p) {
      reader = p.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/[\r\n\x02\x03]+/);
          buffer = lines.pop() ?? "";
          lines.filter(Boolean).forEach(parse);
          if (buffer.length > 200) buffer = buffer.slice(-60); // scale without line endings
        }
      } catch (e) {
        set({ error: e instanceof Error ? e.message : String(e) });
        break;
      } finally {
        reader.releaseLock();
      }
    }
  }

  return {
    get: () => state,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    configure(next: ScaleConfig) {
      cfg = next;
      // Re-open a port the user already allowed (no prompt needed)
      if (!autoTried && !port && next.serial_enabled && serial()) {
        autoTried = true;
        void serial()!.getPorts().then((ports) => {
          if (ports[0] && !port) void open(ports[0]);
        });
      }
    },
    /** Needs a click (browser asks the user to pick the scale's port once) */
    async connect() {
      const s = serial();
      if (!s) return set({ error: "This browser cannot talk to a scale. Use Chrome or Edge on the computer." });
      try {
        const p = await s.requestPort();
        await this.disconnect();
        await open(p);
      } catch (e) {
        if (e instanceof DOMException && e.name === "NotFoundError") return; // user cancelled the picker
        set({ error: e instanceof Error ? e.message : String(e) });
      }
    },
    async disconnect() {
      window.clearInterval(poll);
      const p = port;
      port = null;
      try {
        await reader?.cancel();
      } catch {
        /* already closed */
      }
      await p?.close().catch(() => {});
      set({ connected: false, kg: null, stable: false, raw: "" });
    },
  };
})();

export const scaleDevice = scale;

/** Live scale state; pass the config so the connection uses the saved serial settings. */
export function useScale(config?: ScaleConfig) {
  if (config) scale.configure(config);
  return useSyncExternalStore(scale.subscribe, scale.get);
}
