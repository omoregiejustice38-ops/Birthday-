import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

interface UseLongPressOptions {
  durationMs: number;
  disabled?: boolean;
  onStart?: () => void;
  onProgress?: (progress: number) => void;
  onCancel?: () => void;
  onComplete: () => void;
}

interface UseLongPressResult {
  isPressing: boolean;
  isCompleted: boolean;
  progress: number;
  bindHandlers: {
    onTouchStart: (e: React.TouchEvent<HTMLButtonElement>) => void;
    onTouchEnd: (e: React.TouchEvent<HTMLButtonElement>) => void;
    onTouchCancel: (e: React.TouchEvent<HTMLButtonElement>) => void;
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => void;
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => void;
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => void;
    onPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => void;
    onPointerLeave: (e: React.PointerEvent<HTMLButtonElement>) => void;
    onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
    onKeyUp: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
    onBlur: () => void;
    onContextMenu: (e: React.MouseEvent<HTMLButtonElement>) => void;
  };
  reset: () => void;
}

/**
 * Precision long-press state machine supporting touch, mouse, and keyboard hold.
 * Prevents tap activation, text selection, drift-outside holds, and duplicate triggers.
 */
export function useLongPress({
  durationMs,
  disabled = false,
  onStart,
  onProgress,
  onCancel,
  onComplete,
}: UseLongPressOptions): UseLongPressResult {
  const [isPressing, setIsPressing] = useState(false);
  const [isCompleted, setIsCompleted] = useState(false);
  const [progress, setProgress] = useState(0);

  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const activeTouchIdRef = useRef<number | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const activeKeyRef = useRef<string | null>(null);
  const pressingRef = useRef(false);
  const completedRef = useRef(false);
  const startTimeRef = useRef<number | null>(null);
  const rafIdRef = useRef<number | null>(null);

  const callbacksRef = useRef({
    onStart,
    onProgress,
    onCancel,
    onComplete,
  });
  callbacksRef.current = {
    onStart,
    onProgress,
    onCancel,
    onComplete,
  };

  const stopAnimationFrame = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }, []);

  const cancelHold = useCallback(
    (notifyCancel = true) => {
      if (!pressingRef.current) {
        return;
      }
      pressingRef.current = false;
      activeTouchIdRef.current = null;
      activePointerIdRef.current = null;
      activeKeyRef.current = null;
      startTimeRef.current = null;
      stopAnimationFrame();

      setIsPressing(false);
      setProgress(0);
      callbacksRef.current.onProgress?.(0);
      if (notifyCancel) {
        callbacksRef.current.onCancel?.();
      }
    },
    [stopAnimationFrame]
  );

  const completeHold = useCallback(() => {
    if (completedRef.current) {
      return;
    }
    completedRef.current = true;
    pressingRef.current = false;
    activeTouchIdRef.current = null;
    activePointerIdRef.current = null;
    activeKeyRef.current = null;
    startTimeRef.current = null;
    stopAnimationFrame();

    setIsPressing(false);
    setIsCompleted(true);
    setProgress(1);
    callbacksRef.current.onProgress?.(1);
    callbacksRef.current.onComplete();
  }, [stopAnimationFrame]);

  const stepAnimationFrame = useCallback(
    (timestamp: number) => {
      if (!pressingRef.current || completedRef.current) {
        return;
      }

      if (startTimeRef.current === null) {
        startTimeRef.current = timestamp;
      }

      const elapsed = timestamp - startTimeRef.current;
      const nextProgress = Math.min(1, Math.max(0, elapsed / durationMs));

      setProgress(nextProgress);
      callbacksRef.current.onProgress?.(nextProgress);

      if (nextProgress >= 1) {
        completeHold();
        return;
      }

      rafIdRef.current = window.requestAnimationFrame(stepAnimationFrame);
    },
    [completeHold, durationMs]
  );

  const beginHold = useCallback(() => {
    if (disabled || completedRef.current || pressingRef.current) {
      return;
    }

    pressingRef.current = true;
    startTimeRef.current = performance.now();
    setIsPressing(true);
    setProgress(0);
    callbacksRef.current.onStart?.();
    callbacksRef.current.onProgress?.(0);

    stopAnimationFrame();
    rafIdRef.current = window.requestAnimationFrame(stepAnimationFrame);
  }, [disabled, stepAnimationFrame, stopAnimationFrame]);

  const reset = useCallback(() => {
    stopAnimationFrame();
    pressingRef.current = false;
    completedRef.current = false;
    activeTouchIdRef.current = null;
    activePointerIdRef.current = null;
    activeKeyRef.current = null;
    startTimeRef.current = null;
    setIsPressing(false);
    setIsCompleted(false);
    setProgress(0);
  }, [stopAnimationFrame]);

  // Global window & visibility safeguards prevent stuck holds on touch interruption
  useEffect(() => {
    if (!isPressing) {
      return;
    }

    const handleGlobalPointerUp = (event: PointerEvent) => {
      if (
        activePointerIdRef.current !== null &&
        event.pointerId === activePointerIdRef.current
      ) {
        cancelHold(true);
      }
    };

    const handleGlobalCancel = () => {
      cancelHold(true);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        cancelHold(true);
      }
    };

    window.addEventListener('pointerup', handleGlobalPointerUp);
    window.addEventListener('pointercancel', handleGlobalCancel);
    window.addEventListener('blur', handleGlobalCancel);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('pointerup', handleGlobalPointerUp);
      window.removeEventListener('pointercancel', handleGlobalCancel);
      window.removeEventListener('blur', handleGlobalCancel);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [cancelHold, isPressing]);

  useEffect(() => {
    return () => {
      stopAnimationFrame();
    };
  }, [stopAnimationFrame]);

  const onTouchStart = useCallback(
    (e: React.TouchEvent<HTMLButtonElement>) => {
      if (disabled || completedRef.current || pressingRef.current) {
        return;
      }
      const touch = e.changedTouches[0];
      if (!touch) {
        return;
      }
      buttonRef.current = e.currentTarget;
      activeTouchIdRef.current = touch.identifier;
      beginHold();
    },
    [beginHold, disabled]
  );

  const onTouchEnd = useCallback(
    (e: React.TouchEvent<HTMLButtonElement>) => {
      if (activeTouchIdRef.current === null) {
        return;
      }
      const ended = Array.from(e.changedTouches).some(
        (t) => t.identifier === activeTouchIdRef.current
      );
      if (ended) {
        cancelHold(true);
      }
    },
    [cancelHold]
  );

  const onTouchCancel = useCallback(
    (e: React.TouchEvent<HTMLButtonElement>) => {
      if (activeTouchIdRef.current === null) {
        return;
      }
      const cancelled = Array.from(e.changedTouches).some(
        (t) => t.identifier === activeTouchIdRef.current
      );
      if (cancelled) {
        cancelHold(true);
      }
    },
    [cancelHold]
  );

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (disabled || completedRef.current) {
        return;
      }
      // Only react to primary mouse button or touch/pen
      if (e.pointerType === 'mouse' && e.button !== 0) {
        return;
      }

      e.preventDefault();
      buttonRef.current = e.currentTarget;
      activePointerIdRef.current = e.pointerId;

      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }

      beginHold();
    },
    [beginHold, disabled]
  );

  const onPointerUp = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (activePointerIdRef.current !== e.pointerId) {
        return;
      }
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
      cancelHold(true);
    },
    [cancelHold]
  );

  const onPointerCancel = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (activePointerIdRef.current !== e.pointerId) {
        return;
      }
      cancelHold(true);
    },
    [cancelHold]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (!pressingRef.current || activePointerIdRef.current !== e.pointerId) {
        return;
      }

      const rect = e.currentTarget.getBoundingClientRect();
      // Allow slight finger jitter (16px tolerance) on touch while cancelling clear drag-outs
      const tolerance = e.pointerType === 'touch' ? 16 : 4;
      const isOutside =
        e.clientX < rect.left - tolerance ||
        e.clientX > rect.right + tolerance ||
        e.clientY < rect.top - tolerance ||
        e.clientY > rect.bottom + tolerance;

      if (isOutside) {
        cancelHold(true);
      }
    },
    [cancelHold]
  );

  const onPointerLeave = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (
        e.pointerType === 'mouse' &&
        pressingRef.current &&
        activePointerIdRef.current === e.pointerId
      ) {
        cancelHold(true);
      }
    },
    [cancelHold]
  );

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (disabled || completedRef.current || e.repeat) {
        return;
      }
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        activeKeyRef.current = e.key;
        beginHold();
      }
    },
    [beginHold, disabled]
  );

  const onKeyUp = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (activeKeyRef.current && e.key === activeKeyRef.current) {
        e.preventDefault();
        cancelHold(true);
      }
    },
    [cancelHold]
  );

  const onBlur = useCallback(() => {
    if (pressingRef.current) {
      cancelHold(true);
    }
  }, [cancelHold]);

  const onContextMenu = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
  }, []);

  return {
    isPressing,
    isCompleted,
    progress,
    bindHandlers: {
      onTouchStart,
      onTouchEnd,
      onTouchCancel,
      onPointerDown,
      onPointerUp,
      onPointerCancel,
      onPointerMove,
      onPointerLeave,
      onKeyDown,
      onKeyUp,
      onBlur,
      onContextMenu,
    },
    reset,
  };
}
