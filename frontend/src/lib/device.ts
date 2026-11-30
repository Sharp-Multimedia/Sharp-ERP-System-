/**
 * Local device identity. A random UUID generated once per browser and sent when the
 * device registers. Stage 6 moves this into IndexedDB alongside the offline queue.
 */

const KEY = "sharp.device";

interface DeviceRecord {
  identifier: string;
  /** orgId -> server device id, remembered after a successful registration. */
  registrations: Record<string, string>;
}

function newId() {
  // randomUUID is only exposed in secure contexts (https or localhost).
  if (window.isSecureContext && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // Fallback: RFC 4122 v4 from getRandomValues.
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** The storage key was renamed once: move the old record over so the counter stays registered. */
function adoptRenamedRecord() {
  if (localStorage.getItem(KEY)) return;
  for (const old of Object.keys(localStorage).filter((k) => k !== KEY && k.endsWith(".device"))) {
    const raw = localStorage.getItem(old) ?? "";
    if (!raw.includes('"identifier"') || !raw.includes('"registrations"')) continue;
    localStorage.setItem(KEY, raw);
    localStorage.removeItem(old);
    return;
  }
}

function load(): DeviceRecord {
  try {
    adoptRenamedRecord();
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DeviceRecord>;
      if (parsed.identifier) return { identifier: parsed.identifier, registrations: parsed.registrations ?? {} };
    }
  } catch {
    /* fall through */
  }
  const fresh = { identifier: newId(), registrations: {} };
  save(fresh);
  return fresh;
}

function save(r: DeviceRecord) {
  try {
    localStorage.setItem(KEY, JSON.stringify(r));
  } catch {
    /* storage unavailable: identity lasts for this page load only */
  }
}

export const deviceIdentity = {
  get: () => load(),
  markRegistered(orgId: string, deviceId: string) {
    const r = load();
    r.registrations[orgId] = deviceId;
    save(r);
  },
  /** After revocation the old identifier is unusable; start over with a new one. */
  reset() {
    save({ identifier: newId(), registrations: {} });
  },
};
