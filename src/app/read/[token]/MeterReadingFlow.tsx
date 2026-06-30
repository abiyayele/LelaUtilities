"use client";

import { useEffect, useRef, useState } from "react";
import { enqueue, flushQueue } from "@/lib/offlineQueue";

type Step = "confirm" | "capture" | "review" | "submitting" | "done" | "offline-queued";

interface Props {
  token: string;
  meterNumber: string;
  meterType: string;
  unitLabel: string | null;
  propertyName: string | null;
  propertyAddress: string | null;
  tokenExpiresAt: string;
}

const METER_TYPE_LABELS: Record<string, string> = {
  strom: "Strom (Electricity)",
  gas: "Gas",
  wasser: "Wasser (Water)",
  waerme: "Wärme (Heat)",
};

export default function MeterReadingFlow({
  token,
  meterNumber,
  meterType,
  unitLabel,
  propertyName,
  propertyAddress,
  tokenExpiresAt,
}: Props) {
  const [step, setStep] = useState<Step>("confirm");
  const [photoBase64, setPhotoBase64] = useState<string | null>(null);
  const [photoMime, setPhotoMime] = useState("image/jpeg");
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [geo, setGeo] = useState<{ lat: number; lng: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Auto-flush any queued readings from previous sessions when online
  useEffect(() => {
    const flush = () => {
      if (navigator.onLine) flushQueue().catch(() => {});
    };
    flush();
    window.addEventListener("online", flush);
    return () => window.removeEventListener("online", flush);
  }, []);

  // Request geolocation quietly in background once capture starts
  useEffect(() => {
    if (step === "capture" || step === "review") {
      navigator.geolocation?.getCurrentPosition(
        (pos) =>
          setGeo({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => {} // permission denied — silently skip
      );
    }
  }, [step]);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setPhotoMime(file.type || "image/jpeg");
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      setPhotoBase64(result);
      setStep("review");
      runOcr(result);
    };
    reader.readAsDataURL(file);
  }

  async function runOcr(base64: string) {
    setOcrLoading(true);
    setOcrError(null);
    try {
      const res = await fetch("/api/ocr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64: base64 }),
      });
      const data = await res.json();
      if (data.value) {
        setValue(data.value);
      } else {
        setOcrError("Couldn't read the value automatically — please type it below.");
      }
    } catch {
      setOcrError("OCR unavailable — please type the value manually.");
    } finally {
      setOcrLoading(false);
    }
  }

  async function handleSubmit() {
    if (!value.trim()) return;
    setStep("submitting");
    setSubmitError(null);

    const payload = {
      token,
      value: value.trim(),
      imageBase64: photoBase64,
      imageMimeType: photoMime,
      lat: geo?.lat ?? null,
      lng: geo?.lng ?? null,
    };

    if (!navigator.onLine) {
      await enqueue({ id: token, value: value.trim(), imageBase64: photoBase64, imageMimeType: photoMime, lat: geo?.lat ?? null, lng: geo?.lng ?? null, queuedAt: new Date().toISOString() });
      setStep("offline-queued");
      return;
    }

    try {
      const res = await fetch("/api/submit-reading", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        setStep("done");
      } else if (!navigator.onLine || res.status >= 500) {
        // Network or server error — queue offline
        await enqueue({ id: token, value: value.trim(), imageBase64: photoBase64, imageMimeType: photoMime, lat: geo?.lat ?? null, lng: geo?.lng ?? null, queuedAt: new Date().toISOString() });
        setStep("offline-queued");
      } else {
        const data = await res.json();
        setSubmitError(data.error ?? "Submission failed. Please try again.");
        setStep("review");
      }
    } catch {
      // Fetch threw — assume offline
      await enqueue({ id: token, value: value.trim(), imageBase64: photoBase64, imageMimeType: photoMime, lat: geo?.lat ?? null, lng: geo?.lng ?? null, queuedAt: new Date().toISOString() });
      setStep("offline-queued");
    }
  }

  const expiryDate = new Date(tokenExpiresAt).toLocaleDateString("de-DE");

  // ── DONE ──────────────────────────────────────────────────────────────
  if (step === "done") {
    return (
      <Screen>
        <div className="text-center space-y-4">
          <div className="text-6xl">✅</div>
          <h1 className="text-2xl font-bold text-gray-900">Reading submitted</h1>
          <p className="text-gray-500">
            Value <strong>{value}</strong> recorded for meter{" "}
            <span className="font-mono">{meterNumber}</span>. Thank you!
          </p>
        </div>
      </Screen>
    );
  }

  // ── OFFLINE QUEUED ────────────────────────────────────────────────────
  if (step === "offline-queued") {
    return (
      <Screen>
        <div className="text-center space-y-4">
          <div className="text-6xl">📶</div>
          <h1 className="text-xl font-bold text-gray-900">Saved for later</h1>
          <p className="text-gray-500 text-sm">
            No internet connection detected. Your reading (value{" "}
            <strong>{value}</strong>) has been saved on this device and will be
            submitted automatically when you&apos;re back online.
          </p>
          <p className="text-xs text-gray-400">
            Keep this page open or reopen it when you have signal.
          </p>
        </div>
      </Screen>
    );
  }

  // ── CONFIRM METER ─────────────────────────────────────────────────────
  if (step === "confirm") {
    return (
      <Screen>
        <div className="space-y-6">
          <div className="text-center">
            <h1 className="text-2xl font-bold text-gray-900">Meter Reading</h1>
            {propertyName && (
              <p className="text-gray-500 text-sm mt-1">
                {propertyName}
                {propertyAddress ? ` — ${propertyAddress}` : ""}
              </p>
            )}
          </div>

          <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
              Please confirm this is the correct meter
            </p>
            <div className="flex items-center gap-3">
              <span className="bg-blue-100 text-blue-700 text-xs font-semibold uppercase px-3 py-1 rounded-full">
                {METER_TYPE_LABELS[meterType] ?? meterType}
              </span>
              {unitLabel && (
                <span className="text-sm text-gray-600">Unit: {unitLabel}</span>
              )}
            </div>
            <div>
              <p className="text-xs text-gray-400 mb-0.5">Meter number</p>
              <p className="font-mono text-2xl font-bold text-gray-900 tracking-widest">
                {meterNumber}
              </p>
            </div>
          </div>

          <button
            onClick={() => setStep("capture")}
            className="w-full py-3 bg-blue-600 text-white font-semibold rounded-xl hover:bg-blue-700 active:scale-95 transition-all text-lg"
          >
            Yes, this is my meter →
          </button>

          <p className="text-center text-xs text-gray-400">
            Link valid until {expiryDate}
          </p>
        </div>
      </Screen>
    );
  }

  // ── CAPTURE ───────────────────────────────────────────────────────────
  if (step === "capture") {
    return (
      <Screen>
        <div className="space-y-6">
          <div className="text-center">
            <h1 className="text-xl font-bold text-gray-900">
              Take a photo of the meter display
            </h1>
            <p className="text-gray-500 text-sm mt-1">
              Make sure the digits are clearly visible
            </p>
          </div>

          {/* Camera capture */}
          <button
            onClick={() => fileInputRef.current?.click()}
            className="w-full h-48 border-2 border-dashed border-blue-300 rounded-xl flex flex-col items-center justify-center gap-3 bg-blue-50 active:bg-blue-100 transition-colors"
          >
            <span className="text-5xl">📷</span>
            <span className="font-medium text-blue-700">Open camera</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={handleFileChange}
          />

          <div className="relative flex items-center">
            <div className="flex-grow border-t border-gray-200" />
            <span className="mx-3 text-xs text-gray-400">or</span>
            <div className="flex-grow border-t border-gray-200" />
          </div>

          {/* Manual entry shortcut */}
          <button
            onClick={() => setStep("review")}
            className="w-full py-3 border border-gray-300 text-gray-700 font-medium rounded-xl hover:bg-gray-50 transition-colors"
          >
            Enter value manually
          </button>
        </div>
      </Screen>
    );
  }

  // ── REVIEW + SUBMIT ───────────────────────────────────────────────────
  return (
    <Screen>
      <div className="space-y-5">
        <div className="text-center">
          <h1 className="text-xl font-bold text-gray-900">Confirm reading</h1>
          <p className="text-gray-500 text-sm mt-1">
            <span className="font-mono font-semibold">{meterNumber}</span>{" "}
            &middot; {METER_TYPE_LABELS[meterType] ?? meterType}
          </p>
        </div>

        {/* Photo preview */}
        {photoBase64 && (
          <div className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={photoBase64}
              alt="Meter photo"
              className="w-full rounded-xl object-cover max-h-52"
            />
            <button
              onClick={() => {
                setPhotoBase64(null);
                setValue("");
                setStep("capture");
              }}
              className="absolute top-2 right-2 bg-black/60 text-white text-xs px-2 py-1 rounded-lg"
            >
              Retake
            </button>
          </div>
        )}

        {/* OCR status */}
        {ocrLoading && (
          <div className="flex items-center gap-2 text-sm text-blue-600 bg-blue-50 border border-blue-200 rounded-lg px-4 py-3">
            <span className="animate-spin">⟳</span>
            Reading meter value from photo…
          </div>
        )}
        {ocrError && !ocrLoading && (
          <div className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3">
            {ocrError}
          </div>
        )}

        {/* Value input */}
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-1">
            Meter reading value
          </label>
          <input
            type="number"
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="e.g. 12345.6"
            className="w-full px-4 py-3 text-2xl font-mono border-2 border-gray-300 rounded-xl focus:outline-none focus:border-blue-500"
            autoFocus={!ocrLoading}
          />
          <p className="text-xs text-gray-400 mt-1">
            Edit if the value above is incorrect.
          </p>
        </div>

        {/* No-photo option */}
        {!photoBase64 && (
          <button
            onClick={() => {
              setStep("capture");
              setOcrError(null);
            }}
            className="text-sm text-blue-600 hover:underline"
          >
            ← Take a photo instead
          </button>
        )}

        {submitError && (
          <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
            {submitError}
          </p>
        )}

        <button
          onClick={handleSubmit}
          disabled={!value.trim() || ocrLoading}
          className="w-full py-3 bg-green-600 text-white font-bold rounded-xl text-lg hover:bg-green-700 disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 transition-all"
        >
          Submit reading
        </button>
      </div>
    </Screen>
  );
}

function Screen({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-gray-50 px-4 py-8 flex items-start justify-center">
      <div className="w-full max-w-sm">{children}</div>
    </div>
  );
}
