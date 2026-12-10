import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type {
  OpeningTextTimingConfig,
  TributeStatement,
} from '../../types/invitation';

interface TributeSequenceProps {
  statements: TributeStatement[];
  timing: OpeningTextTimingConfig;
  textColor: string;
  prefersReducedMotion: boolean;
  onComplete: () => void;
}

type StreamItemVisualState =
  | 'center-hidden'
  | 'incoming-hidden'
  | 'incoming-preview'
  | 'active'
  | 'exiting';

interface StreamItem {
  statement: TributeStatement;
  index: number;
  visualState: StreamItemVisualState;
  transitionMs: number;
}

/**
 * Continuous vertical editorial tribute flow.
 * Active statement stays centered at 100% opacity while the next statement
 * enters gently above at partial opacity before both glide downward smoothly.
 */
export function TributeSequence({
  statements,
  timing,
  textColor,
  prefersReducedMotion,
  onComplete,
}: TributeSequenceProps) {
  const [items, setItems] = useState<StreamItem[]>([]);

  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (statements.length === 0) {
      onCompleteRef.current();
      return;
    }

    let cancelled = false;
    const timeouts = new Set<number>();
    const rafs = new Set<number>();

    const scheduleTimeout = (fn: () => void, delayMs: number) => {
      const id = window.setTimeout(() => {
        timeouts.delete(id);
        if (!cancelled) {
          fn();
        }
      }, delayMs);
      timeouts.add(id);
    };

    const nextFrame = (fn: () => void) => {
      const id1 = window.requestAnimationFrame(() => {
        rafs.delete(id1);
        if (cancelled) {
          return;
        }
        const id2 = window.requestAnimationFrame(() => {
          rafs.delete(id2);
          if (!cancelled) {
            fn();
          }
        });
        rafs.add(id2);
      });
      rafs.add(id1);
    };

    if (prefersReducedMotion) {
      const runReducedStep = (index: number) => {
        if (cancelled) {
          return;
        }
        if (index >= statements.length) {
          setItems([]);
          scheduleTimeout(() => {
            onCompleteRef.current();
          }, timing.postSequenceDelayMs);
          return;
        }

        const statement = statements[index];
        setItems([
          {
            statement,
            index,
            visualState: 'active',
            transitionMs: 0,
          },
        ]);

        const stepDuration = Math.max(
          timing.reducedMotionStepMs,
          statement.holdDurationMs
        );
        scheduleTimeout(() => {
          runReducedStep(index + 1);
        }, stepDuration);
      };

      scheduleTimeout(() => runReducedStep(0), 180);

      return () => {
        cancelled = true;
        timeouts.forEach((id) => window.clearTimeout(id));
        rafs.forEach((id) => window.cancelAnimationFrame(id));
      };
    }

    const advanceFromActive = (activeIndex: number) => {
      if (cancelled) {
        return;
      }

      const activeStatement = statements[activeIndex];
      const nextIndex = activeIndex + 1;
      const hasNext = nextIndex < statements.length;
      const holdMs = activeStatement.holdDurationMs;

      if (!hasNext) {
        scheduleTimeout(() => {
          setItems((prev) =>
            prev.map((item) =>
              item.index === activeIndex
                ? {
                    ...item,
                    visualState: 'exiting',
                    transitionMs: timing.verticalTransitionMs,
                  }
                : item
            )
          );

          scheduleTimeout(() => {
            setItems([]);
            scheduleTimeout(() => {
              onCompleteRef.current();
            }, timing.postSequenceDelayMs);
          }, timing.verticalTransitionMs);
        }, holdMs);
        return;
      }

      const leadMs = Math.min(
        timing.overlapLeadMs,
        Math.max(220, holdMs - 200)
      );
      const previewDelayMs = Math.max(0, holdMs - leadMs);
      const previewFadeMs = Math.max(220, leadMs);

      // Introduce upcoming statement slightly above at ~55% opacity before exit
      scheduleTimeout(() => {
        const nextStatement = statements[nextIndex];
        setItems((prev) => [
          ...prev.filter((item) => item.index === activeIndex),
          {
            statement: nextStatement,
            index: nextIndex,
            visualState: 'incoming-hidden',
            transitionMs: 0,
          },
        ]);

        nextFrame(() => {
          setItems((prev) =>
            prev.map((item) =>
              item.index === nextIndex
                ? {
                    ...item,
                    visualState: 'incoming-preview',
                    transitionMs: previewFadeMs,
                  }
                : item
            )
          );
        });
      }, previewDelayMs);

      // Gently glide incoming statement down into center while outgoing fades downward
      scheduleTimeout(() => {
        setItems((prev) =>
          prev.map((item) => {
            if (item.index === activeIndex) {
              return {
                ...item,
                visualState: 'exiting',
                transitionMs: timing.verticalTransitionMs,
              };
            }
            if (item.index === nextIndex) {
              return {
                ...item,
                visualState: 'active',
                transitionMs: timing.verticalTransitionMs,
              };
            }
            return item;
          })
        );

        scheduleTimeout(() => {
          setItems((prev) => prev.filter((item) => item.index === nextIndex));
          advanceFromActive(nextIndex);
        }, timing.verticalTransitionMs);
      }, holdMs);
    };

    // Gently introduce the first statement in the central position
    scheduleTimeout(() => {
      const first = statements[0];
      setItems([
        {
          statement: first,
          index: 0,
          visualState: 'center-hidden',
          transitionMs: 0,
        },
      ]);

      nextFrame(() => {
        setItems([
          {
            statement: first,
            index: 0,
            visualState: 'active',
            transitionMs: timing.initialEnterMs,
          },
        ]);

        scheduleTimeout(() => {
          advanceFromActive(0);
        }, timing.initialEnterMs);
      });
    }, 220);

    return () => {
      cancelled = true;
      timeouts.forEach((id) => window.clearTimeout(id));
      rafs.forEach((id) => window.cancelAnimationFrame(id));
    };
  }, [prefersReducedMotion, statements, timing]);

  const getVisualStyle = (
    visualState: StreamItemVisualState,
    transitionMs: number
  ): CSSProperties => {
    let opacity = 0;
    let transform = 'translate3d(0, 0, 0)';

    switch (visualState) {
      case 'center-hidden':
        opacity = 0;
        transform = 'translate3d(0, 0, 0)';
        break;
      case 'incoming-hidden':
        opacity = 0;
        transform = 'translate3d(0, calc(-100% - 22px), 0)';
        break;
      case 'incoming-preview':
        opacity = timing.incomingOpacity;
        transform = 'translate3d(0, calc(-100% - 22px), 0)';
        break;
      case 'active':
        opacity = 1;
        transform = 'translate3d(0, 0, 0)';
        break;
      case 'exiting':
        opacity = 0;
        transform = 'translate3d(0, calc(55% + 14px), 0)';
        break;
    }

    return {
      color: textColor,
      opacity,
      transform,
      transitionProperty: transitionMs > 0 ? 'transform, opacity' : 'none',
      transitionDuration: `${transitionMs}ms`,
      transitionTimingFunction: timing.easing,
    };
  };

  const activeItem = items.find((item) => item.visualState === 'active');

  return (
    <div
      className="relative grid w-full max-w-[min(88vw,38rem)] place-items-center overflow-visible px-4 text-center"
      aria-live="polite"
      aria-atomic="true"
    >
      {items.map((item) => (
        <p
          key={item.statement.id}
          aria-hidden={activeItem ? item.index !== activeItem.index : false}
          style={getVisualStyle(item.visualState, item.transitionMs)}
          className="col-start-1 row-start-1 w-full font-serif text-[clamp(1.7rem,5.2vw,2.75rem)] font-normal leading-[1.32] tracking-[0.012em] text-balance select-none will-change-transform"
        >
          {item.statement.text}
        </p>
      ))}
    </div>
  );
}
