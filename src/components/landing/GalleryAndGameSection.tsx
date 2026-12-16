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

const GRID_COLS = 2;
const GRID_ROWS = 3;
const TOTAL_TILES = GRID_COLS * GRID_ROWS;
const SOLVED_BOARD = [0, 1, 2, 3, 4, 5] as const;

function isBoardSolved(board: number[]): boolean {
  return board.every((tile, idx) => tile === SOLVED_BOARD[idx]);
}

/**
 * Creates a welcoming, quick 2x3 tap-to-swap portrait puzzle:
 * 2 pieces begin anchored in their true spots and 4 pieces are rotated in a
 * 4-cycle so guests can complete the portrait in just 3 intuitive swaps.
 */
function createSwapPuzzleBoard(): number[] {
  const board = [...SOLVED_BOARD];
  const indices = [0, 1, 2, 3, 4, 5];

  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }

  const [p0, p1, p2, p3] = indices;
  [board[p0], board[p1], board[p2], board[p3]] = [
    board[p1],
    board[p2],
    board[p3],
    board[p0],
  ];

  return board;
}

/**
 * Memory Lane section harmonized with the main website canvas.
 * State 1 (Locked): Easy 2x3 tap-to-swap portrait puzzle entrance to Memory Lane.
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

  const [board, setBoard] = useState<number[]>(() => createSwapPuzzleBoard());
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [moves, setMoves] = useState(0);
  const [justSolved, setJustSolved] = useState(false);

  const unlockTimerRef = useRef<number | null>(null);

  // Portrait used for the 2x3 tap-to-swap entrance puzzle
  const puzzlePhoto = memoryLaneCopy.puzzlePhotoSrc
    ? {
        src: memoryLaneCopy.puzzlePhotoSrc,
        alt: memoryLaneCopy.puzzlePhotoAlt ?? 'Completed portrait guide',
      }
    : (photos[1] ?? photos[0]);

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
    setBoard(createSwapPuzzleBoard());
    setSelectedIndex(null);
    setMoves(0);
  }, [justSolved]);

  const handleTilePress = useCallback(
    (tileIndex: number) => {
      if (justSolved || isBoardSolved(board)) {
        return;
      }

      // Already-placed pieces stay anchored so guests never undo progress
      if (board[tileIndex] === tileIndex) {
        return;
      }

      if (selectedIndex === null) {
        setSelectedIndex(tileIndex);
        return;
      }

      if (selectedIndex === tileIndex) {
        setSelectedIndex(null);
        return;
      }

      const nextBoard = [...board];
      [nextBoard[selectedIndex], nextBoard[tileIndex]] = [
        nextBoard[tileIndex],
        nextBoard[selectedIndex],
      ];

      setBoard(nextBoard);
      setSelectedIndex(null);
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
    [board, justSolved, onUnlockMemoryLane, prefersReducedMotion, selectedIndex]
  );

  const handleRestartPuzzle = useCallback(() => {
    if (unlockTimerRef.current !== null) {
      window.clearTimeout(unlockTimerRef.current);
      unlockTimerRef.current = null;
    }
    setJustSolved(false);
    setBoard(createSwapPuzzleBoard());
    setSelectedIndex(null);
    setMoves(0);
    onRestartMemoryLanePuzzle();
  }, [onRestartMemoryLanePuzzle]);

  const placedCount = board.reduce(
    (count, tileId, idx) => (tileId === idx ? count + 1 : count),
    0
  );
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

          {/* Puzzle controls: reference preview, progress & moves, Shuffle */}
          <div className="mt-6 mb-4 flex w-full max-w-[300px] items-center justify-between gap-3">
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
                  Portrait Swap
                </p>
                <p
                  aria-live="polite"
                  className="text-xs tabular-nums text-[#7B5849]"
                >
                  {placedCount}/{TOTAL_TILES} placed · {moves} swaps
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

          {/* 2x3 tap-to-swap portrait puzzle */}
          {puzzlePhoto && (
            <div
              role="grid"
              aria-label="2 by 3 portrait swap puzzle"
              className={`grid aspect-[4/5] w-full max-w-[300px] grid-cols-2 grid-rows-3 bg-[#EDE1DC] p-1.5 transition-all duration-300 ${
                puzzleComplete
                  ? 'gap-0 ring-2 ring-[#C59645] shadow-[0_12px_30px_rgba(197,150,69,0.22)]'
                  : 'gap-1 ring-1 ring-[#7B5849]/15'
              }`}
            >
              {board.map((tileId, index) => {
                const row = Math.floor(tileId / GRID_COLS);
                const col = tileId % GRID_COLS;
                const isPlaced = tileId === index;
                const isSelected = selectedIndex === index;
                const isMovable = !puzzleComplete && !isPlaced;

                return (
                  <button
                    key={`slot-${index}-tile-${tileId}`}
                    type="button"
                    onClick={() => handleTilePress(index)}
                    disabled={!isMovable}
                    aria-pressed={isSelected}
                    aria-label={
                      isPlaced
                        ? `Portrait piece ${tileId + 1}, in place`
                        : isSelected
                          ? `Portrait piece ${tileId + 1}, selected to swap`
                          : `Portrait piece ${tileId + 1}, tap to swap`
                    }
                    style={{
                      backgroundImage: `url(${puzzlePhoto.src})`,
                      backgroundSize: `${GRID_COLS * 100}% ${GRID_ROWS * 100}%`,
                      backgroundPosition: `${(col / (GRID_COLS - 1)) * 100}% ${(row / (GRID_ROWS - 1)) * 100}%`,
                    }}
                    className={`relative h-full w-full touch-manipulation bg-no-repeat transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#6F3F47] ${
                      isSelected
                        ? 'z-10 scale-[0.95] cursor-pointer ring-3 ring-[#C59645] brightness-105 shadow-md'
                        : isMovable
                          ? 'cursor-pointer ring-1 ring-white/75 hover:brightness-105 active:scale-[0.97]'
                          : 'cursor-default opacity-95'
                    }`}
                  >
                    {!puzzleComplete && isMovable && !isSelected && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 bg-[#1F1B1A]/10"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Subtle guidance / completion acknowledgment */}
          <div
            aria-live="polite"
            className={`mt-4 flex min-h-[48px] w-full max-w-[300px] items-center justify-center gap-2 px-4 py-3 text-center text-xs transition-colors duration-300 ${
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
            ) : selectedIndex !== null ? (
              <span>Now tap another highlighted piece to swap places.</span>
            ) : (
              <span>Tap any two highlighted pieces to swap them into place.</span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
