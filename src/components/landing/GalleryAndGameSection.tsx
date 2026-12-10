import { Check, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import type {
  GalleryPhotoItem,
  MemoryLaneCopyConfig,
  MemoryLaneSlide,
  MemoryLaneUnlockStatus,
} from '../../types/invitation';
import { MemoryLaneSlideshow } from './MemoryLaneSlideshow';

interface GalleryAndGameSectionProps {
  photos: GalleryPhotoItem[];
  memoryLaneCopy: MemoryLaneCopyConfig;
  memoryLaneStatus: MemoryLaneUnlockStatus;
  memoryLaneSlides: MemoryLaneSlide[];
  onUnlockMemoryLane: () => void;
  onRestartMemoryLanePuzzle: () => void;
}

const GRID_SIZE = 3;
const TOTAL_TILES = GRID_SIZE * GRID_SIZE;
const EMPTY_TILE = TOTAL_TILES - 1;
const SOLVED_BOARD = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const;

function getAdjacentIndices(emptyIndex: number): number[] {
  const row = Math.floor(emptyIndex / GRID_SIZE);
  const col = emptyIndex % GRID_SIZE;
  const neighbors: number[] = [];

  if (row > 0) neighbors.push(emptyIndex - GRID_SIZE);
  if (row < GRID_SIZE - 1) neighbors.push(emptyIndex + GRID_SIZE);
  if (col > 0) neighbors.push(emptyIndex - 1);
  if (col < GRID_SIZE - 1) neighbors.push(emptyIndex + 1);

  return neighbors;
}

function isBoardSolved(board: number[]): boolean {
  return board.every((tile, idx) => tile === SOLVED_BOARD[idx]);
}

/**
 * Generates a guaranteed-solvable 3x3 sliding tile puzzle by applying
 * non-backtracking legal moves from the solved state.
 */
function createSolvableBoard(shuffleMoves = 16): number[] {
  const board = [...SOLVED_BOARD];
  let emptyIndex = EMPTY_TILE;
  let previousEmpty = -1;

  for (let step = 0; step < shuffleMoves; step++) {
    const candidates = getAdjacentIndices(emptyIndex).filter(
      (idx) => idx !== previousEmpty
    );
    const nextIndex = candidates[Math.floor(Math.random() * candidates.length)];
    [board[emptyIndex], board[nextIndex]] = [
      board[nextIndex],
      board[emptyIndex],
    ];
    previousEmpty = emptyIndex;
    emptyIndex = nextIndex;
  }

  if (isBoardSolved(board)) {
    const fallback = getAdjacentIndices(emptyIndex)[0];
    [board[emptyIndex], board[fallback]] = [board[fallback], board[emptyIndex]];
  }

  return board;
}

/**
 * Full-bleed brown Memory Lane section.
 * State 1 (Locked): Portrait tile puzzle entrance to Memory Lane.
 * State 2 (Unlocked): Embedded editorial Memory Lane slideshow within the same section.
 */
export function GalleryAndGameSection({
  photos,
  memoryLaneCopy,
  memoryLaneStatus,
  memoryLaneSlides,
  onUnlockMemoryLane,
  onRestartMemoryLanePuzzle,
}: GalleryAndGameSectionProps) {
  const prefersReducedMotion = usePrefersReducedMotion();
  const isUnlocked = memoryLaneStatus === 'unlocked';

  const [board, setBoard] = useState<number[]>(() => createSolvableBoard());
  const [moves, setMoves] = useState(0);
  const [justSolved, setJustSolved] = useState(false);

  const unlockTimerRef = useRef<number | null>(null);

  // Portrait used for the 3x3 sliding tile entrance puzzle
  const puzzlePhoto = photos[1] ?? photos[0];

  useEffect(() => {
    return () => {
      if (unlockTimerRef.current !== null) {
        window.clearTimeout(unlockTimerRef.current);
      }
    };
  }, []);

  const handleShuffle = useCallback(() => {
    if (justSolved) {
      return;
    }
    setBoard(createSolvableBoard());
    setMoves(0);
  }, [justSolved]);

  const handleTilePress = useCallback(
    (tileIndex: number) => {
      if (justSolved || isBoardSolved(board)) {
        return;
      }

      const emptyIndex = board.indexOf(EMPTY_TILE);
      const adjacent = getAdjacentIndices(emptyIndex);
      if (!adjacent.includes(tileIndex)) {
        return;
      }

      const nextBoard = [...board];
      [nextBoard[emptyIndex], nextBoard[tileIndex]] = [
        nextBoard[tileIndex],
        nextBoard[emptyIndex],
      ];

      setBoard(nextBoard);
      setMoves((m) => m + 1);

      if (isBoardSolved(nextBoard)) {
        setJustSolved(true);
        const revealDelayMs = prefersReducedMotion ? 450 : 1050;
        unlockTimerRef.current = window.setTimeout(() => {
          setJustSolved(false);
          onUnlockMemoryLane();
        }, revealDelayMs);
      }
    },
    [board, justSolved, onUnlockMemoryLane, prefersReducedMotion]
  );

  const handleRestartPuzzle = useCallback(() => {
    if (unlockTimerRef.current !== null) {
      window.clearTimeout(unlockTimerRef.current);
      unlockTimerRef.current = null;
    }
    setJustSolved(false);
    setBoard(createSolvableBoard());
    setMoves(0);
    onRestartMemoryLanePuzzle();
  }, [onRestartMemoryLanePuzzle]);

  const puzzleComplete = justSolved || isBoardSolved(board);

  return (
    <section
      id="gallery-game"
      aria-label="Memory Lane"
      className="w-full py-4"
    >
      <div className="w-full bg-[#6F3F47] px-5 py-8 text-white sm:px-8 sm:py-10">
        <div className="mx-auto w-full max-w-xl">
          {isUnlocked && !justSolved ? (
            <MemoryLaneSlideshow
              slides={memoryLaneSlides}
              copy={memoryLaneCopy}
              onRestartPuzzle={handleRestartPuzzle}
            />
          ) : (
            <div className="flex flex-col items-center">
              {/* State 1: Locked — Unlock Memory Lane heading & instruction */}
              <div className="w-full text-center">
                <h2 className="text-[1.45rem] sm:text-[1.75rem] font-bold tracking-tight text-white">
                  {memoryLaneCopy.lockedHeading}
                </h2>
                <p className="mx-auto mt-2 max-w-md text-sm sm:text-[15px] leading-relaxed text-[#F3E5DE]">
                  {memoryLaneCopy.lockedInstruction}
                </p>
              </div>

              {/* Puzzle controls: reference preview, accurate move counter, Shuffle */}
              <div className="mt-6 mb-4 flex w-full max-w-[340px] items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  {puzzlePhoto && (
                    <img
                      src={puzzlePhoto.src}
                      alt="Completed portrait guide"
                      referrerPolicy="no-referrer"
                      className="h-11 w-11 rounded-md border border-white/30 object-cover object-top"
                    />
                  )}
                  <div className="text-left">
                    <p className="text-xs font-medium tracking-wide text-white">
                      Portrait Puzzle
                    </p>
                    <p
                      aria-live="polite"
                      className="text-xs tabular-nums text-[#EFE0CE]"
                    >
                      Moves: {moves}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleShuffle}
                  disabled={justSolved}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-white/30 px-4 text-xs font-medium text-white transition-colors hover:bg-white/10 disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{memoryLaneCopy.shuffleLabel}</span>
                </button>
              </div>

              {/* 3x3 single-image sliding tile puzzle */}
              {puzzlePhoto && (
                <div
                  role="grid"
                  aria-label="3 by 3 portrait sliding tile puzzle"
                  className={`grid aspect-square w-full max-w-[340px] grid-cols-3 grid-rows-3 bg-[#4B272D] p-1.5 shadow-inner transition-all duration-300 ${
                    puzzleComplete
                      ? 'gap-0 ring-2 ring-[#F2D89B] shadow-[0_0_28px_rgba(242,216,155,0.28)]'
                      : 'gap-1'
                  }`}
                >
                  {board.map((tileId, index) => {
                    if (tileId === EMPTY_TILE && !puzzleComplete) {
                      return (
                        <div
                          key={`empty-${index}`}
                          aria-label="Empty puzzle space"
                          className="h-full w-full bg-[#3D1F24]/70"
                        />
                      );
                    }

                    const row = Math.floor(tileId / GRID_SIZE);
                    const col = tileId % GRID_SIZE;
                    const emptyIndex = board.indexOf(EMPTY_TILE);
                    const isMovable =
                      !puzzleComplete &&
                      getAdjacentIndices(emptyIndex).includes(index);

                    return (
                      <button
                        key={`tile-${tileId}`}
                        type="button"
                        onClick={() => handleTilePress(index)}
                        disabled={!isMovable}
                        aria-label={`Portrait tile ${tileId + 1}`}
                        style={{
                          backgroundImage: `url(${puzzlePhoto.src})`,
                          backgroundSize: '300% 300%',
                          backgroundPosition: `${(col / (GRID_SIZE - 1)) * 100}% ${(row / (GRID_SIZE - 1)) * 100}%`,
                        }}
                        className={`relative h-full w-full touch-manipulation bg-no-repeat transition-transform duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-white ${
                          isMovable
                            ? 'cursor-pointer ring-1 ring-white/35 hover:brightness-105 active:scale-[0.97]'
                            : 'cursor-default'
                        }`}
                      />
                    );
                  })}
                </div>
              )}

              {/* Subtle guidance / completion acknowledgment */}
              <div
                aria-live="polite"
                className={`mt-4 flex min-h-[48px] w-full max-w-[340px] items-center justify-center gap-2.5 px-4 py-3 text-center text-xs transition-colors duration-300 ${
                  puzzleComplete
                    ? 'bg-[#F2D89B]/20 text-[#FFFDF7] ring-1 ring-[#F2D89B]/50'
                    : 'bg-black/20 text-[#EFE0CE]'
                }`}
              >
                {puzzleComplete ? (
                  <>
                    <Check
                      className="h-4 w-4 shrink-0 text-[#F2D89B]"
                      aria-hidden="true"
                    />
                    <span className="font-medium tracking-wide">
                      {memoryLaneCopy.successTitle} —{' '}
                      {memoryLaneCopy.successSubtitle}
                    </span>
                  </>
                ) : (
                  <span>
                    Slide adjacent tiles into the empty space to complete her
                    portrait.
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
