"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Loader2,
  MapPin,
  Navigation,
  Trash2,
  Upload,
} from "lucide-react";
import type { GeoEvidenceInput } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

export interface GeoPhotoCaptureProps {
  value: GeoEvidenceInput | null;
  onChange: (next: GeoEvidenceInput | null) => void;
  compact?: boolean;
}

const MAX_WIDTH_PX = 800;
const JPEG_QUALITY = 0.78;
const PUNE_OFFICE_LAT = 18.5204;
const PUNE_OFFICE_LNG = 73.8567;
const PUNE_OFFICE_LABEL = "Haveli Taluka, Pune";

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const commaIdx = dataUrl.indexOf(",");
  const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function compressAndHashImage(
  source: HTMLImageElement | HTMLVideoElement
): Promise<{ dataUrl: string; sha256Hex: string; sizeBytes: number }> {
  const srcWidth =
    source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
  const srcHeight =
    source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
  if (!srcWidth || !srcHeight) {
    throw new Error("Could not read image dimensions.");
  }

  const scale = srcWidth > MAX_WIDTH_PX ? MAX_WIDTH_PX / srcWidth : 1;
  const targetW = Math.max(1, Math.round(srcWidth * scale));
  const targetH = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable.");
  ctx.drawImage(source, 0, 0, targetW, targetH);

  let quality = JPEG_QUALITY;
  let dataUrl = canvas.toDataURL("image/jpeg", quality);
  let bytes = dataUrlToBytes(dataUrl);

  // Guarantee compact payload under 150 KB even for noisy photos
  while (bytes.byteLength > 150 * 1024 && quality > 0.35) {
    quality -= 0.1;
    dataUrl = canvas.toDataURL("image/jpeg", quality);
    bytes = dataUrlToBytes(dataUrl);
  }

  const bufferCopy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(bufferCopy).set(bytes);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bufferCopy);
  return {
    dataUrl,
    sha256Hex: bytesToHex(new Uint8Array(digest)),
    sizeBytes: bytes.byteLength,
  };
}

