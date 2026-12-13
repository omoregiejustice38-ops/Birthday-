import { useCallback, useEffect, useRef, useState } from 'react';
import type { HapticPulseConfig } from '../types/invitation';

interface UseHapticPulseResult {
  isVibrationSupported: boolean;
  visualPulseCount: number;
  startPulses: () => void;
  updateProgress: (progress: number) => void;
  completePulses: () => void;
  stopPulses: () => void;
}

function triggerHardwareVibration(durationMs: number): void {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.vibrate !== 'function'
  ) {
    return;
  }

  try {
    // A single short pulse is more consistently implemented than vibration patterns.
    // The call is made synchronously from the press gesture (required by some browsers).
    const didVibrate = navigator.vibrate(Math.max(0, Math.min(durationMs, 250)));
    if (didVibrate === false && durationMs > 0) {
      navigator.vibrate(55);
    }
  } catch {
    // Fallback silently when vibration is disabled, blocked, or unsupported
  }
}

/**
 * Coordinates crisp, non-looping haptic feedback for long-press interactions:
 * 1. Fires a noticeable initial vibration synchronously on press start.
 * 2. Prevents repeated vibration loops while the user continues holding.
 * 3. Fires a distinct, stronger vibration when the long press completes.
 * Safely degrades to visual-only pulse cues when `navigator.vibrate` is unavailable.
 */
export function useHapticPulse(config: HapticPulseConfig): UseHapticPulseResult {
  const isVibrationSupported =
    typeof navigator !== 'undefined' &&
    typeof navigator.vibrate === 'function' &&
    (typeof window === 'undefined' || window.isSecureContext);

  const [visualPulseCount, setVisualPulseCount] = useState(0);

  const activeRef = useRef(false);
  const completedRef = useRef(false);
  const configRef = useRef(config);
  configRef.current = config;

  const startPulses = useCallback(() => {
    if (activeRef.current || completedRef.current) {
      return;
    }
    activeRef.current = true;

    // Trigger initial tactile vibration synchronously within the user touch/pointer gesture
    triggerHardwareVibration(configRef.current.pulseDurationMs);
    setVisualPulseCount((count) => count + 1);
  }, []);

  const updateProgress = useCallback((_progress: number) => {
    // Intentionally does not re-trigger hardware vibration during hold
  }, []);

  const stopPulses = useCallback(() => {
    if (!activeRef.current) {
      return;
    }
    activeRef.current = false;
    triggerHardwareVibration(0);
  }, []);

  const completePulses = useCallback(() => {
    if (completedRef.current) {
      return;
    }
    completedRef.current = true;
    activeRef.current = false;

    // Distinct, stronger completion pulse (no preceding vibrate(0) cancellation race)
    triggerHardwareVibration(configRef.current.completionPulseMs);
    setVisualPulseCount((count) => count + 1);
  }, []);

  useEffect(() => {
    return () => {
      if (activeRef.current) {
        activeRef.current = false;
        triggerHardwareVibration(0);
      }
    };
  }, []);

  return {
    isVibrationSupported,
    visualPulseCount,
    startPulses,
    updateProgress,
    completePulses,
    stopPulses,
  };
}
