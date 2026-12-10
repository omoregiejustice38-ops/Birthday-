import { ArrowLeft } from 'lucide-react';
import { MAX_ACCOMPANYING_GUESTS } from '../types/invitation';

interface RsvpPageProps {
  brandTitle: string;
  onBackToInvitation: () => void;
}

/**
 * Separate RSVP destination page (Stage One placeholder).
 * Architecture prepared for guest categories, confirmation, max 2 accompanying
 * guests, unique seat allocation, voucher generation, and barcode check-in.
 */
export function RsvpPage({ brandTitle, onBackToInvitation }: RsvpPageProps) {
  return (
    <div className="min-h-[100dvh] w-full bg-[#FAF7F5] text-[#1F1B1A] safe-area-inset">
      <main className="mx-auto flex w-full max-w-2xl flex-col px-5 py-10 sm:px-8 sm:py-14">
        <div>
          <button
            type="button"
            onClick={onBackToInvitation}
            className="inline-flex min-h-[44px] items-center gap-2 text-xs font-medium tracking-[0.18em] uppercase text-[#6F3F47] hover:underline underline-offset-4 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6F3F47]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to Invitation</span>
          </button>
        </div>

        <header className="mt-8 border-b border-[#7B5849]/20 pb-6">
          <p className="text-xs font-medium tracking-[0.36em] uppercase text-[#7B5849]">
            {brandTitle}
          </p>
          <h1 className="mt-3 font-serif text-3xl font-medium tracking-tight text-[#1F1B1A] sm:text-4xl">
            R.S.V.P
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#5C4E4A] sm:text-base">
            This dedicated RSVP page is prepared in the Stage One architecture
            and will be activated in a later stage.
          </p>
        </header>

        <section
          aria-label="Planned RSVP capabilities"
          className="mt-8 rounded-2xl border border-[#7B5849]/20 bg-white/80 p-6 sm:p-8"
        >
          <h2 className="text-sm font-semibold tracking-[0.14em] uppercase text-[#6F3F47]">
            Prepared Architecture Scope
          </h2>

          <dl className="mt-5 divide-y divide-[#7B5849]/15 text-sm">
            <div className="py-3.5 sm:grid sm:grid-cols-3 sm:gap-4">
              <dt className="font-medium text-[#1F1B1A]">Guest Categories</dt>
              <dd className="mt-1 text-[#5C4E4A] sm:col-span-2 sm:mt-0">
                Category-aware invitation lookup and guest confirmation.
              </dd>
            </div>
            <div className="py-3.5 sm:grid sm:grid-cols-3 sm:gap-4">
              <dt className="font-medium text-[#1F1B1A]">
                Accompanying Guests
              </dt>
              <dd className="mt-1 text-[#5C4E4A] sm:col-span-2 sm:mt-0">
                Host-configured limit of up to {MAX_ACCOMPANYING_GUESTS}{' '}
                accompanying guests per invitation.
              </dd>
            </div>
            <div className="py-3.5 sm:grid sm:grid-cols-3 sm:gap-4">
              <dt className="font-medium text-[#1F1B1A]">Seat Allocation</dt>
              <dd className="mt-1 text-[#5C4E4A] sm:col-span-2 sm:mt-0">
                Unique, non-duplicated seat-number assignment upon confirmation.
              </dd>
            </div>
            <div className="py-3.5 sm:grid sm:grid-cols-3 sm:gap-4">
              <dt className="font-medium text-[#1F1B1A]">
                Voucher &amp; Check-In
              </dt>
              <dd className="mt-1 text-[#5C4E4A] sm:col-span-2 sm:mt-0">
                Unique invitation voucher generation with attendance tracking and
                barcode-ready event check-in.
              </dd>
            </div>
          </dl>
        </section>
      </main>
    </div>
  );
}
