import { useEffect, useState } from 'react';

/**
 * Reduces mono audio samples to `columns` normalized peak values in [0, 1].
 * Handles clips shorter than `columns` without creating zero-size slices.
 */
export function computeWaveformPeaks(samples: ArrayLike<number>, columns: number): number[] {
  if (!Number.isFinite(columns)) return [];
  const colCount = Math.floor(columns);
  if (colCount <= 0) return [];
  const sampleCount = samples.length;
  if (sampleCount <= 0) return Array.from({ length: colCount }, () => 0);

  const raw = Array.from({ length: colCount }, (_, col) => {
    const start = Math.min(sampleCount - 1, Math.floor((col * sampleCount) / colCount));
    const end = Math.min(sampleCount, Math.max(start + 1, Math.floor(((col + 1) * sampleCount) / colCount)));
    let peak = 0;
    for (let i = start; i < end; i++) {
      const sample = samples[i];
      if (Number.isFinite(sample)) peak = Math.max(peak, Math.abs(sample));
    }
    return peak;
  });

  const loudest = Math.max(...raw, 1e-6);
  // Square root lifts quiet keystrokes so the meter isn't all spikes.
  return raw.map((p) => Math.sqrt(p / loudest));
}

/**
 * Reads an audio file and reduces it to `columns` peak values (0–1), for
 * drawing as a DotWave. Returns null until it's ready, or if it fails.
 */
export function useWaveform(src: string | undefined, columns: number) {
  const [wave, setWave] = useState<{ src: string; peaks: number[] }>();

  useEffect(() => {
    setWave(undefined);
    if (!src) return;

    const controller = new AbortController();

    fetch(src, { signal: controller.signal })
      .then((response) => {
        // A board without a recording gets a 404 (or the dev server's HTML fallback); that's expected.
        const type = response.headers.get('content-type') ?? '';
        if (!response.ok || type.includes('text/html')) return null;
        return response.arrayBuffer();
      })
      .then((data) => {
        if (!data || controller.signal.aborted) return null;
        return new OfflineAudioContext(1, 1, 44100).decodeAudioData(data);
      })
      .then((buffer) => {
        if (!buffer || controller.signal.aborted) return;
        setWave({ src, peaks: computeWaveformPeaks(buffer.getChannelData(0), columns) });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) return;
        console.warn('waveform:', error);
      });

    return () => controller.abort();
  }, [src, columns]);

  return wave && wave.src === src && wave.peaks.length === columns ? wave.peaks : null;
}
