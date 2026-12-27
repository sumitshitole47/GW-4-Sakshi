"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import jsQR from "jsqr";
import { Camera, CameraOff, Loader2, ScanLine, Upload, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export interface CameraQrScannerProps {
  open: boolean;
  onClose: () => void;
  onScan: (decodedText: string) => void;
  title?: string;
}

export function CameraQrScanner({
  open,
  onClose,
  onScan,
  title,
}: CameraQrScannerProps) {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const activeRef = useRef(false);

  const [status, setStatus] = useState<"starting" | "scanning" | "error">("starting");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    activeRef.current = false;
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const handleDecoded = useCallback(
    (value: string) => {
      stopCamera();
      onScan(value);
      onClose();
    },
    [onClose, onScan, stopCamera]
  );

  useEffect(() => {
    if (!open) {
      stopCamera();
      return;
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);

    let cancelled = false;
    activeRef.current = true;

    const start = async () => {
      await Promise.resolve();
      if (cancelled || !activeRef.current) return;
      setStatus("starting");
      setErrorMsg(null);

      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== "function"
      ) {
        if (!cancelled) {
          setStatus("error");
          setErrorMsg(t("scanner.cameraUnavailable"));
        }
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (cancelled || !activeRef.current) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        streamRef.current = stream;

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        if (cancelled || !activeRef.current) return;
        setStatus("scanning");

        const scanFrame = () => {
          if (!activeRef.current || !videoRef.current || !canvasRef.current) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
            if (c.width !== v.videoWidth) c.width = v.videoWidth;
            if (c.height !== v.videoHeight) c.height = v.videoHeight;
            const ctx = c.getContext("2d", { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, c.width, c.height);
              const imgData = ctx.getImageData(0, 0, c.width, c.height);
              const result = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: "dontInvert",
              });
              if (result && result.data) {
                handleDecoded(result.data);
                return;
              }
            }
          }
          rafRef.current = window.requestAnimationFrame(scanFrame);
        };

        rafRef.current = window.requestAnimationFrame(scanFrame);
      } catch (err) {
        if (cancelled) return;
        setStatus("error");
        const name = err instanceof Error ? err.name : "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          setErrorMsg(t("scanner.permissionDenied"));
        } else {
          setErrorMsg(t("scanner.cameraUnavailable"));
        }
      }
    };

    void start();

    return () => {
      cancelled = true;
      window.removeEventListener("keydown", onKey);
      stopCamera();
    };
  }, [handleDecoded, onClose, open, stopCamera, t]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Invalid image"));
        img.src = objectUrl;
      });
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable");
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(objectUrl);

      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const result = jsQR(imgData.data, imgData.width, imgData.height);
      if (!result || !result.data) {
        setErrorMsg(t("scanner.noQrInImage"));
        return;
      }
      handleDecoded(result.data);
    } catch {
      setErrorMsg(t("scanner.noQrInImage"));
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="camera-qr-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#0B2E22]/65 p-4 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            key="camera-qr-modal"
            role="dialog"
            aria-modal="true"
            aria-label={title || t("scanner.title")}
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 8 }}
            transition={{ type: "spring", stiffness: 360, damping: 30 }}
            className="w-full max-w-md overflow-hidden rounded-[28px] border border-white/15 bg-[#0B2E22] text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#E1FF04] text-[#0B2E22]">
                  <Camera className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="font-display text-sm font-extrabold">
                    {title || t("scanner.title")}
                  </h3>
                  <p className="text-[11px] text-white/65">{t("scanner.subtitle")}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={t("common.close")}
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/10 text-white transition hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Camera Viewfinder */}
            <div className="p-5">
              <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-white/15 bg-black/70">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className={`h-full w-full object-cover ${
                    status === "error" ? "hidden" : "block"
                  }`}
                />
                <canvas ref={canvasRef} className="hidden" />

                {status === "starting" && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#071F17]/90 text-xs font-semibold text-white/80">
                    <Loader2 className="h-6 w-6 animate-spin text-[#E1FF04]" />
                    <span>{t("scanner.starting")}</span>
                  </div>
                )}

                {status === "scanning" && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="relative h-56 w-56 rounded-2xl border-2 border-[#E1FF04]/85 shadow-[0_0_0_9999px_rgba(7,31,23,0.42)]">
                      <motion.div
                        initial={{ top: "6%" }}
                        animate={{ top: ["6%", "92%", "6%"] }}
                        transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
                        className="absolute inset-x-2 h-0.5 rounded-full bg-[#14C8FF] shadow-[0_0_12px_2px_rgba(20,200,255,0.8)]"
                      />
                    </div>
                  </div>
                )}

                {status === "error" && (
                  <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10 text-amber-300">
                      <CameraOff className="h-6 w-6" />
                    </div>
                    <p className="text-xs font-semibold leading-relaxed text-white/85">
                      {errorMsg || t("scanner.cameraUnavailable")}
                    </p>
                  </div>
                )}
              </div>

              {status !== "error" && errorMsg && (
                <p className="mt-3 rounded-xl border border-amber-300/40 bg-amber-400/15 px-3 py-2 text-center text-xs font-semibold text-amber-200">
                  {errorMsg}
                </p>
              )}

              {/* Upload Fallback */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-4">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-white/65">
                  <ScanLine className="h-3.5 w-3.5 text-[#14C8FF]" />
                  {t("scanner.fallbackHint")}
                </span>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#E1FF04] px-3.5 py-2 text-xs font-extrabold text-[#0B2E22] transition hover:bg-white"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {t("scanner.uploadImage")}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleImageUpload(e)}
                  className="hidden"
                />
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default CameraQrScanner;
