import { useEffect, useRef, useState, useCallback, useSyncExternalStore } from 'react';
import { VolumeTogglePhone } from './VolumeTogglePhone';
import { setAmbientVolume, toggleAmbient, useAmbient } from '../lib/ambient';
import './VolumeControl.css';

interface VolumeControlProps {
  className?: string;
}

const COARSE = '(pointer: coarse)';
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

function makeMediaQueryStore(queryString: string) {
  return {
    subscribe(onChange: () => void) {
      const query = window.matchMedia(queryString);
      query.addEventListener('change', onChange);
      return () => query.removeEventListener('change', onChange);
    },
    getSnapshot() {
      return window.matchMedia(queryString).matches;
    },
  };
}

const coarsePointerStore = makeMediaQueryStore(COARSE);
const reducedMotionStore = makeMediaQueryStore(REDUCED_MOTION);

function subscribeVisibility(onChange: () => void) {
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
}

function getDocumentHidden() {
  return document.hidden;
}

/** Ambient music control: a dot toggle on touch screens, the dot-matrix slider elsewhere. */
export const VolumeControl: React.FC<VolumeControlProps> = ({ className = '' }) => {
  const { on } = useAmbient();
  const isCoarse = useSyncExternalStore(coarsePointerStore.subscribe, coarsePointerStore.getSnapshot);
  if (isCoarse) {
    return (
      <div className={`volume-control ${className}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
        <VolumeTogglePhone muted={!on} onToggle={toggleAmbient} />
      </div>
    );
  }
  return <VolumeSlider className={className} />;
};

const VolumeSlider: React.FC<VolumeControlProps> = ({ className = '' }) => {
  const ambient = useAmbient();
  const reducedMotion = useSyncExternalStore(reducedMotionStore.subscribe, reducedMotionStore.getSnapshot);
  const isHidden = useSyncExternalStore(subscribeVisibility, getDocumentHidden);
  // The slider shows 0 while the music is off, and remembers the real level for later.
  const volume = ambient.on ? ambient.volume : 0;
  const setVolume = setAmbientVolume;

  // Touch state
  const [isTouching, setIsTouching] = useState(false);
  const inactivityTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTouchTime = useRef<number>(0);
  // Helper: collapse matrix after inactivity
  const startInactivityTimer = useCallback(() => {
    if (inactivityTimer.current) clearTimeout(inactivityTimer.current);
    inactivityTimer.current = setTimeout(() => {
      setIsHovered(false);
      setIsDragging(false);
      setIsTouching(false);
      inactivityTimer.current = null;
    }, 2000);
  }, []);

  // Clear inactivity timer on unmount
  useEffect(() => {
    return () => {
      if (inactivityTimer.current) {
        clearTimeout(inactivityTimer.current);
        inactivityTimer.current = null;
      }
    };
  }, []);

  // Helper: collapse matrix on outside tap/click
  useEffect(() => {
    function handleOutside(e: MouseEvent | TouchEvent) {
      if (!canvasRef.current) return;
      if (!(e.target instanceof Node)) return;
      if (!canvasRef.current.contains(e.target as Node)) {
        setIsHovered(false);
        setIsDragging(false);
        setIsTouching(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, []);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const canvasMetricsRef = useRef<{
    width: number;
    height: number;
    dpr: number;
    ctx: CanvasRenderingContext2D | null;
  }>({ width: 0, height: 0, dpr: 1, ctx: null });
  const [isHovered, setIsHovered] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [revealProgress, setRevealProgress] = useState(0); // For smooth reveal animation
  const revealProgressRef = useRef(0);
  const revealAnimationRef = useRef<number>();

  // Resize canvas backing store only when measured dimensions or DPR actually change
  const syncCanvasSize = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return null;

    const rect = canvas.parentElement?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;

    const dpr = window.devicePixelRatio || 1;
    const backingWidth = Math.round(rect.width * dpr);
    const backingHeight = Math.round(rect.height * dpr);
    const metrics = canvasMetricsRef.current;

    const sizeChanged =
      metrics.width !== rect.width ||
      metrics.height !== rect.height ||
      metrics.dpr !== dpr ||
      canvas.width !== backingWidth ||
      canvas.height !== backingHeight;

    if (sizeChanged) {
      canvas.width = backingWidth;
      canvas.height = backingHeight;
      metrics.width = rect.width;
      metrics.height = rect.height;
      metrics.dpr = dpr;
      metrics.ctx = canvas.getContext('2d');
    } else if (!metrics.ctx) {
      metrics.ctx = canvas.getContext('2d');
    }

    const ctx = metrics.ctx;
    if (!ctx) return null;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, width: metrics.width, height: metrics.height };
  }, []);

  // Draw the control
  const drawControl = useCallback((forceMeasure = false) => {
    const metrics = canvasMetricsRef.current;
    const currentDpr = window.devicePixelRatio || 1;
    const needsMeasure =
      forceMeasure ||
      !metrics.ctx ||
      metrics.width <= 0 ||
      metrics.height <= 0 ||
      metrics.dpr !== currentDpr;

    let ctx: CanvasRenderingContext2D;
    let width: number;
    let height: number;

    if (needsMeasure) {
      const surface = syncCanvasSize();
      if (!surface) return;
      ctx = surface.ctx;
      width = surface.width;
      height = surface.height;
    } else {
      ctx = metrics.ctx!;
      width = metrics.width;
      height = metrics.height;
      ctx.setTransform(metrics.dpr, 0, 0, metrics.dpr, 0, 0);
    }

    // Clear canvas
    ctx.clearRect(0, 0, width, height);

    // Get theme colors
    const isDark = !document.documentElement.classList.contains('light');
    const fillColor = isDark ? '#FF00AA' : '#b89c70';
    const bgDotColor = isDark ? '#333' : '#ccc';

    const cols = 36;
    const rows = 9;
    // Pack rows much closer - dots should be as far apart vertically as horizontally
    const cellWidth = width / cols;
    const cellHeight = cellWidth; // Make vertical spacing same as horizontal
    const actualHeight = cellHeight * rows;
    const yOffset = (height - actualHeight) / 2; // Center vertically
    
    const dotRadius = cellWidth * 0.35; // Slightly larger dots
    const centerRow = Math.floor(rows / 2);

    // Calculate fill width based on volume
    const fillPercentage = volume / 100;
    const fillWidth = width * fillPercentage;

    // Draw static line background when volume >= 50% for helix effect
    if (volume >= 50) {
      ctx.save();
      ctx.globalAlpha = 0.9; // 90% opacity as requested
      
      for (let col = 0; col < cols; col++) {
        const x = col * cellWidth + cellWidth / 2;
        const y = yOffset + centerRow * cellHeight + cellHeight / 2;
        const isFilled = x <= fillWidth;
        
        ctx.beginPath();
        ctx.arc(x, y, dotRadius, 0, Math.PI * 2);
        ctx.fillStyle = isFilled ? fillColor : bgDotColor;
        ctx.fill();
      }
      
      ctx.restore();
    }

    // Always draw the vibrating line when not hovered (fade in during transition)
    if (!isHovered && !isDragging) {
      // Draw vibrating line with alpha based on how much matrix has faded
      const lineAlpha = Math.max(0, 1 - (revealProgress / 0.3)); // Fade in as matrix fades out
      
      ctx.save();
      ctx.globalAlpha = lineAlpha;
      
      for (let col = 0; col < cols; col++) {
        const x = col * cellWidth + cellWidth / 2;
        const baseY = yOffset + centerRow * cellHeight + cellHeight / 2;
        
        // Add vibration effect with enhanced speed above 50% (only if volume > 0 and motion allowed)
        let vibrationOffset = 0;
        if (volume > 0 && !reducedMotion) {
          let animationSpeed = 0.005; // Base speed
          const intensity = (volume / 100) * 2; // Linear intensity scaling only
          
          if (volume >= 50) {
            // 10% speed increase after hitting 50%
            animationSpeed = 0.005 * 1.1;
            // No intensity boost - just keep linear scaling
          }
          
          const time = Date.now() * animationSpeed;
          const phaseOffset = col * 0.2;
          vibrationOffset = Math.sin(time + phaseOffset) * intensity;
        }
        
        const finalY = baseY + vibrationOffset;
        const isFilled = x <= fillWidth;
        
        ctx.beginPath();
        ctx.arc(x, finalY, dotRadius, 0, Math.PI * 2);
        ctx.fillStyle = isFilled ? fillColor : bgDotColor;
        ctx.fill();
      }
      
      ctx.restore();
    }

    // Show matrix with fade-out during transition
    if (isHovered || isDragging || revealProgress > 0) {
      // Full matrix mode with animated reveal
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const x = col * cellWidth + cellWidth / 2;
          const y = yOffset + row * cellHeight + cellHeight / 2;

          // Calculate reveal progress with logarithmic timing - center fast, outer slow
          const distanceFromCenter = Math.abs(row - centerRow);
          
          // Logarithmic progression: center rows appear fastest, outer rows slower and later
          const levelStartDelay = distanceFromCenter * 0.2; // Each level waits 20% of total time
          const levelFadeDuration = 0.6; // Each level takes 60% of remaining time to fade
          
          // Calculate fade progress for this level
          let rowRevealProgress = 0;
          if (revealProgress > levelStartDelay) {
            const levelProgress = Math.min(1, (revealProgress - levelStartDelay) / levelFadeDuration);
            // Smooth ease-in-out curve for natural fade
            rowRevealProgress = 0.5 - 0.5 * Math.cos(levelProgress * Math.PI);
          }

          // Only draw if this row should be revealed
          if (distanceFromCenter === 0 || rowRevealProgress > 0) {
            const isFilled = x <= fillWidth;

            // Apply fade-in effect for revealing rows
            const alpha = distanceFromCenter === 0 ? 1 : rowRevealProgress;
            
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.beginPath();
            ctx.arc(x, y, dotRadius, 0, Math.PI * 2);
            
            // All dots use regular fill colors (no volume icon)
            ctx.fillStyle = isFilled ? fillColor : bgDotColor;
            ctx.fill();
            ctx.restore();
          }
        }
      }
    }
  }, [isHovered, isDragging, volume, reducedMotion, syncCanvasSize, revealProgress]);

  const updateVolumeFromPosition = useCallback((e: React.MouseEvent | MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0) return;
    const x = e.clientX - rect.left;
    const percentage = Math.max(0, Math.min(1, x / rect.width));
    const newVolume = Math.round(percentage * 100);
    setVolume(newVolume);
  }, [setVolume]);

  // Handle mouse interactions
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    // If a touch just happened, ignore this mouse event (prevents double trigger)
    if (Date.now() - lastTouchTime.current < 500) return;
    setIsDragging(true);
    setIsHovered(true);
    updateVolumeFromPosition(e);
  }, [updateVolumeFromPosition]);

  const handleMouseMove = useCallback((e: MouseEvent) => {
    if (isDragging) {
      updateVolumeFromPosition(e);
    }
  }, [isDragging, updateVolumeFromPosition]);

  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  // Setup event listeners
  useEffect(() => {
    if (isDragging) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
      return () => {
        document.removeEventListener('mousemove', handleMouseMove);
        document.removeEventListener('mouseup', handleMouseUp);
      };
    }
  }, [isDragging, handleMouseMove, handleMouseUp]);

  // Helper: update volume from touch position
  const updateVolumeFromTouch = useCallback((e: React.TouchEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0) return;
    const touch = e.touches[0] || e.changedTouches[0];
    if (!touch) return;
    const x = touch.clientX - rect.left;
    const percentage = Math.max(0, Math.min(1, x / rect.width));
    const newVolume = Math.round(percentage * 100);
    setVolume(newVolume);
  }, [setVolume]);

  // Touch handlers
  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    lastTouchTime.current = Date.now();
    setIsTouching(true);
    setIsHovered(true);
    setIsDragging(false); // Only start dragging on move
    if (inactivityTimer.current) clearTimeout(inactivityTimer.current);
    // Prevent scrolling
    e.preventDefault();
    // Do NOT set volume on initial tap
  }, []);

  const handleTouchMove = useCallback((e: React.TouchEvent) => {
    if (!isTouching) return;
    setIsDragging(true); // Start dragging on first move
    // Prevent scrolling
    e.preventDefault();
    updateVolumeFromTouch(e);
  }, [isTouching, updateVolumeFromTouch]);

  const handleTouchEnd = useCallback(() => {
    setIsTouching(false);
    setIsDragging(false);
    startInactivityTimer();
  }, [startInactivityTimer]);

  // Draw once whenever visual state, visibility, or motion preferences change
  useEffect(() => {
    if (isHidden) return;
    drawControl();
  }, [isHovered, isDragging, volume, revealProgress, isHidden, reducedMotion, drawControl]);

  // Handle reveal animation on hover with proper cleanup
  useEffect(() => {
    if (revealAnimationRef.current !== undefined) {
      cancelAnimationFrame(revealAnimationRef.current);
      revealAnimationRef.current = undefined;
    }

    const targetProgress = isHovered || isDragging ? 1 : 0;
    const startProgress = revealProgressRef.current;

    if (startProgress === targetProgress) {
      return;
    }

    if (reducedMotion || isHidden) {
      revealProgressRef.current = targetProgress;
      setRevealProgress(targetProgress);
      return;
    }

    const isExpanding = targetProgress > startProgress;
    // Set duration based on direction (20% longer for closing)
    const duration = isExpanding ? 800 : 960;
    const startTime = performance.now();

    // Bounce easing function - overshoots and settles back (for expansion only)
    const easeOutBounce = (t: number): number => {
      if (t < 1 / 2.75) {
        return 7.5625 * t * t;
      } else if (t < 2 / 2.75) {
        return 7.5625 * (t -= 1.5 / 2.75) * t + 0.75;
      } else if (t < 2.5 / 2.75) {
        return 7.5625 * (t -= 2.25 / 2.75) * t + 0.9375;
      } else {
        return 7.5625 * (t -= 2.625 / 2.75) * t + 0.984375;
      }
    };

    // Smooth ease-out for closing (cascade fade)
    const easeOut = (t: number): number => {
      return 1 - Math.pow(1 - t, 3);
    };

    const animateReveal = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, Math.max(0, elapsed / duration));
      const easedProgress = isExpanding ? easeOutBounce(progress) : easeOut(progress);
      const newProgress =
        progress >= 1
          ? targetProgress
          : startProgress + (targetProgress - startProgress) * easedProgress;

      revealProgressRef.current = newProgress;
      setRevealProgress(newProgress);

      if (progress < 1) {
        revealAnimationRef.current = requestAnimationFrame(animateReveal);
      } else {
        revealAnimationRef.current = undefined;
      }
    };

    revealAnimationRef.current = requestAnimationFrame(animateReveal);

    return () => {
      if (revealAnimationRef.current !== undefined) {
        cancelAnimationFrame(revealAnimationRef.current);
        revealAnimationRef.current = undefined;
      }
    };
  }, [isHovered, isDragging, reducedMotion, isHidden]);

  // Continuous vibration animation only when audible, collapsed, visible, and motion is allowed
  useEffect(() => {
    if (isHovered || isDragging || volume <= 0 || isHidden || reducedMotion) return;

    let vibrationAnimationId = 0;

    const updateVibration = () => {
      drawControl();
      vibrationAnimationId = requestAnimationFrame(updateVibration);
    };

    vibrationAnimationId = requestAnimationFrame(updateVibration);

    return () => {
      if (vibrationAnimationId) {
        cancelAnimationFrame(vibrationAnimationId);
      }
    };
  }, [isHovered, isDragging, volume, isHidden, reducedMotion, drawControl]);

  // Re-measure and redraw on resize
  useEffect(() => {
    const handleResize = () => {
      if (!document.hidden) drawControl(true);
    };

    window.addEventListener('resize', handleResize);
    const parent = canvasRef.current?.parentElement;
    const observer =
      typeof ResizeObserver !== 'undefined' && parent
        ? new ResizeObserver(handleResize)
        : null;
    if (observer && parent) observer.observe(parent);

    return () => {
      window.removeEventListener('resize', handleResize);
      observer?.disconnect();
    };
  }, [drawControl]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') setVolume((ambient.on ? volume : 0) + 10);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') setVolume(volume - 10);
    else if (e.key === 'Enter' || e.key === ' ') toggleAmbient();
    else return;
    e.preventDefault();
  };

  return (
    <div className={`volume-control ${className}`} title="ambient music">
      <canvas
        ref={canvasRef}
        className="volume-canvas"
        onMouseDown={handleMouseDown}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        tabIndex={0}
        role="slider"
        aria-label="Ambient music volume"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={volume}
        aria-valuetext={ambient.on ? `${volume}%` : 'off'}
        onKeyDown={handleKeyDown}
        onFocus={() => setIsHovered(true)}
        onBlur={() => setIsHovered(false)}
      />
    </div>
  );
};
