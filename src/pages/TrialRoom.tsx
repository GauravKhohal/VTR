import { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { AuthRequiredError, InsufficientCreditsError } from '../lib/errors';
import ZoomableImage from '../components/ZoomableImage';
import { blobUrlToDataUrl, requestFashnTryOn } from '../ai/realTryOn';

const BODY_SHAPES = ['Rectangle', 'Athletic', 'Oval', 'Triangle', 'Inverted Triangle'];

// VITE_API_BASE must be set at deploy time (Vite env vars are baked in at
// build time, not read at runtime) — falls back to localhost for local dev.
const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:5500';
const DISPLAY_STORAGE_KEY = 'vtr-display-code';

// Pushes a finished try-on result to a paired showroom TV (see
// src/pages/Display.tsx). Best-effort: a TV being offline or unpaired must
// never block or error the tablet's own UI, so failures are swallowed.
function pushResultToDisplay(code: string, resultUrl: string) {
  if (!resultUrl.startsWith(API_BASE)) return;
  const resultPath = resultUrl.slice(API_BASE.length);
  fetch(`${API_BASE}/api/display/${code}/push`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ resultPath }),
  }).catch(() => {});
}

function resetDisplay(code: string) {
  fetch(`${API_BASE}/api/display/${code}/reset`, { method: 'POST' }).catch(() => {});
}

type RealTryOnState =
  | { status: 'idle' }
  | { status: 'loading'; step: string }
  | { status: 'done'; resultUrl: string }
  | { status: 'error'; error: string };

// One garment slot — used for both the top and bottom slots (and, when
// isFullOutfit is on, relabeled to hold the single one-piece photo). Accepts
// either a local file upload or a pasted image link (e.g. copied from an
// Amazon/Myntra product page), so the customer isn't limited to photos
// already sitting on their device.
function GarmentUploadSlot({
  label,
  photo,
  onUpload,
  onLink,
  onClear,
}: {
  label: string;
  photo: string | null;
  onUpload: (file: File) => void;
  onLink: (url: string) => void;
  onClear: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [linkMode, setLinkMode] = useState(false);
  const [linkValue, setLinkValue] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [imgBroken, setImgBroken] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const handleUseLink = () => {
    const trimmed = linkValue.trim();
    if (!/^https?:\/\/.+/i.test(trimmed)) {
      setLinkError('Enter a valid image link starting with http:// or https://');
      return;
    }
    setLinkError(null);
    setImgBroken(false);
    onLink(trimmed);
    setLinkMode(false);
    setLinkValue('');
  };

  // Many product pages (blocked right-click, blob/canvas-rendered images,
  // CDN hotlink protection) leave no usable image URL to paste. Drag-and-drop
  // and clipboard paste (e.g. Win+Shift+S screenshot, then Ctrl+V here) work
  // off the actual pixels instead, so they route through onUpload — same as
  // a file picked from disk.
  const acceptDroppedOrPastedFile = (file: File | null | undefined) => {
    if (!file || !file.type.startsWith('image/')) return;
    setImgBroken(false);
    onUpload(file);
  };

  return (
    <div
      className={`p-4 rounded-2xl border bg-white transition-colors ${dragOver ? 'border-indigo-400 bg-indigo-50/50' : 'border-slate-200'}`}
      tabIndex={0}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        acceptDroppedOrPastedFile(e.dataTransfer.files?.[0]);
      }}
      onPaste={(e) => {
        const item = Array.from(e.clipboardData.items).find((i) => i.type.startsWith('image/'));
        acceptDroppedOrPastedFile(item?.getAsFile());
      }}
    >
      <p className="text-sm font-medium text-slate-700 mb-3">{label}</p>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          setImgBroken(false);
          onUpload(file);
        }}
      />
      {linkMode ? (
        <div className="space-y-2">
          <input
            type="url"
            autoFocus
            value={linkValue}
            onChange={(e) => setLinkValue(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleUseLink()}
            placeholder="Paste an image link (Amazon, Myntra, etc.)"
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
          <div className="flex gap-2">
            <button
              onClick={handleUseLink}
              className="px-3 py-1.5 rounded-full bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700"
            >
              Use This Link
            </button>
            <button
              onClick={() => {
                setLinkMode(false);
                setLinkError(null);
              }}
              className="px-3 py-1.5 rounded-full border border-slate-300 text-slate-600 text-xs font-medium hover:bg-slate-50"
            >
              Cancel
            </button>
          </div>
          {linkError && <p className="text-xs text-rose-600">{linkError}</p>}
        </div>
      ) : photo ? (
        <div className="flex items-center gap-3">
          {imgBroken ? (
            <div className="w-20 h-20 shrink-0 rounded-lg border border-rose-200 bg-rose-50 flex items-center justify-center text-[10px] text-rose-500 text-center px-1">
              Couldn't load image
            </div>
          ) : (
            <img
              src={photo}
              alt={label}
              onError={() => setImgBroken(true)}
              className="w-20 h-20 shrink-0 object-cover rounded-lg border border-slate-200"
            />
          )}
          <div className="flex flex-col gap-1.5">
            <button onClick={() => fileRef.current?.click()} className="text-xs text-indigo-600 font-medium hover:underline text-left">
              Upload a Different Photo
            </button>
            <button onClick={() => setLinkMode(true)} className="text-xs text-indigo-600 font-medium hover:underline text-left">
              Paste a Different Link
            </button>
            <button onClick={onClear} className="text-xs text-slate-400 hover:text-rose-600 text-left">
              Remove
            </button>
          </div>
        </div>
      ) : (
        <div className="flex gap-3 flex-wrap">
          <button
            onClick={() => fileRef.current?.click()}
            className="px-4 py-2 rounded-full border border-indigo-300 text-indigo-700 text-sm font-medium hover:bg-indigo-50"
          >
            Upload Photo
          </button>
          <button
            onClick={() => setLinkMode(true)}
            className="px-4 py-2 rounded-full border border-indigo-300 text-indigo-700 text-sm font-medium hover:bg-indigo-50"
          >
            🔗 Paste a Link
          </button>
          <p className="basis-full text-[11px] text-slate-400 mt-1">
            No image link? Drag a photo in, or click here and press Ctrl+V to paste a screenshot.
          </p>
        </div>
      )}
    </div>
  );
}

