"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * A signature drawn with a finger or a stylus, full width on a phone.
 *
 * It returns a PNG of the ink only (transparent background, cropped to the
 * strokes, bounded in size) because that is what the record stores and prints.
 * Nothing is derived from a typed name and nothing is reused: every mark is
 * drawn here, now, by the person signing.
 */

const MIN_INK_PIXELS = 400;
const MAX_WIDTH = 600;
const MAX_HEIGHT = 200;
const PAD = 6;

export function SignaturePad({
  title,
  onUse,
  onCancel,
}: {
  title: string;
  onUse: (dataUrl: string) => void;
  onCancel: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [hasInk, setHasInk] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setup = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ratio = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.round(rect.width * ratio);
    canvas.height = Math.round(rect.height * ratio);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#0a1a33";
    setHasInk(false);
  }, []);

  useEffect(() => {
    setup();
    window.addEventListener("resize", setup);
    return () => window.removeEventListener("resize", setup);
  }, [setup]);

  const point = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const start = (event: React.PointerEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drawing.current = true;
    last.current = point(event);
    const ctx = event.currentTarget.getContext("2d");
    if (ctx) {
      ctx.beginPath();
      ctx.arc(last.current.x, last.current.y, 1.3, 0, Math.PI * 2);
      ctx.fillStyle = "#0a1a33";
      ctx.fill();
    }
    setHasInk(true);
    setError(null);
  };

  const move = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || !last.current) return;
    const ctx = event.currentTarget.getContext("2d");
    if (!ctx) return;
    const next = point(event);
    ctx.beginPath();
    ctx.moveTo(last.current.x, last.current.y);
    ctx.lineTo(next.x, next.y);
    ctx.stroke();
    last.current = next;
  };

  const end = () => {
    drawing.current = false;
    last.current = null;
  };

  const redraw = () => {
    setup();
    setError(null);
  };

  const use = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d", { willReadFrequently: true });
    if (!canvas || !ctx) return;
    const { width, height } = canvas;
    const data = ctx.getImageData(0, 0, width, height).data;

    let minX = width, minY = height, maxX = -1, maxY = -1, ink = 0;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (data[(y * width + x) * 4 + 3] > 40) {
          ink += 1;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (ink < MIN_INK_PIXELS || maxX < 0) {
      setError("That is too small to be a signature. Clear it and sign again.");
      return;
    }

    const cropW = maxX - minX + 1 + PAD * 2;
    const cropH = maxY - minY + 1 + PAD * 2;
    const scale = Math.min(1, MAX_WIDTH / cropW, MAX_HEIGHT / cropH);
    const out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(cropW * scale));
    out.height = Math.max(1, Math.round(cropH * scale));
    const octx = out.getContext("2d");
    if (!octx) return;
    octx.drawImage(canvas, minX - PAD, minY - PAD, cropW, cropH, 0, 0, out.width, out.height);
    onUse(out.toDataURL("image/png"));
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex flex-col bg-white">
      <div className="border-b-2 border-navy-200 px-4 py-3">
        <h2 className="text-base font-extrabold text-navy-900">{title}</h2>
        <p className="text-sm text-navy-700">Sign in the box with your finger. This is drawn now, by you, and is not reused.</p>
      </div>
      <div className="flex-1 p-4">
        <canvas
          ref={canvasRef}
          aria-label="Signature area"
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          onPointerLeave={end}
          className="h-56 w-full touch-none rounded-xl border-2 border-dashed border-navy-400 bg-navy-50"
        />
        {error && (
          <p role="alert" className="mt-2 text-sm font-semibold text-flame-700">
            {error}
          </p>
        )}
      </div>
      <div className="grid grid-cols-3 gap-3 border-t-2 border-navy-200 p-4">
        <button type="button" onClick={onCancel} className="min-h-14 rounded-xl border-2 border-navy-300 text-base font-bold text-navy-900">
          Cancel
        </button>
        <button type="button" onClick={redraw} disabled={!hasInk} className="min-h-14 rounded-xl border-2 border-navy-300 text-base font-bold text-navy-900 disabled:opacity-50">
          Clear
        </button>
        <button type="button" onClick={use} disabled={!hasInk} className="min-h-14 rounded-xl bg-navy-900 text-base font-extrabold text-white disabled:opacity-50">
          Use this
        </button>
      </div>
    </div>
  );
}
