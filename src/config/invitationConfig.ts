import type {
  CelebrationContentPlaceholder,
  OpeningConfig,
} from '../types/invitation';

/**
 * Central configuration for Stage One opening experience and placeholder copy.
 * Opening background color, statement timing, long-press duration, haptic cadence,
 * and transition timing can all be tuned from this single configuration object.
 */
export const invitationConfig: {
  opening: OpeningConfig;
  placeholderCelebration: CelebrationContentPlaceholder;
} = {
  opening: {
    // Configurable solid background color for the minimal opening canvas
    backgroundColor: '#ffffff',
    textColor: '#000000',
    buttonTextColor: '#EFE0CE',
    buttonBorderColor: 'rgba(123, 88, 73, 0.34)',
    accentColor: '#C59645',
    skipLabel: 'SKIP INTRO',
    statements: [
      { id: 'role-1', text: 'A daughter.', holdDurationMs: 1550 },
      { id: 'role-2', text: 'A sister.', holdDurationMs: 1550 },
      { id: 'role-wife', text: 'A wife.', holdDurationMs: 1550 },
      { id: 'role-3', text: 'A mother.', holdDurationMs: 1600 },
      { id: 'role-4', text: 'A grandmother.', holdDurationMs: 1650 },
      { id: 'role-5', text: 'An aunty. A friend.', holdDurationMs: 1750 },
      { id: 'summary-1', text: 'So many roles.', holdDurationMs: 1700 },
      { id: 'summary-2', text: 'One extraordinary woman.', holdDurationMs: 1800 },
      {
        id: 'milestone-1',
        text: 'Seventy years of her story.',
        holdDurationMs: 1800,
      },
      {
        id: 'milestone-2',
        text: 'A celebration worthy of it.',
        holdDurationMs: 2250,
      },
    ],
    textTiming: {
      initialEnterMs: 650,
      verticalTransitionMs: 720,
      overlapLeadMs: 360,
      incomingOpacity: 0.55,
      easing: 'cubic-bezier(0.42, 0, 0.2, 1)',
      postSequenceDelayMs: 260,
      reducedMotionStepMs: 1200,
    },
    longPress: {
      label: 'Long Press',
      sealInscription: 'FOREVER QUEEN · SEVENTY YEARS · PERSONAL SEAL · ',
      holdDurationMs: 2500,
    },
    haptics: {
      pulseDurationMs: 45,
      maxIntervalMs: 420,
      minIntervalMs: 85,
      completionPulseMs: 120,
    },
    transition: {
      ringCompletePauseMs: 110,
      bloomExpandMs: 960,
      whiteoutHoldMs: 220,
      whiteoutFadeMs: 760,
      reducedMotionFadeMs: 460,
      bloomEasing: 'cubic-bezier(0.37, 0, 0.2, 1)',
      fadeEasing: 'cubic-bezier(0.4, 0, 0.2, 1)',
      bloomCoreColor: '#FFFDF7',
      bloomMidColor: '#F2D89B',
      bloomOuterColor: '#CE9E47',
      whiteoutColor: '#FFFDF9',
    },
  },
  placeholderCelebration: {
    brandTitle: 'FOREVER QUEEN',
    milestoneLabel: '70TH',
    celebrantFirstName: 'Justina',
    celebrantLastName: 'Ehimen',
    heroPortraitUrl:
      '/assets/aistudio/e99eddc2-aed5-49b3-8b15-86ac58a4d47a-1_all_15530_bd9679eb.png',
    heroPortraitAlt:
      'Justina Ehimen seated in coral lace attire and matching gele headpiece',
    introParagraphs: [
      'Seventy years have brought stories worth telling, memories worth keeping, and moments that have shaped the people around her.',
      'An upcoming celebration will bring family and friends together to honour her journey, reflect on the memories shared and mark this remarkable milestone.',
      'An evening dedicated to her, and to seventy remarkable years.',
    ],
    eventDateIso: '2027-01-05T13:00:00',
    eventDateDisplay: 'Tuesday, January 5, 2027',
    eventTimeDisplay: '1:00 PM (Noon)',
    memoryLane: {
      lockedHeading: 'Unlock Memory Lane',
      lockedInstruction:
        'Piece together her portrait to unlock a journey through seventy years of memories.',
      unlockedHeading: 'Memory Lane',
      unlockedSubtitle: 'Seventy years of grace, warmth, and cherished moments.',
      successTitle: 'Memory Lane Unlocked',
      successSubtitle: 'Opening her portrait collection...',
      shuffleLabel: 'Shuffle',
      restartPuzzleLabel: 'Replay Puzzle',
    },
    dressCodeTitle: 'Dress code',
    dressCodeSummary: 'All white',
    dressCodeParagraphs: [
      'A celebration this special deserves a beautiful sense of occasion.',
      'Guests are invited to dress in Pure White or Soft Ivory. Think crisp whites, elegant silhouettes and soft ivory tones.',
      'Let the room come together in a beautiful sea of white as we celebrate seventy wonderful years.',
    ],
    dressCodeSwatches: [
      { label: 'Pure White', hex: '#FFFFFF' },
      { label: 'Soft Ivory', hex: '#FAF6F0' },
    ],
    venueImageUrl:
      '/assets/aistudio/ee51846bea2ec8649eb6f30b9fb50ad3_9d94336a.jpg',
    venueImageAlt:
      'Grand chandelier reception ballroom arranged with white floral table centerpieces and stage lighting',
    venueIntroParagraphs: [
      'The celebration will bring family, friends and loved ones together in one room to honour a remarkable woman and seventy unforgettable years.',
      'Every detail has been thoughtfully prepared for an evening of warmth, joy and shared memories.',
    ],
    venueName: '',
    venueAddress:
      '1A Yomi Ishola Street, off Kike Adeyemi Street, off Ailegun Road, Ejigbo, Lagos State, Nigeria',
    venueScheduleDisplay: 'Tuesday, January 5, 2027 · 1:00 PM (Noon)',
    venueClosingMessage: 'We look forward to celebrating with you.',
    galleryPhotos: [
      {
        id: 'portrait-1',
        src: '/assets/aistudio/e99eddc2-aed5-49b3-8b15-86ac58a4d47a-1_all_15530_bd9679eb.png',
        alt: 'Justina Ehimen seated in coral lace and statement gele',
        aspectHint: 'portrait',
        focalPoint: '50% 22%',
      },
      {
        id: 'portrait-2',
        src: '/assets/aistudio/e99eddc2-aed5-49b3-8b15-86ac58a4d47a-1_all_15527_2c37f1b6.png',
        alt: 'Justina Ehimen close-up portrait in coral lace and coral beads',
        aspectHint: 'portrait',
        focalPoint: '50% 24%',
      },
      {
        id: 'portrait-3',
        src: '/assets/aistudio/e99eddc2-aed5-49b3-8b15-86ac58a4d47a-1_all_15528_49c4d2dc.png',
        alt: 'Justina Ehimen seated on sofa in coral lace',
        aspectHint: 'portrait',
        focalPoint: '50% 22%',
      },
      {
        id: 'portrait-4',
        src: '/assets/aistudio/e99eddc2-aed5-49b3-8b15-86ac58a4d47a-1_all_15526_fd5a81d5.png',
        alt: 'Justina Ehimen smiling from balcony in coral gele',
        aspectHint: 'landscape',
        focalPoint: '50% 25%',
      },
      {
        id: 'portrait-5',
        src: '/assets/aistudio/e99eddc2-aed5-49b3-8b15-86ac58a4d47a-1_all_15536_0e047c2b.png',
        alt: 'Justina Ehimen full seated portrait in coral lace attire',
        aspectHint: 'landscape',
        focalPoint: '50% 12%',
      },
      {
        id: 'portrait-6',
        src: '/assets/aistudio/e99eddc2-aed5-49b3-8b15-86ac58a4d47a-1_all_15522_2d66be0a.png',
        alt: 'Justina Ehimen leaning on wooden chair in navy blue',
        aspectHint: 'landscape',
        focalPoint: '50% 20%',
      },
      {
        id: 'portrait-7',
        src: '/assets/aistudio/e99eddc2-aed5-49b3-8b15-86ac58a4d47a-1_all_15525_75f49374.png',
        alt: 'Justina Ehimen seated in navy jacket and patterned dress',
        aspectHint: 'portrait',
        focalPoint: '50% 22%',
      },
      {
        id: 'portrait-8',
        src: '/assets/aistudio/e99eddc2-aed5-49b3-8b15-86ac58a4d47a-1_all_15523_1c3f091c.png',
        alt: 'Justina Ehimen smiling beside festive tree',
        aspectHint: 'landscape',
        focalPoint: '50% 26%',
      },
      {
        id: 'portrait-9',
        src: '/assets/aistudio/e99eddc2-aed5-49b3-8b15-86ac58a4d47a-1_all_15524_c8d6fbe8.png',
        alt: 'Justina Ehimen decorating festive tree in navy attire',
        aspectHint: 'portrait',
        focalPoint: '50% 38%',
      },
    ],
  },
};
