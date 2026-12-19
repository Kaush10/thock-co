import React, { useEffect, useRef } from 'react';

interface VolumeTogglePhoneProps {
  muted: boolean;
  onToggle: () => void;
  className?: string;
}

const DOT_POSITIONS = [
  { left: 0, top: 0 }, { left: 12, top: 0 }, { left: 24, top: 0 },
  { left: 0, top: 12 }, { left: 12, top: 12 }, { left: 24, top: 12 },
  { left: 0, top: 24 }, { left: 12, top: 24 }, { left: 24, top: 24 },
];

export const VolumeTogglePhone: React.FC<VolumeTogglePhoneProps> = ({ muted, onToggle, className = '' }) => {
  const animationRef = useRef<number>();
  const spanRefs = useRef<(HTMLSpanElement | null)[]>([]);

  const isDark = !document.documentElement.classList.contains('light');
  const onColor = isDark ? '#FF00AA' : '#b89c70';
  const offColor = isDark ? '#333' : '#ccc';

  useEffect(() => {
    const mediaQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    let running = false;

    const resetRestingPositions = () => {
      spanRefs.current.forEach((span, i) => {
        if (!span) return;
        span.style.top = `${DOT_POSITIONS[i].top}px`;
      });
    };

    const stop = () => {
      running = false;
      if (animationRef.current !== undefined) {
        cancelAnimationFrame(animationRef.current);
        animationRef.current = undefined;
      }
      resetRestingPositions();
    };

    const animate = (t: number) => {
      if (!running) return;
      const time = t / 1000;
      spanRefs.current.forEach((span, i) => {
        if (!span) return;
        const { top } = DOT_POSITIONS[i];
        const phaseOffset = i * 0.2;
        const vibrationY = Math.sin(time * 2.5 + phaseOffset) * 2.0;
        span.style.top = `${top + vibrationY}px`;
      });
      if (running) {
        animationRef.current = requestAnimationFrame(animate);
      }
    };

    const sync = () => {
      const reducedMotion = mediaQuery?.matches ?? false;
      if (muted || document.hidden || reducedMotion) {
        stop();
        return;
      }
      if (!running) {
        running = true;
        animationRef.current = requestAnimationFrame(animate);
      }
    };

    sync();
    document.addEventListener('visibilitychange', sync);
    mediaQuery?.addEventListener('change', sync);

    return () => {
      document.removeEventListener('visibilitychange', sync);
      mediaQuery?.removeEventListener('change', sync);
      running = false;
      if (animationRef.current !== undefined) {
        cancelAnimationFrame(animationRef.current);
        animationRef.current = undefined;
      }
    };
  }, [muted]);

  // Update dot colors when muted state changes (not in RAF — only on toggle)
  useEffect(() => {
    spanRefs.current.forEach(span => {
      if (!span) return;
      span.style.background = muted ? offColor : onColor;
      span.style.transition = muted ? 'all 0.4s cubic-bezier(.8,.5,.2,1.4)' : 'none';
    });
  }, [muted, onColor, offColor]);

  return (
    <button
      type="button"
      aria-label={muted ? 'Unmute' : 'Mute'}
      aria-pressed={!muted}
      className={`volume-toggle-phone ${className}`}
      style={{ width: 30, height: 30, position: 'relative', background: 'none', border: 'none', padding: 0, cursor: 'pointer', display: 'inline-block' }}
      onClick={onToggle}
    >
      {DOT_POSITIONS.map(({ left }, i) => (
        <span
          key={i}
          ref={el => { spanRefs.current[i] = el; }}
          style={{
            position: 'absolute',
            left,
            top: DOT_POSITIONS[i].top,
            width: 5,
            height: 5,
            borderRadius: '50%',
            display: 'block',
            background: muted ? offColor : onColor,
          }}
        />
      ))}
    </button>
  );
};

