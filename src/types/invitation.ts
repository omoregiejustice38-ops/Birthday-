export type AppRoute = 'invitation' | 'rsvp' | 'admin';

export type OpeningExperiencePhase =
  | 'sequence'
  | 'awaiting-press'
  | 'transitioning'
  | 'revealed';

export interface TributeStatement {
  id: string;
  text: string;
  holdDurationMs: number;
}

export interface OpeningTextTimingConfig {
  initialEnterMs: number;
  verticalTransitionMs: number;
  overlapLeadMs: number;
  incomingOpacity: number;
  easing: string;
  postSequenceDelayMs: number;
  reducedMotionStepMs: number;
}

export interface LongPressConfig {
  label: string;
  sealInscription: string;
  holdDurationMs: number;
}

export interface HapticPulseConfig {
  pulseDurationMs: number;
  maxIntervalMs: number;
  minIntervalMs: number;
  completionPulseMs: number;
}

export interface LightTransitionConfig {
  ringCompletePauseMs: number;
  bloomExpandMs: number;
  whiteoutHoldMs: number;
  whiteoutFadeMs: number;
  reducedMotionFadeMs: number;
  bloomEasing: string;
  fadeEasing: string;
  bloomCoreColor: string;
  bloomMidColor: string;
  bloomOuterColor: string;
  whiteoutColor: string;
}

export interface OpeningConfig {
  backgroundColor: string;
  textColor: string;
  buttonTextColor: string;
  buttonBorderColor: string;
  accentColor: string;
  skipLabel: string;
  statements: TributeStatement[];
  textTiming: OpeningTextTimingConfig;
  longPress: LongPressConfig;
  haptics: HapticPulseConfig;
  transition: LightTransitionConfig;
}

/**
 * Architectural preparation for Stage Two landing page sections.
 * Content remains intentionally placeholder until official details are supplied.
 */
export type LandingSectionId =
  | 'hero'
  | 'intro'
  | 'countdown'
  | 'gallery-game'
  | 'dress-code'
  | 'venue'
  | 'rsvp-cta';

export interface GalleryPhotoItem {
  id: string;
  src: string;
  alt: string;
  aspectHint: 'portrait' | 'landscape';
  focalPoint?: string;
}

export interface DressCodeSwatch {
  label: string;
  hex: string;
}

export interface MemoryLaneCopyConfig {
  lockedHeading: string;
  lockedInstruction: string;
  unlockedHeading: string;
  unlockedSubtitle: string;
  successTitle: string;
  successSubtitle: string;
  shuffleLabel: string;
  restartPuzzleLabel: string;
  puzzlePhotoSrc?: string;
  puzzlePhotoAlt?: string;
}

export interface CelebrationContentPlaceholder {
  brandTitle: string;
  milestoneLabel: string;
  celebrantFirstName: string;
  celebrantLastName: string;
  heroPortraitUrl: string;
  heroPortraitAlt: string;
  introParagraphs: string[];
  eventDateIso: string;
  eventDateDisplay: string;
  eventTimeDisplay: string;
  memoryLane: MemoryLaneCopyConfig;
  dressCodeTitle: string;
  dressCodeSummary: string;
  dressCodeParagraphs: string[];
  dressCodeSwatches: DressCodeSwatch[];
  venueImageUrl: string;
  venueImageAlt: string;
  venueIntroParagraphs: string[];
  venueName: string;
  venueAddress: string;
  venueScheduleDisplay: string;
  venueClosingMessage: string;
  galleryPhotos: GalleryPhotoItem[];
}

/**
 * Memory Lane continuous editorial slideshow unlocked after completing the portrait puzzle.
 */
export type MemoryLaneUnlockStatus = 'locked' | 'unlocked';

export interface MemoryLaneSlide {
  id: string;
  storyStatement: string;
  alt: string;
  mediaUrl: string;
  aspectHint: 'portrait' | 'landscape';
  focalPoint?: string;
}

export interface MemoryLaneState {
  status: MemoryLaneUnlockStatus;
  activeSlideIndex: number;
  slides: MemoryLaneSlide[];
}

/**
 * Architectural preparation for Future Feature: RSVP & Event Check-In.
 * Host configuration enforces at most 2 accompanying guests per invitation.
 */
export const MAX_ACCOMPANYING_GUESTS = 2 as const;

export type GuestCategory =
  | 'family'
  | 'vip'
  | 'friends'
  | 'community'
  | 'general';

export type RsvpConfirmationStatus = 'pending' | 'attending' | 'declined';

export interface RsvpSubmission {
  invitationId: string;
  primaryGuestName: string;
  email: string;
  phone?: string;
  category: GuestCategory;
  status: RsvpConfirmationStatus;
  accompanyingGuestCount: 0 | 1 | 2;
  accompanyingGuestNames: string[];
  submittedAtIso: string;
}

export interface SeatAllocation {
  seatNumber: string;
  tableLabel: string;
  invitationId: string;
  assignedAtIso: string;
}

export interface EventVoucher {
  voucherCode: string;
  barcodePayload: string;
  invitationId: string;
  guestName: string;
  category: GuestCategory;
  seatAllocation: SeatAllocation;
  partySize: number;
  issuedAtIso: string;
}

export interface CheckInRecord {
  voucherCode: string;
  checkedIn: boolean;
  checkedInAtIso: string | null;
}
