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
 * Embedded editorial Memory Lane slideshow rendered directly inside the brown
 * section once the visitor solves the portrait puzzle. Preserves natural photo
 * aspect ratios without cropping or fullscreen modals.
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
      className="flex flex-col items-center text-white"
    >
      {/* Editorial header + dynamic counter */}
      <div className="flex w-full items-start justify-between gap-4">
        <div className="text-left">
          <h2 className="text-[1.45rem] sm:text-[1.75rem] font-bold tracking-tight text-white">
            {copy.unlockedHeading}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-[#F3E5DE]">
            {copy.unlockedSubtitle}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2 pt-1">
          <span
            aria-live="polite"
            className="text-xs font-medium tabular-nums tracking-[0.14em] text-[#EFE0CE]"
          >
            {activeIndex + 1} of {slides.length}
          </span>

          {slides.length > 1 && (
            <button
              type="button"
              onClick={() => setIsPlaying((playing) => !playing)}
              aria-label={isPlaying ? 'Pause slideshow' : 'Play slideshow'}
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full border border-white/25 text-white/90 transition-colors hover:bg-white/15 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              {isPlaying ? (
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Main editorial image stage — preserves natural aspect ratio without cropping */}
      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        role="region"
        aria-roledescription="carousel"
        aria-label="Portrait collection"
        className="relative mt-5 h-[340px] sm:h-[430px] w-full touch-pan-y overflow-hidden border border-white/15 bg-[#582E35]/75 shadow-[0_14px_34px_rgba(32,12,16,0.28)]"
      >
        {slides.map((slide, index) => {
          const isActive = index === activeIndex;
          return (
            <img
              key={slide.id}
              src={slide.mediaUrl}
              alt={slide.caption}
              loading={index === 0 ? 'eager' : 'lazy'}
              referrerPolicy="no-referrer"
              aria-hidden={!isActive}
              style={{
                opacity: isActive ? 1 : 0,
                transitionProperty: 'opacity',
                transitionDuration: prefersReducedMotion ? '0ms' : '450ms',
                transitionTimingFunction: 'cubic-bezier(0.25, 0.1, 0.25, 1)',
              }}
              className="pointer-events-none absolute inset-0 m-auto max-h-[calc(100%-24px)] max-w-[calc(100%-24px)] object-contain select-none"
            />
          );
        })}
      </div>

      {/* Subtle chapter caption */}
      <div className="mt-4 min-h-[44px] w-full text-center">
        <p className="text-[11px] font-medium tracking-[0.2em] uppercase text-[#EFE0CE]/85">
          {currentSlide.chapterLabel}
        </p>
        <p className="mt-1 font-serif text-base sm:text-lg italic text-white/95">
          {currentSlide.caption}
        </p>
      </div>

      {/* Previous / Dynamic pagination dots / Next */}
      <div className="mt-4 flex w-full items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleManualPrevious}
          aria-label="Previous photograph"
          className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full border border-white/25 px-3.5 text-xs font-medium tracking-wide text-white transition-colors hover:bg-white/15 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          <span className="hidden xs:inline sm:inline">Previous</span>
        </button>

        <div
          role="tablist"
          aria-label="Choose a photograph"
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
                aria-label={`View photograph ${index + 1} of ${slides.length}`}
                onClick={() => handleManualSelect(index)}
                className="flex min-h-[36px] items-center justify-center px-1 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white"
              >
                <span
                  className={`block h-1.5 rounded-full transition-all duration-300 ${
                    isActive
                      ? 'w-5 bg-white shadow-[0_0_8px_rgba(255,255,255,0.45)]'
                      : 'w-1.5 bg-white/35 hover:bg-white/65'
                  }`}
                />
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleManualNext}
          aria-label="Next photograph"
          className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full border border-white/25 px-3.5 text-xs font-medium tracking-wide text-white transition-colors hover:bg-white/15 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <span className="hidden xs:inline sm:inline">Next</span>
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Optional puzzle replay control */}
      <div className="mt-5 flex w-full justify-center border-t border-white/15 pt-4">
        <button
          type="button"
          onClick={onRestartPuzzle}
          className="inline-flex min-h-[44px] items-center gap-1.5 px-3 text-xs font-medium tracking-[0.14em] uppercase text-[#EFE0CE]/85 transition-colors hover:text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{copy.restartPuzzleLabel}</span>
        </button>
      </div>
    </div>
  );
}
