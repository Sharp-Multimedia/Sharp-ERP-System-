import { AlertCircle, Camera, Check, RefreshCw, X, Zap } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { prepareZXingModule, readBarcodes, type ReaderOptions } from "zxing-wasm/reader";
import wasmUrl from "zxing-wasm/reader/zxing_reader.wasm?url";
import { Button } from "@/components/ui/Button";

// Serve the decoder WASM from our own bundle (default is a CDN, which breaks offline POS)
prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? wasmUrl : prefix + path) } });

interface CameraScannerModalProps {
  open: boolean;
  onClose: () => void;
  onScan: (barcode: string) => Promise<boolean> | boolean | void;
  title?: string;
  /** Rendered beside the camera (below it on narrow screens), e.g. the live bill */
  sidePanel?: ReactNode;
}

// ONLY allow valid full 1D retail barcodes (EAN-13, UPC-A, Code 128) + QR
// Disabling EAN_8 / UPC_E stops false-positive 8-digit partial reads on Indian FMCG products
const READER_OPTIONS: ReaderOptions = {
  formats: ["EAN13", "UPCA", "Code128", "QRCode"],
  tryHarder: true,
  tryRotate: true,
  tryInvert: false,
  maxNumberOfSymbols: 1,
};

// Laptop webcams are low-res and fixed-focus: upscale the cropped guide region so bars are wide enough to resolve
const MIN_DECODE_WIDTH = 1280;
const DECODE_INTERVAL_MS = 120;
// The same code is only added again once it has been out of view this long, so a held product adds once
const SAME_CODE_GAP_MS = 1500;
// Short pause after any read so the cashier can swap products
const COOLDOWN_MS = 600;

type NativeDetector = { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> };

/** Plays a quick high-pitch beep on successful barcode scan using Web Audio API */
function playBeep() {
  try {
    const ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(1200, ctx.currentTime);
    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
  } catch {
    // AudioContext blocked or unsupported
  }
}

/** Hardware BarcodeDetector (Android / macOS Chrome). Not available on Windows, where zxing-wasm does the work. */
function createNativeDetector(): NativeDetector | null {
  if (!("BarcodeDetector" in window)) return null;
  try {
    const Ctor = (window as unknown as { BarcodeDetector: new (opts: { formats: string[] }) => NativeDetector }).BarcodeDetector;
    return new Ctor({ formats: ["ean_13", "upc_a", "code_128", "qr_code"] });
  } catch {
    return null;
  }
}

/**
 * Grabs a frame into the canvas. Alternates between the centre region (matches the on-screen guide box)
 * upscaled, and the full frame, so codes held slightly off-centre still read.
 */
function grabFrame(video: HTMLVideoElement, canvas: HTMLCanvasElement, cropToGuide: boolean): ImageData | null {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;

  const sw = cropToGuide ? Math.round(vw * 0.8) : vw;
  const sh = cropToGuide ? Math.round(vh * 0.5) : vh;
  const sx = Math.round((vw - sw) / 2);
  const sy = Math.round((vh - sh) / 2);
  const scale = Math.max(1, MIN_DECODE_WIDTH / sw);
  const dw = Math.round(sw * scale);
  const dh = Math.round(sh * scale);

  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, dw, dh);
  return ctx.getImageData(0, 0, dw, dh);
}

