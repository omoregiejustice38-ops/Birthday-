import type { OpeningConfig, OpeningExperiencePhase } from '../../types/invitation';
import { LongPressButton } from './LongPressButton';
import { TributeSequence } from './TributeSequence';

interface OpeningScreenProps {
  config: OpeningConfig;
  phase: OpeningExperiencePhase;
  prefersReducedMotion: boolean;
  onSequenceComplete: () => void;
  onSkipIntro: () => void;
  onLongPressComplete: () => void;
}

/**
 * Stage One blank opening screen.
 * - Introductory text: centered continuous vertical flow.
 * - Skip Intro: persistent bottom-right during text sequence.
 * - Embossed brown wax seal: exact horizontal and vertical center for both watched and skipped paths.
 */
export function OpeningScreen({
  config,
  phase,
  prefersReducedMotion,
  onSequenceComplete,
  onSkipIntro,
  onLongPressComplete,
}: OpeningScreenProps) {
  const isLocked = phase === 'transitioning' || phase === 'revealed';

  return (
    <section
      aria-label="Opening tribute"
      style={{ backgroundColor: config.backgroundColor }}
      className="fixed inset-0 z-40 h-[100dvh] w-full overflow-hidden safe-area-inset overscroll-none touch-none select-none"
    >
      {phase === 'sequence' && (
        <>
          <div className="flex h-full w-full items-center justify-center">
            <TributeSequence
              statements={config.statements}
              timing={config.textTiming}
              textColor={config.textColor}
              prefersReducedMotion={prefersReducedMotion}
              onComplete={onSequenceComplete}
            />
          </div>

          <button
            type="button"
            onClick={onSkipIntro}
            style={{ color: config.textColor }}
            className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-[max(1.25rem,env(safe-area-inset-right))] sm:bottom-8 sm:right-10 z-50 inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-3 py-2 text-[11px] sm:text-xs font-medium tracking-[0.22em] uppercase opacity-70 transition-opacity duration-200 hover:opacity-100 underline underline-offset-4 decoration-current/35 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C59645]"
          >
            {config.skipLabel}
          </button>
        </>
      )}

      {(phase === 'awaiting-press' || phase === 'transitioning') && (
        <div className="flex h-full w-full items-center justify-center">
          <LongPressButton
            config={config.longPress}
            hapticsConfig={config.haptics}
            textColor={config.buttonTextColor}
            borderColor={config.buttonBorderColor}
            accentColor={config.accentColor}
            prefersReducedMotion={prefersReducedMotion}
            disabled={isLocked}
            onComplete={onLongPressComplete}
          />
        </div>
      )}
    </section>
  );
}