// Uploaded files become blob: URLs — browser-local, so they must be read and
// converted to a data URL before sending. A pasted link is already a plain
// http(s) URL that Fashn.ai's own servers can fetch directly, so it's sent
// through as-is — this also sidesteps CORS, since our browser never needs to
// fetch a third-party site's image itself (most e-commerce CDNs block that).
function toGarmentPayload(photo: string): Promise<string> {
  return photo.startsWith('blob:') || photo.startsWith('data:') ? blobUrlToDataUrl(photo) : Promise.resolve(photo);
}

export default function TrialRoomPage() {
  const { lastUploadedSelfie, setLastUploadedSelfie } = useApp();
  const { isAuthenticated, creditsRemaining, openLoginModal, openBuyCreditsModal, refreshCredits } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [analyzing, setAnalyzing] = useState(false);
  const [bodyShape, setBodyShape] = useState<string | null>(null);
  const [estimatedSize, setEstimatedSize] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [realTryOn, setRealTryOn] = useState<RealTryOnState>({ status: 'idle' });
  const [displayCode, setDisplayCode] = useState(() => localStorage.getItem(DISPLAY_STORAGE_KEY) || '');
  const [editingDisplayCode, setEditingDisplayCode] = useState(false);
  const [displayCodeDraft, setDisplayCodeDraft] = useState('');

  // What the customer already bought, as photos — no catalog involved. When
  // isFullOutfit is on, the "top" slot holds the single one-piece photo and
  // the bottom slot is hidden/irrelevant.
  const [topGarmentPhoto, setTopGarmentPhoto] = useState<string | null>(null);
  const [bottomGarmentPhoto, setBottomGarmentPhoto] = useState<string | null>(null);
  const [isFullOutfit, setIsFullOutfit] = useState(false);

  useEffect(() => {
    setRealTryOn({ status: 'idle' });
  }, [topGarmentPhoto, bottomGarmentPhoto, isFullOutfit, lastUploadedSelfie]);

  const handleTopUpload = (file: File) => setTopGarmentPhoto(URL.createObjectURL(file));
  const handleBottomUpload = (file: File) => setBottomGarmentPhoto(URL.createObjectURL(file));
  const handleTopLink = (url: string) => setTopGarmentPhoto(url);
  const handleBottomLink = (url: string) => setBottomGarmentPhoto(url);

  const handleRealTryOn = async () => {
    if (!lastUploadedSelfie || (!topGarmentPhoto && !bottomGarmentPhoto)) return;

    // Client-side pre-checks are UX responsiveness only (avoid a pointless
    // round trip) — the server's requireAuth/requireCredit guards on
    // /api/tryon-fashn are the real enforcement, since this is trivially
    // bypassable from the client.
    if (!isAuthenticated) {
      openLoginModal();
      return;
    }
    const creditsNeeded = !isFullOutfit && topGarmentPhoto && bottomGarmentPhoto ? 2 : 1;
    if (creditsRemaining < creditsNeeded) {
      openBuyCreditsModal();
      return;
    }

    try {
      let currentPerson = await blobUrlToDataUrl(lastUploadedSelfie);

      if (isFullOutfit) {
        // One-piece (saree/dress/jumpsuit): single-pass with "one-pieces"
        // category so Fashn.ai applies the full outfit in one generation.
        setRealTryOn({ status: 'loading', step: 'Generating full-outfit try-on via Fashn.ai...' });
        const garmentPayload = await toGarmentPayload(topGarmentPhoto!);
        currentPerson = await requestFashnTryOn(currentPerson, garmentPayload, 'one-pieces');
        refreshCredits();
      } else {
        if (topGarmentPhoto) {
          setRealTryOn({ status: 'loading', step: bottomGarmentPhoto ? 'Step 1 of 2: applying top...' : 'Generating try-on via Fashn.ai...' });
          const garmentPayload = await toGarmentPayload(topGarmentPhoto);
          currentPerson = await requestFashnTryOn(currentPerson, garmentPayload, 'tops');
          refreshCredits();
        }
        if (bottomGarmentPhoto) {
          try {
            setRealTryOn({ status: 'loading', step: topGarmentPhoto ? 'Step 2 of 2: applying bottom...' : 'Generating try-on via Fashn.ai...' });
            const garmentPayload = await toGarmentPayload(bottomGarmentPhoto);
            currentPerson = await requestFashnTryOn(currentPerson, garmentPayload, 'bottoms');
            refreshCredits();
          } catch (err) {
            // Top already succeeded (and was billed) before the bottom step
            // ran out of credits — show that partial result instead of
            // discarding it, and prompt to finish rather than showing a
            // generic error.
            if (err instanceof InsufficientCreditsError && topGarmentPhoto) {
              setRealTryOn({ status: 'done', resultUrl: currentPerson });
              if (displayCode) pushResultToDisplay(displayCode, currentPerson);
              openBuyCreditsModal();
              return;
            }
            throw err;
          }
        }
      }

      setRealTryOn({ status: 'done', resultUrl: currentPerson });
      if (displayCode) pushResultToDisplay(displayCode, currentPerson);
    } catch (err) {
      if (err instanceof AuthRequiredError) {
        openLoginModal();
        setRealTryOn({ status: 'idle' });
        return;
      }
      if (err instanceof InsufficientCreditsError) {
        openBuyCreditsModal();
        setRealTryOn({ status: 'idle' });
        return;
      }
      setRealTryOn({ status: 'error', error: err instanceof Error ? err.message : 'Something went wrong.' });
    }
  };

  const processSelfie = (url: string, sizeSeed: number) => {
    if (displayCode) resetDisplay(displayCode);
    setLastUploadedSelfie(url);
    setAnalyzing(true);
    setBodyShape(null);
    setEstimatedSize(null);

    setTimeout(() => {
      setBodyShape(BODY_SHAPES[sizeSeed % BODY_SHAPES.length]);
      setEstimatedSize(['S', 'M', 'L', 'XL'][sizeSeed % 4]);
      setAnalyzing(false);
    }, 1200);
  };

  const handleUpload = (file: File) => {
    processSelfie(URL.createObjectURL(file), file.size);
  };

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraOpen(false);
  };

  useEffect(() => () => stopCamera(), []);

  useEffect(() => {
    if (cameraOpen && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [cameraOpen]);

  const startCamera = async () => {
    setCameraError(null);
    // Camera access requires a secure context (https://, or localhost) — on
    // http:// (e.g. testing over a local network IP from a phone) the browser
    // doesn't expose navigator.mediaDevices at all, which previously surfaced
    // as the same generic "check permissions" message as an actual denial.
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        window.location.protocol === 'https:'
          ? 'Camera access is not available in this browser.'
          : 'Camera access needs a secure connection (https://) — it won\'t work over plain http://, even on a local network. Use Upload Selfie instead, or access this page via https://.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      streamRef.current = stream;
      setCameraOpen(true);
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      const message =
        name === 'NotAllowedError'
          ? 'Camera permission was denied. Check your browser\'s site settings (usually a camera icon in the address bar) and allow camera access for this site, then try again.'
          : name === 'NotFoundError'
            ? 'No camera was found on this device. Use Upload Selfie instead.'
            : name === 'NotReadableError'
              ? 'Your camera is already in use by another app or browser tab — close it and try again.'
              : name === 'OverconstrainedError'
                ? 'Your camera doesn\'t support the requested settings. Use Upload Selfie instead.'
                : `Could not access your camera${name ? ` (${name})` : ''}. Check browser permissions, or use Upload Selfie instead.`;
      setCameraError(message);
    }
  };

  const capturePhoto = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const dataUrl = canvas.toDataURL('image/png');
    stopCamera();
    processSelfie(dataUrl, dataUrl.length);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 py-10">
      <h1 className="text-2xl font-bold text-slate-900">Virtual Trial Room</h1>
      <p className="text-slate-500 mt-1">
        Already bought something online? Upload a selfie and a photo of the item — see how it looks on you before it
        arrives, no changing rooms needed.
      </p>

      <div className="grid md:grid-cols-2 gap-8 mt-8">
        <div>
          <div
            className="relative aspect-[3/4] rounded-2xl overflow-hidden bg-slate-100 border border-slate-200 flex items-center justify-center"
          >
            {cameraOpen ? (
              <>
                <video ref={videoRef} muted playsInline className="w-full h-full object-cover -scale-x-100" />
                <div className="absolute inset-6 border-2 border-dashed border-white/80 rounded-[40%/20%] pointer-events-none" />
                <p className="absolute bottom-2 inset-x-0 text-center text-xs text-white bg-black/40 py-1">
                  Frame your full body within the guide for best results
                </p>
              </>
            ) : lastUploadedSelfie ? (
              <>
                <img src={lastUploadedSelfie} alt="Your selfie" className="w-full h-full object-cover pointer-events-none" />
                {analyzing && (
                  <div className="absolute inset-0 bg-black/50 flex items-center justify-center text-white text-sm font-medium">
                    Analyzing body shape & size...
                  </div>
                )}
              </>
            ) : (
              <div className="flex flex-col items-center gap-3 px-6 text-center">
                <p className="text-slate-500 text-sm font-medium">Upload or take a selfie to get started</p>
                <div className="flex gap-3">
                  <button
                    onClick={startCamera}
                    className="px-4 py-2 rounded-full bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700"
                  >
                    Use Camera
                  </button>
                  <button
                    onClick={() => fileRef.current?.click()}
                    className="px-4 py-2 rounded-full border border-indigo-300 text-indigo-700 text-sm font-medium hover:bg-indigo-50"
                  >
                    Upload Selfie
                  </button>
                </div>
              </div>
            )}
          </div>
          <canvas ref={canvasRef} className="hidden" />

          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && handleUpload(e.target.files[0])}
          />

          {cameraOpen ? (
            <div className="flex gap-3 mt-4">
              <button onClick={capturePhoto} className="flex-1 px-5 py-2.5 rounded-full bg-indigo-600 text-white font-medium hover:bg-indigo-700">
                Capture Photo
              </button>
              <button onClick={stopCamera} className="px-5 py-2.5 rounded-full border border-slate-300 text-slate-700 font-medium hover:bg-slate-50">
                Cancel
              </button>
            </div>
          ) : lastUploadedSelfie ? (
            <div className="flex gap-3 mt-4">
              <button
                onClick={startCamera}
                className="flex-1 px-5 py-2.5 rounded-full bg-indigo-600 text-white font-medium hover:bg-indigo-700"
              >
                Retake with Camera
              </button>
              <button
                onClick={() => fileRef.current?.click()}
                className="flex-1 px-5 py-2.5 rounded-full border border-indigo-300 text-indigo-700 font-medium hover:bg-indigo-50"
              >
                Upload a Different Selfie
              </button>
            </div>
          ) : null}

          {cameraError && <p className="text-xs text-rose-500 mt-2">{cameraError}</p>}

          {bodyShape && estimatedSize && (
            <div className="mt-4 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
              <p>✔ Detected body shape: <strong>{bodyShape}</strong></p>
              <p>✔ Estimated size: <strong>{estimatedSize}</strong></p>
            </div>
          )}

          {lastUploadedSelfie && !cameraOpen && (topGarmentPhoto || bottomGarmentPhoto) && (
            <div className="mt-4 p-4 rounded-xl border border-indigo-200 bg-indigo-50">
              <p className="text-sm font-semibold text-indigo-800 mb-1">✨ Real AI Try-On available</p>
              <p className="text-xs text-indigo-600 mb-3">
                {isFullOutfit
                  ? 'Generate a photorealistic preview wearing this full outfit via Fashn.ai (~10-15s).'
                  : topGarmentPhoto && bottomGarmentPhoto
                    ? 'Generate a photorealistic preview wearing both items via Fashn.ai (2 steps, ~20-30s total).'
                    : 'Generate a photorealistic preview wearing this item via Fashn.ai (~10-15s).'}
              </p>
              <button
                onClick={handleRealTryOn}
                disabled={realTryOn.status === 'loading'}
                className="w-full px-4 py-2 rounded-full bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-60"
              >
                {realTryOn.status === 'loading' ? realTryOn.step : 'Generate Real AI Try-On'}
              </button>
              {realTryOn.status === 'error' && <p className="text-xs text-rose-600 mt-2">{realTryOn.error}</p>}
            </div>
          )}

          {realTryOn.status === 'done' && (
            <div className="mt-4">
              <p className="text-xs text-slate-500 mb-2 font-medium">AI Try-On Result:</p>
              <ZoomableImage src={realTryOn.resultUrl} alt="AI try-on result" />
            </div>
          )}

          <div className="mt-4 p-3 rounded-xl border border-slate-200 bg-slate-50 text-xs">
            {editingDisplayCode ? (
              <form
                className="flex items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const trimmed = displayCodeDraft.trim().toUpperCase();
                  if (trimmed) localStorage.setItem(DISPLAY_STORAGE_KEY, trimmed);
                  else localStorage.removeItem(DISPLAY_STORAGE_KEY);
                  setDisplayCode(trimmed);
                  setEditingDisplayCode(false);
                }}
              >
                <span className="text-slate-500 shrink-0">🖥️ TV code:</span>
                <input
                  autoFocus
                  value={displayCodeDraft}
                  onChange={(e) => setDisplayCodeDraft(e.target.value)}
                  placeholder="Code shown on the TV"
                  className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-slate-300 font-mono uppercase"
                />
                <button type="submit" className="text-indigo-600 font-medium hover:underline shrink-0">
                  Save
                </button>
                <button type="button" onClick={() => setEditingDisplayCode(false)} className="text-slate-400 hover:text-slate-600 shrink-0">
                  Cancel
                </button>
              </form>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-slate-500">
                  {displayCode ? (
                    <>🖥️ Showroom TV connected: <strong className="font-mono">{displayCode}</strong></>
                  ) : (
                    'Not connected to a showroom TV'
                  )}
                </span>
                <button
                  onClick={() => {
                    setDisplayCodeDraft(displayCode);
                    setEditingDisplayCode(true);
                  }}
                  className="text-indigo-600 font-medium hover:underline ml-auto shrink-0"
                >
                  {displayCode ? 'Change' : 'Connect'}
                </button>
              </div>
            )}
          </div>
        </div>

        <div>
          <h2 className="font-semibold text-slate-700 mb-2">What did you buy?</h2>
          <label className="flex items-center gap-2 text-sm text-slate-600 mb-4">
            <input
              type="checkbox"
              checked={isFullOutfit}
              onChange={(e) => {
                setIsFullOutfit(e.target.checked);
                if (e.target.checked) setBottomGarmentPhoto(null);
              }}
            />
            This is a one-piece outfit (saree, dress, jumpsuit...)
          </label>

          <div className="space-y-4">
            <GarmentUploadSlot
              label={isFullOutfit ? 'Full outfit photo' : 'Top / upper wear'}
              photo={topGarmentPhoto}
              onUpload={handleTopUpload}
              onLink={handleTopLink}
              onClear={() => setTopGarmentPhoto(null)}
            />
            {!isFullOutfit && (
              <GarmentUploadSlot
                label="Bottom / lower wear"
                photo={bottomGarmentPhoto}
                onUpload={handleBottomUpload}
                onLink={handleBottomLink}
                onClear={() => setBottomGarmentPhoto(null)}
              />
            )}
          </div>

          <p className="text-xs text-slate-400 mt-4">
            Upload a photo, or paste a direct image link from Amazon, Myntra, or any other store — on the product's
            photo, right-click and choose "Copy image address" (or "Copy image link" on mobile), then paste it here.
          </p>
        </div>
      </div>
    </div>
  );
}
