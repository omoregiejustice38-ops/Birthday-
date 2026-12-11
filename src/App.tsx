import { useCallback, useEffect, useRef, useState } from 'react';
import { LightBloomTransition } from './components/opening/LightBloomTransition';
import { OpeningScreen } from './components/opening/OpeningScreen';
import { invitationConfig } from './config/invitationConfig';
import { usePrefersReducedMotion } from './hooks/usePrefersReducedMotion';
import { InvitationPage } from './pages/InvitationPage';
import { RsvpPage } from './pages/RsvpPage';
import { AdminPage } from './pages/AdminPage';
import { stageOnePlaceholderRepository } from './services/invitationRepository';
import type {
  AppRoute,
  CelebrationContentPlaceholder,
  MemoryLaneSlide,
  MemoryLaneUnlockStatus,
  OpeningExperiencePhase,
} from './types/invitation';

export default function App() {
  const prefersReducedMotion = usePrefersReducedMotion();

  const [phase, setPhase] = useState<OpeningExperiencePhase>('sequence');
  const [showOpeningCanvas, setShowOpeningCanvas] = useState(true);
  const [openingRunId, setOpeningRunId] = useState(0);
  const [route, setRoute] = useState<AppRoute>(() => window.location.pathname.startsWith('/rsvp') ? 'rsvp' : 'invitation');

  const [content, setContent] = useState<CelebrationContentPlaceholder>(
    invitationConfig.placeholderCelebration
  );
  const [memoryLaneStatus, setMemoryLaneStatus] =
    useState<MemoryLaneUnlockStatus>('locked');
  const [memoryLaneSlides, setMemoryLaneSlides] = useState<MemoryLaneSlide[]>(
    []
  );

  const transitionTriggeredRef = useRef(false);

  useEffect(() => {
    const syncRoute = () => setRoute(window.location.pathname.startsWith('/rsvp') ? 'rsvp' : 'invitation');
    window.addEventListener('popstate', syncRoute);
    return () => window.removeEventListener('popstate', syncRoute);
  }, []);

  // Preload repository state so the destination page is ready before transition
  useEffect(() => {
    let active = true;

    async function hydrateStageData() {
      const [celebrationContent, memoryLane] = await Promise.all([
        stageOnePlaceholderRepository.getCelebrationContent(),
        stageOnePlaceholderRepository.getMemoryLaneState(),
      ]);

      if (!active) {
        return;
      }

      setContent(celebrationContent);
      setMemoryLaneStatus(memoryLane.status);
      setMemoryLaneSlides(memoryLane.slides);
    }

    void hydrateStageData();

    return () => {
      active = false;
    };
  }, []);

  const handleUnlockMemoryLane = useCallback(() => {
    void stageOnePlaceholderRepository.unlockMemoryLane().then((nextState) => {
      setMemoryLaneStatus(nextState.status);
      setMemoryLaneSlides(nextState.slides);
    });
  }, []);

  const handleRestartMemoryLanePuzzle = useCallback(() => {
    void stageOnePlaceholderRepository
      .resetMemoryLaneLock()
      .then((nextState) => {
        setMemoryLaneStatus(nextState.status);
        setMemoryLaneSlides(nextState.slides);
      });
  }, []);

  const handleSequenceComplete = useCallback(() => {
    setPhase((current) => (current === 'sequence' ? 'awaiting-press' : current));
  }, []);

  const handleSkipIntro = useCallback(() => {
    setPhase((current) => (current === 'sequence' ? 'awaiting-press' : current));
  }, []);

  const handleLongPressComplete = useCallback(() => {
    if (transitionTriggeredRef.current) {
      return;
    }
    transitionTriggeredRef.current = true;
    setPhase('transitioning');
  }, []);

  const handleWhiteoutPeak = useCallback(() => {
    setShowOpeningCanvas(false);
  }, []);

  const handleTransitionComplete = useCallback(() => {
    setPhase('revealed');
  }, []);

  const handleReplayOpening = useCallback(() => {
    transitionTriggeredRef.current = false;
    window.history.pushState({}, '', '/');
    setRoute('invitation');
    setShowOpeningCanvas(true);
    setPhase('sequence');
    setOpeningRunId((id) => id + 1);
    window.scrollTo({ top: 0 });
  }, []);

  const handleNavigateToRsvp = useCallback(() => {
    window.history.pushState({}, '', '/rsvp');
    setRoute('rsvp');
    window.scrollTo({ top: 0 });
  }, []);

  const handleBackToInvitation = useCallback(() => {
    window.history.pushState({}, '', '/');
    setRoute('invitation');
    window.scrollTo({ top: 0 });
  }, []);

  const isRevealed = phase === 'revealed';

  if (window.location.pathname.startsWith('/admin')) {
    return <AdminPage />;
  }

  return (
    <div
      className={
        isRevealed
          ? 'min-h-[100dvh] w-full'
          : 'relative h-[100dvh] w-full overflow-hidden'
      }
    >
      {/* Destination page stays mounted and ready underneath before the transition starts */}
      <div
        aria-hidden={!isRevealed}
        inert={!isRevealed ? true : undefined}
        className={isRevealed ? 'block' : 'pointer-events-none select-none'}
      >
        {route === 'invitation' ? (
          <InvitationPage
            content={content}
            memoryLaneStatus={memoryLaneStatus}
            memoryLaneSlides={memoryLaneSlides}
            onUnlockMemoryLane={handleUnlockMemoryLane}
            onRestartMemoryLanePuzzle={handleRestartMemoryLanePuzzle}
            onNavigateToRsvp={handleNavigateToRsvp}
            onReplayOpening={handleReplayOpening}
          />
        ) : (
          <RsvpPage
            brandTitle={content.brandTitle}
            onBackToInvitation={handleBackToInvitation}
          />
        )}
      </div>

      {/* Stage One opaque blank opening screen */}
      {showOpeningCanvas && (
        <OpeningScreen
          key={openingRunId}
          config={invitationConfig.opening}
          phase={phase}
          prefersReducedMotion={prefersReducedMotion}
          onSequenceComplete={handleSequenceComplete}
          onSkipIntro={handleSkipIntro}
          onLongPressComplete={handleLongPressComplete}
        />
      )}

      {/* Champagne-gold light bloom -> whiteout -> fade reveal */}
      <LightBloomTransition
        active={phase === 'transitioning'}
        config={invitationConfig.opening.transition}
        prefersReducedMotion={prefersReducedMotion}
        onWhiteoutPeak={handleWhiteoutPeak}
        onComplete={handleTransitionComplete}
      />
    </div>
  );
}
