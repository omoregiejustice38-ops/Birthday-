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
  'Through every season, her kindness has remained steady and true.',
  'A daughter, a sister, a wife—carrying every role with love.',
  'A mother and grandmother whose care has shaped generations.',
  'Laughter shared, wisdom offered, and moments forever treasured.',
  'Every season of her life tells a story of resilience and joy.',
  'Surrounded by the gratitude and affection of family and friends.',
  'Today we honour her journey—our Forever Queen at seventy.',
] as const;

function buildMemoryLaneSlides(): MemoryLaneSlide[] {
  return invitationConfig.placeholderCelebration.galleryPhotos.map(
    (photo, index) => ({
      id: `memory-slide-${photo.id}`,
      storyStatement:
        MEMORY_STORY_STATEMENTS[index] ??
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
