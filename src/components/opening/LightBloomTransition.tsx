import { useEffect, useRef, useState } from 'react';
import type { LightTransitionConfig } from '../../types/invitation';

interface LightBloomTransitionProps {
  active: boolean;
  config: LightTransitionConfig;
  prefersReducedMotion: boolean;
  onWhiteoutPeak: () => void;
  onComplete: () => void;
}

type TransitionStage = 'idle' | 'blooming' | 'whiteout' | 'fading-out';

/**
 * Soft champagne-gold light bloom originating from the exact centre of the
 * centered wax seal, expanding outward into a brief full-screen whiteout,
 * then fading smoothly to reveal the landing page.
 */
export function LightBloomTransition({
  active,
  config,
  prefersReducedMotion,
  onWhiteoutPeak,
  onComplete,
}: LightBloomTransitionProps) {
  const [stage, setStage] = useState<TransitionStage>('idle');

  const onWhiteoutPeakRef = useRef(onWhiteoutPeak);
  onWhiteoutPeakRef.current = onWhiteoutPeak;

  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (!active) {
      setStage('idle');
      return;
    }

    let cancelled = false;
    const timers: number[] = [];
    let rafId: number | null = null;

    const after = (ms: number, fn: () => void) => {
      const id = window.setTimeout(() => {
        if (!cancelled) {
          fn();
        }
      }, ms);
      timers.push(id);
    };

    if (prefersReducedMotion) {
      setStage('whiteout');
      after(240, () => {
        onWhiteoutPeakRef.current();
        setStage('fading-out');
        after(config.reducedMotionFadeMs, () => {
          onCompleteRef.current();
        });
      });

      return () => {
        cancelled = true;
        timers.forEach((t) => window.clearTimeout(t));
      };
    }

    setStage('idle');

    // Brief beat so the completed progress ring registers before bloom starts
    after(config.ringCompletePauseMs, () => {
      rafId = window.requestAnimationFrame(() => {
        rafId = window.requestAnimationFrame(() => {
          if (cancelled) {
            return;
          }
          setStage('blooming');

          after(Math.round(config.bloomExpandMs * 0.65), () => {
            setStage('whiteout');

            after(
              Math.round(config.bloomExpandMs * 0.35) + config.whiteoutHoldMs,
              () => {
                onWhiteoutPeakRef.current();
                setStage('fading-out');

                after(config.whiteoutFadeMs, () => {
                  onCompleteRef.current();
                });
              }
            );
          });
        });
      });
    });

    return () => {
      cancelled = true;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [active, config, prefersReducedMotion]);

  if (!active) {
    return null;
  }

  const isExpanded = stage === 'blooming' || stage === 'whiteout';
  const isWhiteoutVisible = stage === 'whiteout';
  const isFadingOut = stage === 'fading-out';

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-50 overflow-hidden pointer-events-none"
    >
      {/* Champagne-gold light bloom expanding from the exact center of the seal */}
      {!prefersReducedMotion && !isFadingOut && (
        <div
          style={{
            background: `radial-gradient(circle at center, ${config.bloomCoreColor} 0%, ${config.bloomMidColor} 26%, ${config.bloomOuterColor} 52%, rgba(206, 158, 71, 0.32) 70%, rgba(206, 158, 71, 0) 84%)`,
            transform: isExpanded
              ? 'translate(-50%, -50%) scale(1)'
              : 'translate(-50%, -50%) scale(0.02)',
            opacity: isExpanded ? 1 : 0,
            transitionProperty: 'transform, opacity',
            transitionDuration: `${config.bloomExpandMs}ms, ${Math.round(config.bloomExpandMs * 0.38)}ms`,
            transitionTimingFunction: `${config.bloomEasing}, ease-out`,
          }}
          className="absolute top-1/2 left-1/2 h-[260vmax] w-[260vmax] will-change-transform"
        />
      )}

      {/* Full-screen warm whiteout that fades smoothly to reveal the landing page */}
      <div
        style={{
          backgroundColor: config.whiteoutColor,
          opacity: isWhiteoutVisible ? 1 : 0,
          transitionProperty: 'opacity',
          transitionDuration: isFadingOut
            ? `${prefersReducedMotion ? config.reducedMotionFadeMs : config.whiteoutFadeMs}ms`
            : `${prefersReducedMotion ? 220 : Math.round(config.bloomExpandMs * 0.45)}ms`,
          transitionTimingFunction: config.fadeEasing,
        }}
        className="absolute inset-0 will-change-opacity"
      />
    </div>
  );
}
