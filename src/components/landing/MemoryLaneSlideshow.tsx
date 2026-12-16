import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import type {
  MemoryLaneCopyConfig,
  MemoryLaneSlide,
} from '../../types/invitation';

interface MemoryLaneSlideshowProps {
  slides: MemoryLaneSlide[];
  copy: MemoryLaneCopyConfig;
  onRestartPuzzle: () => void;
}

const SLIDE_INTERVAL_MS = 5200;
const SWIPE_THRESHOLD_PX = 42;

/**
 * Embedded editorial Memory Lane story carousel matching the light warm
 * canvas of the invitation. Each portrait spans the full stage width with a
 * hero-style feathered bottom fade so celebratory story statements emerge
 * seamlessly from the fade.
 */
export function MemoryLaneSlideshow({
  slides,
  copy,
  onRestartPuzzle,
}: MemoryLaneSlideshowProps) {
  const prefersReducedMotion = usePrefersReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(!prefersReducedMotion);

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const goToNext = useCallback(() => {
    setActiveIndex((prev) => (prev + 1) % slides.length);
  }, [slides.length]);

  const goToPrevious = useCallback(() => {
    setActiveIndex((prev) => (prev - 1 + slides.length) % slides.length);
  }, [slides.length]);

  const handleManualSelect = useCallback((index: number) => {
    setIsPlaying(false);
    setActiveIndex(index);
  }, []);

  const handleManualPrevious = useCallback(() => {
    setIsPlaying(false);
    goToPrevious();
  }, [goToPrevious]);

  const handleManualNext = useCallback(() => {
    setIsPlaying(false);
    goToNext();
  }, [goToNext]);

  useEffect(() => {
    if (!isPlaying || slides.length <= 1) {
      return;
    }

    const timer = window.setInterval(goToNext, SLIDE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [goToNext, isPlaying, slides.length]);

  const handleTouchStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (e.touches.length !== 1) {
        return;
      }
      touchStartRef.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
      };
    },
    []
  );

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      const start = touchStartRef.current;
      touchStartRef.current = null;
      if (!start || e.changedTouches.length === 0) {
        return;
      }

      const deltaX = e.changedTouches[0].clientX - start.x;
      const deltaY = e.changedTouches[0].clientY - start.y;

      if (
        Math.abs(deltaX) >= SWIPE_THRESHOLD_PX &&
        Math.abs(deltaX) > Math.abs(deltaY) * 1.15
      ) {
        if (deltaX < 0) {
          handleManualNext();
        } else {
          handleManualPrevious();
        }
      }
    },
    [handleManualNext, handleManualPrevious]
  );

  if (slides.length === 0) {
    return null;
  }

  const currentSlide = slides[activeIndex] ?? slides[0];

  return (
    <div
      aria-label="Memory Lane slideshow"
      className="flex w-full flex-col items-center text-[#1F1B1A]"
    >
      {/* Editorial header + quiet dynamic counter */}
      <div className="mx-auto flex w-full max-w-xl items-baseline justify-between gap-4 px-6 sm:px-8">
        <h2 className="text-[1.45rem] sm:text-[1.75rem] font-bold tracking-tight text-[#0D0D0D]">
          {copy.unlockedHeading}
        </h2>

        <div className="flex shrink-0 items-center gap-1.5">
          <span
            aria-live="polite"
            className="text-xs font-medium tabular-nums tracking-[0.14em] text-[#7B5849]"
          >
            {activeIndex + 1} of {slides.length}
          </span>

          {slides.length > 1 && (
            <button
              type="button"
              onClick={() => setIsPlaying((playing) => !playing)}
              aria-label={isPlaying ? 'Pause slideshow' : 'Play slideshow'}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-[#7B5849] transition-colors hover:text-[#0D0D0D] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6F3F47]"
            >
              {isPlaying ? (
                <Pause className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
              ) : (
                <Play className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Full-bleed edge-to-edge uniform stage matching HeroSection dimensions & feathered fade */}
      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        role="region"
        aria-roledescription="carousel"
        aria-label="Celebration story portraits"
        style={{
          maskImage:
            'linear-gradient(to bottom, transparent 0%, rgba(0, 0, 0, 0.78) 8%, black 18%, black 58%, rgba(0, 0, 0, 0.48) 80%, transparent 96%)',
          WebkitMaskImage:
            'linear-gradient(to bottom, transparent 0%, rgba(0, 0, 0, 0.78) 8%, black 18%, black 58%, rgba(0, 0, 0, 0.48) 80%, transparent 96%)',
        }}
        className="relative mt-3 aspect-[4/5] sm:aspect-[16/11] md:aspect-[16/9] max-h-[68dvh] w-full touch-pan-y overflow-hidden"
      >
        {slides.map((slide, index) => {
          const isActive = index === activeIndex;
          const prevIndex = (activeIndex - 1 + slides.length) % slides.length;
          const nextIndex = (activeIndex + 1) % slides.length;
          const shouldRender =
            slides.length <= 5 ||
            isActive ||
            index === prevIndex ||
            index === nextIndex;

          if (!shouldRender) {
            return null;
          }

          return (
            <img
              key={slide.id}
              src={slide.mediaUrl}
              alt={slide.alt}
              loading={index === 0 ? 'eager' : 'lazy'}
              referrerPolicy="no-referrer"
              aria-hidden={!isActive}
              style={{
                opacity: isActive ? 1 : 0,
                objectPosition: slide.focalPoint ?? '50% 22%',
                transitionProperty: 'opacity',
                transitionDuration: prefersReducedMotion ? '0ms' : '480ms',
                transitionTimingFunction: 'cubic-bezier(0.25, 0.1, 0.25, 1)',
              }}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover select-none"
            />
          );
        })}
      </div>

      {/* Celebratory story text emerging directly from the bottom fade */}
      <div className="relative z-20 mx-auto -mt-10 sm:-mt-12 w-full max-w-xl px-6 text-center sm:px-8">
        <p className="min-h-[3.2rem] font-serif text-xl sm:text-[1.45rem] leading-[1.38] text-[#0D0D0D] text-balance">
          {currentSlide.storyStatement}
        </p>
      </div>

      {/* Minimal directional arrows & dynamic pagination indicator */}
      <div className="mx-auto mt-3 flex w-full max-w-md items-center justify-center gap-3 px-6">
        <button
          type="button"
          onClick={handleManualPrevious}
          aria-label="Previous photograph"
          className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center text-[#7B5849] transition-colors hover:text-[#0D0D0D] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6F3F47]"
        >
          <ChevronLeft className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        </button>

        {slides.length <= 12 ? (
          <div
            role="tablist"
            aria-label="Choose a story photograph"
            className="flex flex-wrap items-center justify-center gap-0.5"
          >
            {slides.map((slide, index) => {
              const isActive = index === activeIndex;
              return (
                <button
                  key={slide.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-label={`View slide ${index + 1} of ${slides.length}`}
                  onClick={() => handleManualSelect(index)}
                  className="flex min-h-[36px] items-center justify-center px-1 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6F3F47]"
                >
                  <span
                    className={`block h-1 rounded-full transition-all duration-300 ${
                      isActive
                        ? 'w-4 bg-[#6F3F47]'
                        : 'w-1.5 bg-[#7B5849]/30 hover:bg-[#7B5849]/65'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        ) : (
          <div
            aria-label={`Slide ${activeIndex + 1} of ${slides.length}`}
            className="flex items-center gap-1.5"
          >
            {Array.from({ length: Math.min(7, slides.length) }).map(
              (_, dotIdx) => {
                const maxStart = Math.max(0, slides.length - 7);
                const windowStart = Math.min(
                  maxStart,
                  Math.max(0, activeIndex - 3)
                );
                const targetIndex = windowStart + dotIdx;
                const isActive = targetIndex === activeIndex;
                return (
                  <button
                    key={`dot-${targetIndex}`}
                    type="button"
                    aria-label={`View slide ${targetIndex + 1} of ${slides.length}`}
                    onClick={() => handleManualSelect(targetIndex)}
                    className="flex min-h-[36px] items-center justify-center px-1 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6F3F47]"
                  >
                    <span
                      className={`block h-1 rounded-full transition-all duration-300 ${
                        isActive
                          ? 'w-4 bg-[#6F3F47]'
                          : 'w-1.5 bg-[#7B5849]/30 hover:bg-[#7B5849]/65'
                      }`}
                    />
                  </button>
                );
              }
            )}
          </div>
        )}

        <button
          type="button"
          onClick={handleManualNext}
          aria-label="Next photograph"
          className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center text-[#7B5849] transition-colors hover:text-[#0D0D0D] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6F3F47]"
        >
          <ChevronRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>

      {/* Subtle unboxed puzzle replay action */}
      <div className="mt-2 flex w-full justify-center">
        <button
          type="button"
          onClick={onRestartPuzzle}
          className="inline-flex min-h-[44px] items-center gap-1.5 px-3 text-xs font-medium tracking-[0.16em] uppercase text-[#7B5849] transition-colors hover:text-[#6F3F47] hover:underline underline-offset-4 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6F3F47]"
        >
          <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
          <span>{copy.restartPuzzleLabel}</span>
        </button>
      </div>
    </div>
  );
}
