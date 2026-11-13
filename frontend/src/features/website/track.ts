/**
 * Anonymous website analytics. Sends one beacon per page load with the path, where the visitor came
 * from (referrer / utm tags) and a random id kept in localStorage so repeat visits aren't double-counted.
 * No cookies, no personal data, and nothing at all if the browser asks not to be tracked.
 */

const VID_KEY = "xspert.vid";
const UTM_KEY = "xspert.utm";

export interface Attribution {
  visitor_id: string;
  referrer: string;
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
}

function randomId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function visitorId(): string {
  try {
    let id = localStorage.getItem(VID_KEY);
    if (!id) {
      id = randomId();
      localStorage.setItem(VID_KEY, id);
    }
    return id;
  } catch {
    return randomId();
  }
}

/** First-touch attribution for this browser session, so a lead submitted later still knows its source. */
export function attribution(): Attribution {
  try {
    const saved = sessionStorage.getItem(UTM_KEY);
    if (saved) return { ...(JSON.parse(saved) as Omit<Attribution, "visitor_id">), visitor_id: visitorId() };
  } catch {
    /* ignore */
  }
  const q = new URLSearchParams(window.location.search);
  const a = {
    referrer: document.referrer.slice(0, 500),
    utm_source: (q.get("utm_source") ?? "").slice(0, 60),
    utm_medium: (q.get("utm_medium") ?? "").slice(0, 60),
    utm_campaign: (q.get("utm_campaign") ?? "").slice(0, 100),
  };
  try {
    sessionStorage.setItem(UTM_KEY, JSON.stringify(a));
  } catch {
    /* ignore */
  }
  return { ...a, visitor_id: visitorId() };
}

function doNotTrack() {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return nav.doNotTrack === "1" || nav.globalPrivacyControl === true;
}

let sent = false;

export function trackVisit() {
  if (sent || doNotTrack()) return;
  sent = true;
  const a = attribution();
  const body = JSON.stringify({ ...a, path: window.location.pathname });
  // Fire-and-forget; analytics must never break the page.
  fetch("/api/v1/marketing/visit/", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true, credentials: "omit" }).catch(() => {});
}
