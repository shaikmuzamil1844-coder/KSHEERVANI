import { useEffect, useRef, useState } from 'react';

interface MicVisualizerProps {
  active: boolean;
}

const BAR_COUNT = 16;

/**
 * Live Web Audio API waveform & shed-level meter.
 * Visualizes real microphone energy while listening and releases the stream cleanly when stopped.
 */
export function MicVisualizer({ active }: MicVisualizerProps) {
  const [levels, setLevels] = useState<number[]>(() => new Array(BAR_COUNT).fill(0.08));
  const [shedLabel, setShedLabel] = useState<'Quiet' | 'Speaking' | 'Loud Shed'>('Quiet');
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!active || typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setLevels(new Array(BAR_COUNT).fill(0.08));
      setShedLabel('Quiet');
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;

    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((mediaStream) => {
        if (cancelled) {
          mediaStream.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = mediaStream;
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        ctx = new AudioCtx();
        const source = ctx.createMediaStreamSource(mediaStream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        analyser.smoothingTimeConstant = 0.72;
        source.connect(analyser);

        const data = new Uint8Array(analyser.frequencyBinCount);
        let lastFrame = 0;

        const tick = (ts: number) => {
          if (cancelled) return;
          if (ts - lastFrame >= 55) {
            lastFrame = ts;
            analyser.getByteFrequencyData(data);
            const next: number[] = [];
            let sum = 0;
            for (let i = 0; i < BAR_COUNT; i += 1) {
              const raw = data[i % data.length] / 255;
              sum += raw;
              next.push(Math.max(0.1, Math.min(1, raw * 1.45)));
            }
            const avg = sum / BAR_COUNT;
            setShedLabel(avg > 0.36 ? 'Loud Shed' : avg > 0.14 ? 'Speaking' : 'Quiet');
            setLevels(next);
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      })
      .catch(() => {
        // Mic visualizer is non-blocking; Web Speech API handles permission prompt separately
      });

    return () => {
      cancelled = true;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      stream?.getTracks().forEach((t) => t.stop());
      if (ctx && ctx.state !== 'closed') {
        void ctx.close();
      }
    };
  }, [active]);

  if (!active) return null;

  return (
    <div className="flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-950/30 px-3 py-1.5">
      <div className="flex h-6 items-end gap-0.5" aria-hidden="true">
        {levels.map((lvl, idx) => (
          <span
            key={idx}
            className="w-1 rounded-full bg-emerald-400 transition-[height] duration-75"
            style={{ height: `${Math.round(lvl * 22)}px` }}
          />
        ))}
      </div>
      <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
        {shedLabel}
      </span>
    </div>
  );
}
