interface RsvpCtaSectionProps {
  onNavigateToRsvp: () => void;
}

export function RsvpCtaSection({ onNavigateToRsvp }: RsvpCtaSectionProps) {
  return (
    <section
      id="rsvp-cta"
      aria-label="RSVP call to action"
      className="mx-auto w-full max-w-xl px-5 py-9 text-center sm:px-8 sm:py-11"
    >
      <button
        type="button"
        onClick={onNavigateToRsvp}
        className="inline-flex min-h-[48px] min-w-[220px] items-center justify-center rounded-full bg-[#6F3F47] px-14 py-3.5 text-sm font-medium tracking-[0.22em] text-white shadow-[0_10px_24px_rgba(111,63,71,0.22)] transition-colors duration-200 hover:bg-[#5B3239] active:scale-[0.98] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#6F3F47]"
      >
        R.S.V.P
      </button>
    </section>
  );
}
