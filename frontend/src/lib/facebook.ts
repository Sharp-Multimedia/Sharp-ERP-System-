/**
 * Meta "Embedded Signup" for WhatsApp: the popup where a business logs in to Facebook, picks or creates its
 * WhatsApp Business account and verifies its number. We get back a one-time code (the server swaps it for a
 * token) plus the WABA and phone number IDs (sent by the popup as a window message).
 */

interface FBLoginResponse {
  authResponse?: { code?: string } | null;
  status?: string;
}
interface FBSdk {
  init(opts: { appId: string; autoLogAppEvents?: boolean; xfbml?: boolean; version: string }): void;
  login(cb: (r: FBLoginResponse) => void, opts: Record<string, unknown>): void;
}
declare global {
  interface Window {
    FB?: FBSdk;
    fbAsyncInit?: () => void;
  }
}

export interface EmbeddedSignupConfig {
  app_id: string;
  config_id: string;
  graph_version: string;
}
export interface EmbeddedSignupResult {
  code: string;
  waba_id: string;
  phone_number_id: string;
}

export class SignupCancelled extends Error {
  constructor(readonly step?: string) {
    super("cancelled");
  }
}

let sdk: Promise<FBSdk> | null = null;
let initedFor = "";

function loadSdk(cfg: EmbeddedSignupConfig): Promise<FBSdk> {
  if (!sdk) {
    sdk = new Promise<FBSdk>((resolve, reject) => {
      if (window.FB) return resolve(window.FB);
      window.fbAsyncInit = () => (window.FB ? resolve(window.FB) : reject(new Error("Facebook SDK failed to start.")));
      const s = document.createElement("script");
      s.src = "https://connect.facebook.net/en_US/sdk.js";
      s.async = true;
      s.defer = true;
      s.crossOrigin = "anonymous";
      s.onerror = () => {
        sdk = null;
        reject(new Error("Could not load Facebook. Check the internet connection or an ad blocker."));
      };
      document.body.appendChild(s);
    });
  }
  return sdk.then((FB) => {
    if (initedFor !== cfg.app_id) {
      FB.init({ appId: cfg.app_id, autoLogAppEvents: true, xfbml: false, version: cfg.graph_version });
      initedFor = cfg.app_id;
    }
    return FB;
  });
}

/** Opens Meta's popup; resolves when the business finished, rejects with SignupCancelled if they closed it. */
export async function launchWhatsAppSignup(cfg: EmbeddedSignupConfig): Promise<EmbeddedSignupResult> {
  const FB = await loadSdk(cfg);
  let session: { waba_id?: string; phone_number_id?: string } | null = null;
  let cancelledAt: string | undefined;

  const onMessage = (event: MessageEvent) => {
    try {
      if (!/(^|\.)facebook\.com$/.test(new URL(event.origin).hostname)) return;
      const msg = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
      if (msg?.type !== "WA_EMBEDDED_SIGNUP") return;
      if (msg.event === "FINISH" || msg.event === "FINISH_ONLY_WABA") session = msg.data ?? {};
      else if (msg.event === "CANCEL") cancelledAt = msg.data?.current_step;
    } catch {
      /* not ours */
    }
  };
  window.addEventListener("message", onMessage);

  try {
    const code = await new Promise<string>((resolve, reject) => {
      FB.login(
        (r) => (r.authResponse?.code ? resolve(r.authResponse.code) : reject(new SignupCancelled(cancelledAt))),
        {
          config_id: cfg.config_id,
          response_type: "code",
          override_default_response_type: true,
          extras: { setup: {}, featureType: "", sessionInfoVersion: "3" },
        },
      );
    });
    // The popup's window message can land just after the login callback.
    for (let i = 0; i < 30 && !session; i++) await new Promise((r) => setTimeout(r, 100));
    const s = session as { waba_id?: string; phone_number_id?: string } | null;
    if (!s?.waba_id || !s.phone_number_id) throw new SignupCancelled(cancelledAt ?? "phone_number");
    return { code, waba_id: String(s.waba_id), phone_number_id: String(s.phone_number_id) };
  } finally {
    window.removeEventListener("message", onMessage);
  }
}