export function CameraScannerModal({ open, onClose, onScan, title = "Barcode Scanner", sidePanel }: CameraScannerModalProps) {
  const [error, setError] = useState<string | null>(null);
  const [scanStatus, setScanStatus] = useState<{ code: string; success: boolean } | null>(null);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [activeCameraIndex, setActiveCameraIndex] = useState<number>(-1);
  const [torchOn, setTorchOn] = useState<boolean>(false);
  const [resolution, setResolution] = useState<string>("");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cooldownRef = useRef<boolean>(false);
  const lastSeenRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  // Keep latest onScan in a ref so parent re-renders (inline callbacks) don't restart the camera
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const handleDecoded = async (decodedText: string) => {
    const now = Date.now();
    const last = lastSeenRef.current;
    if (last.code === decodedText && now - last.at < SAME_CODE_GAP_MS) {
      last.at = now; // still held in front of the camera
      return;
    }
    if (cooldownRef.current) return;
    lastSeenRef.current = { code: decodedText, at: now };
    cooldownRef.current = true;
    playBeep();
    if (navigator.vibrate) {
      navigator.vibrate(100);
    }

    let isSuccess = true;
    try {
      const res = await onScanRef.current(decodedText);
      if (res === false) isSuccess = false;
    } catch {
      isSuccess = false;
    }

    setScanStatus({ code: decodedText, success: isSuccess });

    setTimeout(() => {
      cooldownRef.current = false;
    }, COOLDOWN_MS);
  };

  // Reset when the modal opens
  useEffect(() => {
    if (!open) return;
    setError(null);
    setScanStatus(null);
    setTorchOn(false);
    setActiveCameraIndex(-1);
    lastSeenRef.current = { code: "", at: 0 };
  }, [open]);

  // Start the camera stream for the selected device (-1 = let the browser pick, preferring the rear camera)
  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    async function startCamera() {
      // Browsers only expose the camera on https:// or localhost; on http://<LAN IP> mediaDevices is undefined
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        const httpsUrl = `https://${window.location.host}${window.location.pathname}`;
        setError(
          `Camera needs a secure (https) page. Start the app with "npm run dev:https" and open ${httpsUrl}, or use http://localhost on this computer.`,
        );
        return;
      }
      try {
        const deviceId = activeCameraIndex >= 0 ? cameras[activeCameraIndex]?.deviceId : undefined;
        // 1D barcodes need horizontal resolution: request HD + continuous autofocus where supported
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: "environment" } }),
            width: { ideal: 1920 },
            height: { ideal: 1080 },
            advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet],
          },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => {});
        }

        // Device labels are only exposed after permission is granted
        if (cameras.length === 0) {
          const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
          if (!cancelled) setCameras(devices);
        }
      } catch (err) {
        if (cancelled) return;
        const name = err instanceof DOMException ? err.name : "";
        const msg = err instanceof Error ? err.message : String(err);
        if (name === "NotAllowedError") {
          setError("Camera permission denied. Please allow camera access in your browser settings.");
        } else if (name === "NotFoundError" || name === "OverconstrainedError") {
          setError("No camera found on this device.");
        } else if (name === "NotReadableError") {
          setError("Camera is in use by another app. Close it and try again.");
        } else {
          setError(`Camera error: ${msg}`);
        }
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
    };
    // cameras is only read for the deviceId of activeCameraIndex; listing them must not restart the stream
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeCameraIndex]);

  // Decode loop
  useEffect(() => {
    if (!open) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let frame = 0;
    const native = createNativeDetector();

    async function tick() {
      if (stopped) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState >= 2) {
        try {
          let text: string | null = null;
          if (native) {
            const detected = await native.detect(video);
            text = detected[0]?.rawValue || null;
          } else {
            const image = grabFrame(video, canvas, frame++ % 3 !== 2);
            if (image) {
              const results = await readBarcodes(image, READER_OPTIONS);
              const hit = results.find((r) => r.isValid && r.text);
              text = hit?.text ?? null;
            }
          }
          if (text && !stopped) handleDecoded(text);
        } catch {
          // Frame skipped (decoder still loading or frame not ready)
        }
      }
      if (!stopped) timer = setTimeout(tick, DECODE_INTERVAL_MS);
    }

    tick();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const switchCamera = () => {
    if (cameras.length <= 1) return;
    setTorchOn(false);
    setActiveCameraIndex((i) => (i + 1) % cameras.length);
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      setTorchOn(next);
    } catch {
      // Torch not supported on some cameras
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4">
      <div
        className={`relative flex max-h-full w-full flex-col overflow-hidden rounded-2xl bg-zinc-900 text-white shadow-2xl border border-zinc-800 md:flex-row ${sidePanel ? "max-w-4xl" : "max-w-md"}`}
      >
        <div className="flex w-full flex-col md:max-w-md md:shrink-0">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <Camera className="size-5 text-brand-500" />
            <h2 className="font-semibold text-sm sm:text-base">{title}</h2>
          </div>
          <div className="flex items-center gap-2">
            {cameras.length > 1 && (
              <button
                type="button"
                onClick={switchCamera}
                title="Switch Camera"
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                <RefreshCw className="size-4" />
              </button>
            )}
            <button
              type="button"
              onClick={toggleTorch}
              title="Toggle Flash"
              className={`rounded-lg p-1.5 ${torchOn ? "text-amber-400 bg-zinc-800" : "text-zinc-400 hover:bg-zinc-800 hover:text-white"}`}
            >
              <Zap className="size-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
            >
              <X className="size-5" />
            </button>
          </div>
        </div>

        {/* Camera Viewfinder */}
        <div className="relative bg-black h-[340px] flex items-center justify-center overflow-hidden">
          <video
            ref={videoRef}
            muted
            playsInline
            autoPlay
            onLoadedMetadata={(e) => setResolution(`${e.currentTarget.videoWidth}×${e.currentTarget.videoHeight}`)}
            className="h-full w-full object-cover"
          />
          <canvas ref={canvasRef} className="hidden" />

          {/* Scanner Guide Overlay: box matches the centre crop (80% x 50%) that is decoded */}
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <div className="relative h-1/2 w-4/5 rounded-xl border-2 border-brand-500 shadow-[0_0_0_9999px_rgba(0,0,0,0.5)]">
              {/* Corner markers */}
              <div className="absolute -top-1 -left-1 size-5 border-t-4 border-l-4 border-brand-500 rounded-tl" />
              <div className="absolute -top-1 -right-1 size-5 border-t-4 border-r-4 border-brand-500 rounded-tr" />
              <div className="absolute -bottom-1 -left-1 size-5 border-b-4 border-l-4 border-brand-500 rounded-bl" />
              <div className="absolute -bottom-1 -right-1 size-5 border-b-4 border-r-4 border-brand-500 rounded-br" />

              {/* Scanning laser line */}
              <div className="absolute inset-x-2 top-1/2 h-0.5 bg-brand-500 shadow-[0_0_12px_#ef4444] animate-pulse" />
            </div>
            <p className="mt-3 px-3.5 py-1.5 rounded-full bg-black/75 text-xs text-white font-medium backdrop-blur-sm border border-white/10 text-center">
              Hold the barcode 15–25 cm away, steady and well lit
            </p>
          </div>

          {error && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-black/90 p-6 text-center">
              <p className="text-sm text-red-400 font-medium">{error}</p>
              <p className="mt-2 text-xs text-zinc-400">
                You can also type or copy the barcode directly in the search bar.
              </p>
              <Button size="sm" variant="secondary" className="mt-4" onClick={onClose}>
                Close
              </Button>
            </div>
          )}
        </div>

        {/* Footer with Scanned Info & Action */}
        <div className="flex flex-col gap-2 border-t border-zinc-800 bg-zinc-900/90 px-4 py-3">
          {scanStatus ? (
            scanStatus.success ? (
              <div className="flex items-center justify-between rounded-lg bg-emerald-950/70 border border-emerald-800/60 px-3 py-1.5 text-xs text-emerald-300">
                <span className="flex items-center gap-1.5">
                  <Check className="size-4 text-emerald-400" /> Scanned: <span className="font-mono font-bold text-white">{scanStatus.code}</span>
                </span>
                <span className="text-emerald-400 font-medium">Added to Cart!</span>
              </div>
            ) : (
              <div className="flex items-center justify-between rounded-lg bg-rose-950/70 border border-rose-800/60 px-3 py-1.5 text-xs text-rose-300">
                <span className="flex items-center gap-1.5">
                  <AlertCircle className="size-4 text-rose-400" /> Scanned: <span className="font-mono font-bold text-white">{scanStatus.code}</span>
                </span>
                <span className="text-rose-400 font-medium">Product Not Found</span>
              </div>
            )
          ) : (
            <p className="text-center text-xs text-zinc-400">
              Align all 13 barcode numbers inside the box
              {resolution && <span className="ml-1 text-zinc-600">({resolution})</span>}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button size="sm" onClick={onClose} className="w-full">
              Done Scanning
            </Button>
          </div>
        </div>
        </div>

        {sidePanel && (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-t border-zinc-800 bg-white text-zinc-900 md:border-t-0 md:border-l">
            {sidePanel}
          </div>
        )}
      </div>
    </div>
  );
}
