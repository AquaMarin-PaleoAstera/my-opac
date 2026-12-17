import { useEffect, useRef, useState } from 'react';
import { classifyBarcode, type ScanKind } from '../lib/isbn';

interface DetectedBarcode {
  rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedBarcode[]>;
}
interface BarcodeDetectorCtor {
  new (opts?: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}

async function nativeDetector(): Promise<BarcodeDetectorLike | null> {
  const BD = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (!BD) return null;
  try {
    const formats = (await BD.getSupportedFormats?.()) ?? [];
    if (!formats.includes('ean_13')) return null;
    return new BD({ formats: ['ean_13'] });
  } catch {
    return null;
  }
}

interface Props {
  onDetect: (code: string, kind: Exclude<ScanKind, 'ignored' | 'unknown'>) => void;
  paused?: boolean;
}

/**
 * カメラでISBN / 雑誌JANを読み取る。
 * BarcodeDetector API（Android Chrome 等）を優先し、非対応環境では @zxing/browser にフォールバック。
 */
export function BarcodeScanner({ onDetect, paused }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [engine, setEngine] = useState<'native' | 'zxing' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const onDetectRef = useRef(onDetect);
  onDetectRef.current = onDetect;
  const lastRef = useRef<{ code: string; at: number } | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let zxingControls: { stop(): void } | null = null;

    const handle = (raw: string) => {
      if (pausedRef.current) return;
      const { kind, code } = classifyBarcode(raw);
      if (kind === 'ignored') {
        setHint('下段の価格コード（192…）です。上段のISBN（978…）を読み取ってください。');
        return;
      }
      if (kind === 'unknown') {
        setHint(`未対応のコードです: ${code}`);
        return;
      }
      const now = Date.now();
      if (lastRef.current && lastRef.current.code === code && now - lastRef.current.at < 4000) return;
      lastRef.current = { code, at: now };
      setHint(null);
      navigator.vibrate?.(80);
      onDetectRef.current(code, kind);
    };

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('このブラウザではカメラを利用できません（HTTPS または localhost で開いてください）。');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch (e) {
        setError(`カメラを起動できませんでした: ${(e as Error).message}`);
        return;
      }
      if (stopped) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const video = videoRef.current!;
      const detector = await nativeDetector();
      if (detector) {
        setEngine('native');
        video.srcObject = stream;
        await video.play().catch(() => {});
        const loop = async () => {
          if (stopped) return;
          if (!pausedRef.current && video.readyState >= 2) {
            try {
              const codes = await detector.detect(video);
              for (const c of codes) handle(c.rawValue);
            } catch {
              /* フレーム単位の失敗は無視 */
            }
          }
          timer = setTimeout(loop, 180);
        };
        void loop();
      } else {
        setEngine('zxing');
        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([import('@zxing/browser'), import('@zxing/library')]);
        if (stopped) return;
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13]);
        hints.set(DecodeHintType.TRY_HARDER, true);
        const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 150 });
        zxingControls = await reader.decodeFromStream(stream, video, (result) => {
          if (result) handle(result.getText());
        });
        if (stopped) zxingControls.stop();
      }
    })();

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      zxingControls?.stop();
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="space-y-2">
      <div className="relative mx-auto aspect-[4/3] max-w-md overflow-hidden rounded-lg bg-black">
        <video ref={videoRef} className="h-full w-full object-cover" playsInline muted autoPlay />
        <div className="pointer-events-none absolute inset-x-8 top-1/2 h-24 -translate-y-1/2 rounded border-2 border-white/70 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
        <div className="pointer-events-none absolute inset-x-10 top-1/2 h-px bg-red-500/80" />
        {paused && <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-sm text-white">一時停止中</div>}
      </div>
      {error && <p className="text-center text-sm text-red-600">{error}</p>}
      {hint && <p className="text-center text-xs text-amber-700">{hint}</p>}
      {engine && <p className="text-center text-[10px] text-slate-400">読取エンジン: {engine === 'native' ? 'BarcodeDetector API' : 'ZXing（フォールバック）'}</p>}
    </div>
  );
}
