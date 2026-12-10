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

/**
 * Coordinates progressive discrete pulse timing during a long press.
 * Calls `navigator.vibrate` where supported and emits a synchronized visual pulse
 * counter so unsupported browsers (such as iOS Safari) receive subtle visual-only feedback.
 */
export function useHapticPulse(config: HapticPulseConfig): UseHapticPulseResult {
  const isVibrationSupported =
    typeof navigator !== 'undefined' &&
    typeof navigator.vibrate === 'function';

  const [visualPulseCount, setVisualPulseCount] = useState(0);

  const activeRef = useRef(false);
  const progressRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const configRef = useRef(config);
  configRef.current = config;

  const clearScheduledTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const cancelHardwareVibration = useCallback(() => {
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    ) {
      try {
        navigator.vibrate(0);
      } catch {
        // Ignore environments where vibration calls are restricted
      }
    }
  }, []);

  const triggerSinglePulse = useCallback((durationMs: number) => {
    setVisualPulseCount((count) => count + 1);
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    ) {
      try {
        navigator.vibrate(durationMs);
      } catch {
        // Fallback silently to visual-only pulse
      }
    }
  }, []);

  const scheduleNextPulse = useCallback(() => {
    if (!activeRef.current) {
      return;
    }

    const { pulseDurationMs, maxIntervalMs, minIntervalMs } = configRef.current;
    const clampedProgress = Math.max(0, Math.min(1, progressRef.current));

    // Gradually shorten the interval between pulses as the hold progresses
    const easedProgress = Math.pow(clampedProgress, 1.15);
    const nextInterval = Math.round(
      maxIntervalMs - (maxIntervalMs - minIntervalMs) * easedProgress
    );

    timerRef.current = window.setTimeout(() => {
      if (!activeRef.current) {
        return;
      }
      triggerSinglePulse(pulseDurationMs);
      scheduleNextPulse();
    }, nextInterval);
  }, [triggerSinglePulse]);

  const startPulses = useCallback(() => {
    clearScheduledTimer();
    activeRef.current = true;
    progressRef.current = 0;

    // Immediate gentle initial pulse on press start
    triggerSinglePulse(configRef.current.pulseDurationMs);
    scheduleNextPulse();
  }, [clearScheduledTimer, scheduleNextPulse, triggerSinglePulse]);

  const updateProgress = useCallback((progress: number) => {
    progressRef.current = Math.max(0, Math.min(1, progress));
  }, []);

  const stopPulses = useCallback(() => {
    activeRef.current = false;
    progressRef.current = 0;
    clearScheduledTimer();
    cancelHardwareVibration();
  }, [cancelHardwareVibration, clearScheduledTimer]);

  const completePulses = useCallback(() => {
    activeRef.current = false;
    progressRef.current = 1;
    clearScheduledTimer();
    cancelHardwareVibration();

    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    ) {
      try {
        navigator.vibrate(configRef.current.completionPulseMs);
      } catch {
        // Fallback silently
      }
    }
    setVisualPulseCount((count) => count + 1);
  }, [cancelHardwareVibration, clearScheduledTimer]);

  useEffect(() => {
    return () => {
      activeRef.current = false;
      clearScheduledTimer();
      cancelHardwareVibration();
    };
  }, [cancelHardwareVibration, clearScheduledTimer]);

  return {
    isVibrationSupported,
    visualPulseCount,
    startPulses,
    updateProgress,
    completePulses,
    stopPulses,
  };
}
