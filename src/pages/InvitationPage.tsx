import type {
  CelebrationContentPlaceholder,
  MemoryLaneSlide,
  MemoryLaneUnlockStatus,
} from '../types/invitation';
import { CountdownSection } from '../components/landing/CountdownSection';
import { DressCodeSection } from '../components/landing/DressCodeSection';
import { GalleryAndGameSection } from '../components/landing/GalleryAndGameSection';
import { HeroSection } from '../components/landing/HeroSection';
import { IntroMessageSection } from '../components/landing/IntroMessageSection';
import { RsvpCtaSection } from '../components/landing/RsvpCtaSection';
import { VenueAndDetailsSection } from '../components/landing/VenueAndDetailsSection';

interface InvitationPageProps {
  content: CelebrationContentPlaceholder;
  memoryLaneStatus: MemoryLaneUnlockStatus;
  memoryLaneSlides: MemoryLaneSlide[];
  onUnlockMemoryLane: () => void;
  onRestartMemoryLanePuzzle: () => void;
  onNavigateToRsvp: () => void;
  onReplayOpening: () => void;
}

/**
 * Main Forever Queen 70th Birthday invitation landing page (Stage Two).
 * Uses a soft fixed top-edge fade & blur veil so FOREVER QUEEN and all page
 * elements scroll naturally upward into a gentle fade without a hard edge.
 */
export function InvitationPage({
  content,
  memoryLaneStatus,
  memoryLaneSlides,
  onUnlockMemoryLane,
  onRestartMemoryLanePuzzle,
  onNavigateToRsvp,
  onReplayOpening,
}: InvitationPageProps) {
  return (
    <div
      style={{
        backgroundImage:
          'radial-gradient(circle at 88% 12%, rgba(216, 178, 176, 0.24) 0%, transparent 42%), radial-gradient(circle at 10% 62%, rgba(216, 178, 176, 0.22) 0%, transparent 44%), radial-gradient(circle at 86% 84%, rgba(224, 196, 186, 0.24) 0%, transparent 40%)',
      }}
      className="min-h-[100dvh] w-full bg-[#FCF9F8] text-[#1F1B1A]"
    >
      {/* Top viewport soft fade + blur veil so scrolling elements disappear gracefully */}
      <div
        aria-hidden="true"
        style={{
          maskImage:
            'linear-gradient(to bottom, black 25%, rgba(0, 0, 0, 0.65) 60%, transparent 100%)',
          WebkitMaskImage:
            'linear-gradient(to bottom, black 25%, rgba(0, 0, 0, 0.65) 60%, transparent 100%)',
        }}
        className="pointer-events-none fixed top-0 left-0 right-0 z-30 h-9 sm:h-11 bg-gradient-to-b from-[#FCF9F8]/95 via-[#FCF9F8]/70 to-transparent backdrop-blur-md"
      />

      <main className="pb-8">
        <HeroSection
          brandTitle={content.brandTitle}
          firstName={content.celebrantFirstName}
          lastName={content.celebrantLastName}
          portraitUrl={content.heroPortraitUrl}
          portraitAlt={content.heroPortraitAlt}
        />

        <IntroMessageSection paragraphs={content.introParagraphs} />

        <CountdownSection eventDateIso={content.eventDateIso} />

        <GalleryAndGameSection
          photos={content.galleryPhotos}
          memoryLaneCopy={content.memoryLane}
          memoryLaneStatus={memoryLaneStatus}
          memoryLaneSlides={memoryLaneSlides}
          onUnlockMemoryLane={onUnlockMemoryLane}
          onRestartMemoryLanePuzzle={onRestartMemoryLanePuzzle}
        />

        <DressCodeSection
          title={content.dressCodeTitle}
          paragraphs={content.dressCodeParagraphs}
          swatches={content.dressCodeSwatches}
        />

        <VenueAndDetailsSection
          venueImageUrl={content.venueImageUrl}
          venueImageAlt={content.venueImageAlt}
          introParagraphs={content.venueIntroParagraphs}
          venueName={content.venueName}
          venueAddress={content.venueAddress}
          eventDateDisplay={content.eventDateDisplay}
          eventTimeDisplay={content.eventTimeDisplay}
          closingMessage={content.venueClosingMessage}
        />

        <RsvpCtaSection onNavigateToRsvp={onNavigateToRsvp} />
      </main>

      <footer className="mx-auto flex w-full max-w-xl flex-col items-center justify-between gap-3 border-t border-[#7B5849]/15 px-5 py-7 text-center sm:flex-row sm:px-8">
        <p className="text-xs tracking-[0.22em] uppercase text-[#7B5849]">
          {content.brandTitle} · {content.celebrantFirstName}{' '}
          {content.celebrantLastName}
        </p>

        <button
          type="button"
          onClick={onReplayOpening}
          className="min-h-[44px] px-4 py-2 text-xs font-medium tracking-[0.16em] uppercase text-[#6F3F47] underline-offset-4 hover:underline cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6F3F47]"
        >
          Replay Opening
        </button>
      </footer>
    </div>
  );
}