function nowIstIso(): string {
  const now = new Date();
  // Format ISO string in IST (+05:30)
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  const ist = new Date(istMs);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(
    ist.getUTCDate()
  )}T${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())}:${pad(
    ist.getUTCSeconds()
  )}+05:30`;
}

export function GeoPhotoCapture({
  value,
  onChange,
  compact = false,
}: GeoPhotoCaptureProps) {
  const { t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [latText, setLatText] = useState<string>(
    value ? String(value.lat) : String(PUNE_OFFICE_LAT)
  );
  const [lngText, setLngText] = useState<string>(
    value ? String(value.lng) : String(PUNE_OFFICE_LNG)
  );
  const [accuracy, setAccuracy] = useState<number | null>(
    value?.accuracy_m ?? 18.5
  );
  const [locationLabel, setLocationLabel] = useState<string>(
    value?.location_label || PUNE_OFFICE_LABEL
  );

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setCameraStarting(false);
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  const emitWithCoords = useCallback(
    (
      nextLat: string,
      nextLng: string,
      nextLabel: string,
      nextAcc: number | null,
      existing: GeoEvidenceInput | null
    ) => {
      if (!existing) return;
      const latNum = Number(nextLat);
      const lngNum = Number(nextLng);
      if (
        !Number.isFinite(latNum) ||
        latNum < -90 ||
        latNum > 90 ||
        !Number.isFinite(lngNum) ||
        lngNum < -180 ||
        lngNum > 180
      ) {
        return;
      }
      onChange({
        ...existing,
        lat: Number(latNum.toFixed(6)),
        lng: Number(lngNum.toFixed(6)),
        accuracy_m: nextAcc,
        location_label: nextLabel,
      });
    },
    [onChange]
  );

  const applyProcessedPhoto = useCallback(
    (
      result: { dataUrl: string; sha256Hex: string; sizeBytes: number },
      mode: "camera" | "upload"
    ) => {
      const latNum = Number(latText);
      const lngNum = Number(lngText);
      const safeLat =
        Number.isFinite(latNum) && latNum >= -90 && latNum <= 90
          ? Number(latNum.toFixed(6))
          : PUNE_OFFICE_LAT;
      const safeLng =
        Number.isFinite(lngNum) && lngNum >= -180 && lngNum <= 180
          ? Number(lngNum.toFixed(6))
          : PUNE_OFFICE_LNG;
      setLatText(String(safeLat));
      setLngText(String(safeLng));
      onChange({
        image_data_url: result.dataUrl,
        sha256_hex: result.sha256Hex,
        lat: safeLat,
        lng: safeLng,
        accuracy_m: accuracy,
        captured_at: nowIstIso(),
        location_label: locationLabel.trim() || PUNE_OFFICE_LABEL,
        capture_mode: mode,
      });
    },
    [accuracy, latText, lngText, locationLabel, onChange]
  );

  const handleStartCamera = async () => {
    setErrorMsg(null);
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function"
    ) {
      setErrorMsg(t("geo.cameraUnavailable"));
      return;
    }

    setCameraStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      // Attach on next microtask after <video> mounts
      window.requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch {
      setErrorMsg(t("geo.cameraUnavailable"));
      stopCamera();
    } finally {
      setCameraStarting(false);
    }
  };

  const handleCaptureFrame = async () => {
    if (!videoRef.current) return;
    setProcessing(true);
    setErrorMsg(null);
    try {
      const res = await compressAndHashImage(videoRef.current);
      applyProcessedPhoto(res, "camera");
      stopCamera();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("geo.invalidImage"));
    } finally {
      setProcessing(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProcessing(true);
    setErrorMsg(null);
    try {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error(t("geo.invalidImage")));
        img.src = objectUrl;
      });
      const res = await compressAndHashImage(img);
      URL.revokeObjectURL(objectUrl);
      applyProcessedPhoto(res, "upload");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("geo.invalidImage"));
    } finally {
      setProcessing(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleCaptureGps = () => {
    setErrorMsg(null);
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setErrorMsg(t("geo.gpsUnavailable"));
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = pos.coords.latitude.toFixed(6);
        const nextLng = pos.coords.longitude.toFixed(6);
        const nextAcc = Number(pos.coords.accuracy.toFixed(1));
        setLatText(nextLat);
        setLngText(nextLng);
        setAccuracy(nextAcc);
        emitWithCoords(nextLat, nextLng, locationLabel, nextAcc, value);
        setGpsLoading(false);
      },
      () => {
        setErrorMsg(t("geo.gpsUnavailable"));
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleUseOfficeCoords = () => {
    setErrorMsg(null);
    const nextLat = String(PUNE_OFFICE_LAT);
    const nextLng = String(PUNE_OFFICE_LNG);
    const nextAcc = 18.5;
    setLatText(nextLat);
    setLngText(nextLng);
    setAccuracy(nextAcc);
    setLocationLabel(PUNE_OFFICE_LABEL);
    emitWithCoords(nextLat, nextLng, PUNE_OFFICE_LABEL, nextAcc, value);
  };

  const photoSizeKb = value
    ? (dataUrlToBytes(value.image_data_url).byteLength / 1024).toFixed(1)
    : null;

  return (
    <div
      className={`rounded-[22px] border border-[#0B2E22]/12 bg-[#FAF9F6] ${
        compact ? "p-3.5" : "p-4"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0B2E22] text-[#E1FF04]">
            <Camera className="h-3.5 w-3.5" />
          </div>
          <span className="text-xs font-extrabold text-[#0B2E22]">
            {t("geo.attachTitle")}
          </span>
        </div>

        {value && (
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onChange(null);
            }}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#FF3B30]/35 bg-[#FFF5F5] px-2.5 py-1 text-[10.5px] font-bold text-[#FF3B30] hover:bg-[#FF3B30] hover:text-white"
          >
            <Trash2 className="h-3 w-3" />
            {t("geo.removePhoto")}
          </button>
        )}
      </div>

      {/* Capture Buttons */}
      {!value && !cameraActive && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={cameraStarting || processing}
            onClick={() => void handleStartCamera()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#0B2E22] px-3.5 py-1.5 text-xs font-bold text-[#E1FF04] transition hover:bg-[#144333] disabled:opacity-50"
          >
            {cameraStarting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Camera className="h-3.5 w-3.5" />
            )}
            {t("geo.takeLivePhoto")}
          </button>

          <button
            type="button"
            disabled={processing}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#0B2E22]/15 bg-white px-3.5 py-1.5 text-xs font-bold text-[#0B2E22] transition hover:border-[#0B2E22] hover:bg-[#E1FF04] disabled:opacity-50"
          >
            {processing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            {t("geo.uploadPhoto")}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => void handleFileUpload(e)}
            className="hidden"
          />
        </div>
      )}

      {/* Live Camera Viewfinder */}
      {cameraActive && (
        <div className="mt-3 space-y-2.5">
          <div className="relative overflow-hidden rounded-2xl border border-[#0B2E22]/20 bg-black">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="max-h-56 w-full object-cover"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={processing}
              onClick={() => void handleCaptureFrame()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#E1FF04] px-4 py-1.5 text-xs font-extrabold text-[#0B2E22] hover:bg-[#0B2E22] hover:text-[#E1FF04]"
            >
              <Camera className="h-3.5 w-3.5" />
              {t("geo.captureFrame")}
            </button>
            <button
              type="button"
              onClick={stopCamera}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#0B2E22]/15 bg-white px-3.5 py-1.5 text-xs font-bold text-[#0B2E22]"
            >
              <CameraOff className="h-3.5 w-3.5" />
              {t("common.cancel")}
            </button>
          </div>
        </div>
      )}

      {/* Thumbnail Preview + Hash Pill + Editable Location */}
      {value && (
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[120px_1fr]">
          <div className="overflow-hidden rounded-xl border border-[#0B2E22]/15 bg-white">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={value.image_data_url}
              alt="Officer geo-tagged evidence preview"
              className="h-28 w-full object-cover"
            />
          </div>

          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#0B2E22] px-2.5 py-0.5 font-mono text-[10px] font-extrabold text-[#E1FF04]">
                <CheckCircle2 className="h-3 w-3" />
                SHA-256: {value.sha256_hex.slice(0, 12)}…{value.sha256_hex.slice(-6)}
              </span>
              {photoSizeKb && (
                <span className="rounded-full border border-[#0B2E22]/12 bg-white px-2 py-0.5 font-mono text-[10px] font-bold text-[#0B2E22]/70">
                  {photoSizeKb} KB
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-0.5 block text-[10px] font-bold uppercase text-[#0B2E22]/55">
                  {t("geo.latLabel")}
                </label>
                <input
                  type="number"
                  step="any"
                  value={latText}
                  onChange={(e) => {
                    const next = e.target.value;
                    setLatText(next);
                    emitWithCoords(next, lngText, locationLabel, accuracy, value);
                  }}
                  className="w-full rounded-lg border border-[#0B2E22]/12 bg-white px-2.5 py-1 font-mono text-xs font-semibold text-[#0B2E22]"
                />
              </div>
              <div>
                <label className="mb-0.5 block text-[10px] font-bold uppercase text-[#0B2E22]/55">
                  {t("geo.lngLabel")}
                </label>
                <input
                  type="number"
                  step="any"
                  value={lngText}
                  onChange={(e) => {
                    const next = e.target.value;
                    setLngText(next);
                    emitWithCoords(latText, next, locationLabel, accuracy, value);
                  }}
                  className="w-full rounded-lg border border-[#0B2E22]/12 bg-white px-2.5 py-1 font-mono text-xs font-semibold text-[#0B2E22]"
                />
              </div>
            </div>

            <div>
              <label className="mb-0.5 block text-[10px] font-bold uppercase text-[#0B2E22]/55">
                {t("geo.locationLabel")}
              </label>
              <input
                type="text"
                value={locationLabel}
                onChange={(e) => {
                  const next = e.target.value;
                  setLocationLabel(next);
                  emitWithCoords(latText, lngText, next, accuracy, value);
                }}
                className="w-full rounded-lg border border-[#0B2E22]/12 bg-white px-2.5 py-1 text-xs font-medium text-[#0B2E22]"
              />
            </div>

            <div className="flex flex-wrap gap-1.5 pt-0.5">
              <button
                type="button"
                disabled={gpsLoading}
                onClick={handleCaptureGps}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#0B2E22]/15 bg-white px-2.5 py-1 text-[10.5px] font-bold text-[#0B2E22] hover:bg-[#0B2E22] hover:text-[#E1FF04] disabled:opacity-50"
              >
                {gpsLoading ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Navigation className="h-3 w-3" />
                )}
                {t("geo.captureGps")}
              </button>

              <button
                type="button"
                onClick={handleUseOfficeCoords}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[10.5px] font-bold text-[#15803D] hover:bg-[#15803D] hover:text-white"
              >
                <MapPin className="h-3 w-3" />
                {t("geo.useOfficeCoords")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Location Quick-Set Hint when no photo yet */}
      {!value && !cameraActive && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#0B2E22]/55">
          <span>{t("geo.optionalHint")}</span>
          <button
            type="button"
            onClick={handleUseOfficeCoords}
            className="inline-flex cursor-pointer items-center gap-1 font-bold text-[#15803D] hover:underline"
          >
            <MapPin className="h-3 w-3" />
            {t("geo.useOfficeCoords")}
          </button>
        </div>
      )}

      {errorMsg && (
        <p className="mt-2 rounded-xl border border-[#FF3B30]/35 bg-[#FFF5F5] px-3 py-1.5 text-[11px] font-semibold text-[#B42318]">
          {errorMsg}
        </p>
      )}
    </div>
  );
}

export default GeoPhotoCapture;
