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
 * Memory Lane section harmonized with the main website canvas.
 * State 1 (Locked): Portrait tile puzzle entrance to Memory Lane.
 * State 2 (Unlocked): Embedded editorial Memory Lane story carousel.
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
      className="w-full py-6 sm:py-8 text-[#1F1B1A]"
    >
      {isUnlocked && !justSolved ? (
        <MemoryLaneSlideshow
          slides={memoryLaneSlides}
          copy={memoryLaneCopy}
          onRestartPuzzle={handleRestartPuzzle}
        />
      ) : (
        <div className="mx-auto flex w-full max-w-xl flex-col items-center px-6 sm:px-8">
          {/* State 1: Locked — Unlock Memory Lane heading & instruction */}
          <div className="w-full text-center">
            <h2 className="text-[1.45rem] sm:text-[1.75rem] font-bold tracking-tight text-[#0D0D0D]">
              {memoryLaneCopy.lockedHeading}
            </h2>
            <p className="mx-auto mt-2 max-w-md text-[15px] sm:text-base leading-relaxed text-[#2A2322]">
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
                  className="h-11 w-11 rounded-md border border-[#7B5849]/20 object-cover object-top"
                />
              )}
              <div className="text-left">
                <p className="text-xs font-semibold tracking-wide text-[#0D0D0D]">
                  Portrait Puzzle
                </p>
                <p
                  aria-live="polite"
                  className="text-xs tabular-nums text-[#7B5849]"
                >
                  Moves: {moves}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleShuffle}
              disabled={justSolved}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#7B5849]/25 px-4 text-xs font-medium text-[#6F3F47] transition-colors hover:bg-[#6F3F47] hover:text-white disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6F3F47]"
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
              className={`grid aspect-square w-full max-w-[340px] grid-cols-3 grid-rows-3 bg-[#EDE1DC] p-1.5 transition-all duration-300 ${
                puzzleComplete
                  ? 'gap-0 ring-2 ring-[#C59645] shadow-[0_12px_30px_rgba(197,150,69,0.22)]'
                  : 'gap-1 ring-1 ring-[#7B5849]/15'
              }`}
            >
              {board.map((tileId, index) => {
                if (tileId === EMPTY_TILE && !puzzleComplete) {
                  return (
                    <div
                      key={`empty-${index}`}
                      aria-label="Empty puzzle space"
                      className="h-full w-full bg-[#FAF5F3]/80"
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
                    className={`relative h-full w-full touch-manipulation bg-no-repeat transition-transform duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#6F3F47] ${
                      isMovable
                        ? 'cursor-pointer ring-1 ring-white/50 hover:brightness-105 active:scale-[0.97]'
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
            className={`mt-4 flex min-h-[48px] w-full max-w-[340px] items-center justify-center gap-2 px-4 py-3 text-center text-xs transition-colors duration-300 ${
              puzzleComplete
                ? 'bg-[#6F3F47] text-white'
                : 'border border-[#7B5849]/12 bg-[#F7EFEA] text-[#2A2322]'
            }`}
          >
            {puzzleComplete ? (
              <>
                <Check
                  className="h-4 w-4 shrink-0 text-[#F2D89B]"
                  aria-hidden="true"
                />
                <span className="font-medium tracking-wide">
                  {memoryLaneCopy.successTitle} — {memoryLaneCopy.successSubtitle}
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
    </section>
  );
}
