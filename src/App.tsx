import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';

const LightBloomTransition = lazy(() => import('./components/opening/LightBloomTransition').then((module) => ({ default: module.LightBloomTransition })));
const OpeningScreen = lazy(() => import('./components/opening/OpeningScreen').then((module) => ({ default: module.OpeningScreen })));
import { invitationConfig } from './config/invitationConfig';
import { usePrefersReducedMotion } from './hooks/usePrefersReducedMotion';
const AdminPage = lazy(() => import('./pages/AdminPage').then((module) => ({ default: module.AdminPage })));
const InvitationPage = lazy(() => import('./pages/InvitationPage').then((module) => ({ default: module.InvitationPage })));
const RsvpPage = lazy(() => import('./pages/RsvpPage').then((module) => ({ default: module.RsvpPage })));
import { stageOnePlaceholderRepository } from './services/invitationRepository';
import type {
  AppRoute,
  CelebrationContentPlaceholder,
  MemoryLaneSlide,
  MemoryLaneUnlockStatus,
  OpeningExperiencePhase,
} from './types/invitation';

function resolveRouteFromPathname(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '').toLowerCase();
  if (clean === '/admin' || clean.startsWith('/admin/')) {
    return 'admin';
  }
  if (clean === '/rsvp' || clean.startsWith('/rsvp/')) {
    return 'rsvp';
  }
  return 'invitation';
}

function pathForRoute(route: AppRoute): string {
  if (route === 'admin') return '/admin';
  if (route === 'rsvp') return '/rsvp';
  return '/';
}

export default function App() {
  const prefersReducedMotion = usePrefersReducedMotion();
  const initialRoute = resolveRouteFromPathname(window.location.pathname);

  const [phase, setPhase] = useState<OpeningExperiencePhase>(
    initialRoute === 'invitation' ? 'sequence' : 'revealed'
  );
  const [showOpeningCanvas, setShowOpeningCanvas] = useState(
    initialRoute === 'invitation'
  );
  const [route, setRoute] = useState<AppRoute>(initialRoute);

  const [content, setContent] = useState<CelebrationContentPlaceholder>(
    invitationConfig.placeholderCelebration
  );
  const [memoryLaneStatus, setMemoryLaneStatus] =
    useState<MemoryLaneUnlockStatus>('locked');
  const [memoryLaneSlides, setMemoryLaneSlides] = useState<MemoryLaneSlide[]>(
    []
  );

  const transitionTriggeredRef = useRef(initialRoute !== 'invitation');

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

  useEffect(() => {
    const handlePopState = () => {
      const nextRoute = resolveRouteFromPathname(window.location.pathname);
      setRoute(nextRoute);
      if (nextRoute !== 'invitation') {
        transitionTriggeredRef.current = true;
        setShowOpeningCanvas(false);
        setPhase('revealed');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigateTo = useCallback((nextRoute: AppRoute) => {
    const targetPath = pathForRoute(nextRoute);
    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
    if (nextRoute !== 'invitation') {
      transitionTriggeredRef.current = true;
      setShowOpeningCanvas(false);
      setPhase('revealed');
    }
    setRoute(nextRoute);
    window.scrollTo({ top: 0 });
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

  const handleNavigateToRsvp = useCallback(() => {
    navigateTo('rsvp');
  }, [navigateTo]);

  const handleBackToInvitation = useCallback(() => {
    transitionTriggeredRef.current = true;
    setShowOpeningCanvas(false);
    setPhase('revealed');
    navigateTo('invitation');
  }, [navigateTo]);

  const isRevealed = phase === 'revealed';

  return (
    <div
      className={
        isRevealed
          ? 'min-h-[100dvh] w-full'
          : 'relative h-[100dvh] w-full overflow-hidden'
      }
    >
      {/* Destination page stays mounted and ready underneath before the transition starts */}
      <Suspense fallback={<div className="flex min-h-[100dvh] w-full items-center justify-center bg-[#faf7f5] px-6 text-center text-sm text-[#6b5a50]">Loading Forever Queen…</div>}>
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
          />
        ) : route === 'rsvp' ? (
          <RsvpPage
            brandTitle={content.brandTitle}
            onBackToInvitation={handleBackToInvitation}
          />
        ) : (
          <AdminPage
            brandTitle={content.brandTitle}
            onBackToInvitation={handleBackToInvitation}
          />
        )}
      </div>
      </Suspense>

      {/* Stage One opaque blank opening screen */}
      {showOpeningCanvas && (
        <OpeningScreen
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
