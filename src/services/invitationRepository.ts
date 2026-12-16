import { invitationConfig } from '../config/invitationConfig';
import {
  MAX_ACCOMPANYING_GUESTS,
  type CelebrationContentPlaceholder,
  type CheckInRecord,
  type EventVoucher,
  type MemoryLaneSlide,
  type MemoryLaneState,
  type RsvpSubmission,
  type SeatAllocation,
} from '../types/invitation';

const MEMORY_LANE_UNLOCK_KEY = 'forever_queen_memory_lane_unlocked_v1';

/**
 * Backend-agnostic repository contract prepared for future database integration
 * (Stage Two content, Memory Lane unlocks, and Stage Three RSVP/seat/voucher APIs).
 */
export interface InvitationRepository {
  getCelebrationContent(): Promise<CelebrationContentPlaceholder>;
  getMemoryLaneState(): Promise<MemoryLaneState>;
  unlockMemoryLane(): Promise<MemoryLaneState>;
  resetMemoryLaneLock(): Promise<MemoryLaneState>;
  submitRsvp(submission: RsvpSubmission): Promise<EventVoucher>;
  allocateUniqueSeat(invitationId: string): Promise<SeatAllocation>;
  checkInByBarcode(barcodePayload: string): Promise<CheckInRecord>;
}

/**
 * Validates accompanying guest limits enforced by host configuration (max 2).
 */
export function validateAccompanyingGuestCount(count: number): count is 0 | 1 | 2 {
  return Number.isInteger(count) && count >= 0 && count <= MAX_ACCOMPANYING_GUESTS;
}

const MEMORY_STORY_STATEMENTS = [
  'Seventy years of grace, strength, and quiet beauty.',
  'A heart that has given warmth to every room she enters.',
  'Through every chapter, her kindness has remained steady and true.',
  'Youthful joy, fearless spirit, and unforgettable friendships.',
  'Laughter shared freely, remembered forever.',
  'Rooted in heritage, pride, and timeless elegance.',
  'Hand in hand at home, building a life grounded in love.',
  'Quiet moments by the water, full of poise and promise.',
  'A mother’s gentle arms, holding the future close.',
  'Radiant together in celebration, laughter, and shared devotion.',
  'A growing family bound together by love and devotion.',
  'Stepping out in quiet grace, sunlight, and everyday warmth.',
  'Walking side by side through seasons of pride and thanksgiving.',
  'Walking together in faith and proud beginnings.',
  'Guided with tenderness at every cherished milestone.',
  'Partners in joy, elegance, and lifelong companionship.',
  'Joy overflowing in celebration and thanksgiving.',
  'Dignity, warmth, and an unmistakable regal calm.',
  'Surrounded by the generations she has nurtured.',
  'Warmth, humour, and festive spirit at home.',
  'At ease, radiant, and deeply loved by all around her.',
  'Celebrating another year wrapped in family affection.',
  'Standing proud beside those she has raised and cheered on.',
  'Every embrace carrying years of care and laughter.',
  'Together outdoors, where every gathering feels like home.',
  'Three generations reflecting her grace and smile.',
  'Grateful mornings and joyful birthday blessings.',
  'Grandchildren gathered close beneath her loving watch.',
  'Music, celebration, and family dancing into the night.',
  'Proud milestones marked in faith and elegance.',
  'Held close in love that grows sweeter with time.',
  'Steps of faith and gratitude across distant lands.',
  'Walking in joyful wonder, still full of adventure.',
  'Surrounded by growing grandchildren and boundless pride.',
  'Sixty-five years crowned in coral lace and timeless poise.',
  'A serene smile carrying a lifetime of blessings.',
  'Graceful, vibrant, and cherished in every celebration.',
  'Radiant at sixty-five, with every detail filled with warmth.',
  'Today we honour her journey—our Forever Queen at seventy.',
] as const;

function buildMemoryLaneSlides(): MemoryLaneSlide[] {
  return invitationConfig.placeholderCelebration.galleryPhotos.map(
    (photo, index) => ({
      id: `memory-slide-${photo.id}`,
      storyStatement:
        MEMORY_STORY_STATEMENTS[index % MEMORY_STORY_STATEMENTS.length] ??
        'Celebrating seventy remarkable years of grace and joy.',
      alt: photo.alt,
      mediaUrl: photo.src,
      aspectHint: photo.aspectHint,
      focalPoint: photo.focalPoint,
    })
  );
}

function readStoredMemoryLaneUnlock(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    return window.localStorage.getItem(MEMORY_LANE_UNLOCK_KEY) === 'true';
  } catch {
    return false;
  }
}

function writeStoredMemoryLaneUnlock(unlocked: boolean): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(
      MEMORY_LANE_UNLOCK_KEY,
      unlocked ? 'true' : 'false'
    );
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

/**
 * Stage Two repository implementation.
 * Supplies configured event data, supplied portraits, and local Memory Lane unlock state.
 */
export const stageOnePlaceholderRepository: InvitationRepository = {
  async getCelebrationContent() {
    return invitationConfig.placeholderCelebration;
  },

  async getMemoryLaneState(): Promise<MemoryLaneState> {
    const isUnlocked = readStoredMemoryLaneUnlock();
    return {
      status: isUnlocked ? 'unlocked' : 'locked',
      activeSlideIndex: 0,
      slides: buildMemoryLaneSlides(),
    };
  },

  async unlockMemoryLane(): Promise<MemoryLaneState> {
    writeStoredMemoryLaneUnlock(true);
    return {
      status: 'unlocked',
      activeSlideIndex: 0,
      slides: buildMemoryLaneSlides(),
    };
  },

  async resetMemoryLaneLock(): Promise<MemoryLaneState> {
    writeStoredMemoryLaneUnlock(false);
    return {
      status: 'locked',
      activeSlideIndex: 0,
      slides: buildMemoryLaneSlides(),
    };
  },

  async submitRsvp(submission: RsvpSubmission): Promise<EventVoucher> {
    if (!validateAccompanyingGuestCount(submission.accompanyingGuestCount)) {
      throw new Error(
        `Accompanying guests cannot exceed ${MAX_ACCOMPANYING_GUESTS}.`
      );
    }
    throw new Error('RSVP submission will be enabled in a later stage.');
  },

  async allocateUniqueSeat(): Promise<SeatAllocation> {
    throw new Error('Seat allocation will be enabled in a later stage.');
  },

  async checkInByBarcode(): Promise<CheckInRecord> {
    throw new Error('Barcode check-in will be enabled in a later stage.');
  },
};
