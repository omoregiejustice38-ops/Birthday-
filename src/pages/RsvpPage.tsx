import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  MapPin,
  Users,
} from 'lucide-react';
import { invitationConfig } from '../config/invitationConfig';
import { RsvpConfirmationCard } from '../components/rsvp/RsvpConfirmationCard';
import {
  ApiRequestError,
  FOREVER_QUEEN_EVENT_SLUG,
  fetchPublicEventAvailability,
  lookupGuestRsvpApi,
  registerGuestRsvpApi,
  type PublicEventAvailability,
  type VoucherRegistration,
} from '../services/rsvpApi';

interface RsvpPageProps {
  brandTitle: string;
  onBackToInvitation: () => void;
}

const RELATIONSHIP_OPTIONS = [
  { code: 'family', label: 'Family' },
  { code: 'friend', label: 'Friend' },
  { code: 'cousin', label: 'Cousin' },
  { code: 'church', label: 'Church' },
  { code: 'other', label: 'Other' },
] as const;

function buildDirectionsUrl(address: string): string {
  const destination = encodeURIComponent(address);
  const webFallback = `https://www.google.com/maps/dir/?api=1&destination=${destination}`;

  if (typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)) {
    // Explicitly target Google Maps on Android instead of sending guests
    // straight to the browser map page. Chrome uses the fallback only when
    // the Maps app cannot handle the intent.
    return `intent://maps.google.com/maps?daddr=${destination}&dirflg=d#Intent;scheme=https;package=com.google.android.apps.maps;S.browser_fallback_url=${encodeURIComponent(webFallback)};end`;
  }

  return webFallback;
}

function describeErrorCode(
  errorCode: string | undefined,
  fallback?: string
): string {
  switch (errorCode) {
    case 'EVENT_UNAVAILABLE':
      return 'RSVP confirmation for this celebration is not currently active.';
    case 'RSVP_CLOSED':
      return 'RSVP submissions are currently closed. Please contact the host for assistance.';
    case 'DUPLICATE_REGISTRATION':
      return 'An RSVP has already been submitted with this email address.';
    case 'EVENT_AT_CAPACITY':
      return 'This celebration has reached full capacity. Please contact the host for assistance.';
    case 'INVALID_PARTY_SIZE':
      return 'Attendance is limited to a maximum of 2 people total.';
    case 'INVALID_RELATIONSHIP':
      return 'Please select your relationship to the celebrant.';
    case 'INVALID_GUEST_INPUT':
      return 'Please enter your full name and valid contact details.';
    default:
      return fallback ?? 'Unable to submit your RSVP right now. Please try again.';
  }
}

export function RsvpPage({ brandTitle, onBackToInvitation }: RsvpPageProps) {
  const [availability, setAvailability] =
    useState<PublicEventAvailability | null>(null);
  const [loadingAvailability, setLoadingAvailability] = useState(true);
  const [availabilityError, setAvailabilityError] = useState<string | null>(
    null
  );

  // Guest RSVP form fields
  const [primaryName, setPrimaryName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [relationshipCode, setRelationshipCode] = useState('');
  const [partySize, setPartySize] = useState<1 | 2>(1);
  const [companionName, setCompanionName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<{
    message: string;
    errorCode?: string;
    rsvpReference?: string;
  } | null>(null);

  // Confirmation state
  const [confirmation, setConfirmation] = useState<VoucherRegistration | null>(
    null
  );
  const [confirmedPhone, setConfirmedPhone] = useState('');
  const [confirmedRelationshipLabel, setConfirmedRelationshipLabel] =
    useState('');

  const loadAvailability = useCallback(async () => {
    setLoadingAvailability(true);
    setAvailabilityError(null);
    try {
      const data = await fetchPublicEventAvailability(FOREVER_QUEEN_EVENT_SLUG);
      setAvailability(data);
    } catch (err) {
      setAvailabilityError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to load celebration details right now.'
      );
    } finally {
      setLoadingAvailability(false);
    }
  }, []);

  useEffect(() => {
    void loadAvailability();
  }, [loadAvailability]);

  const handleResetFlow = useCallback(() => {
    setPrimaryName('');
    setGuestEmail('');
    setGuestPhone('');
    setRelationshipCode('');
    setPartySize(1);
    setCompanionName('');
    setSubmitError(null);
    setConfirmation(null);
    setConfirmedPhone('');
    setConfirmedRelationshipLabel('');
  }, []);

  const handleViewDuplicateConfirmation = useCallback(async () => {
    const cleanEmail = guestEmail.trim();
    if (!cleanEmail) return;
    try {
      const lookup = await lookupGuestRsvpApi({
        eventSlug: FOREVER_QUEEN_EVENT_SLUG,
        email: cleanEmail,
        rsvpReference: submitError?.rsvpReference,
      });
      if (lookup.found && lookup.registration) {
        setConfirmedPhone(guestPhone.trim());
        setConfirmation(lookup.registration);
        setSubmitError(null);
      }
    } catch {
      // Keep existing inline duplicate notice
    }
  }, [guestEmail, guestPhone, submitError?.rsvpReference]);

  const handleRegisterSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const cleanPrimary = primaryName.trim();
    const cleanEmail = guestEmail.trim();
    const cleanPhone = guestPhone.trim();
    const cleanCompanion = companionName.trim();

    if (!cleanPrimary) {
      setSubmitError({ message: 'Please enter your full name.' });
      return;
    }
    if (!cleanEmail) {
      setSubmitError({ message: 'Please enter your email address.' });
      return;
    }
    if (!relationshipCode) {
      setSubmitError({
        message: 'Please select your relationship to the celebrant.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const response = await registerGuestRsvpApi({
        eventSlug: FOREVER_QUEEN_EVENT_SLUG,
        primaryName: cleanPrimary,
        email: cleanEmail,
        phone: cleanPhone || undefined,
        partySize,
        companionName:
          partySize === 2 && cleanCompanion ? cleanCompanion : undefined,
        categoryCode: relationshipCode,
      });

      if (!response.ok || !response.registration) {
        setSubmitError({
          errorCode: response.errorCode,
          message: describeErrorCode(response.errorCode, response.error),
          rsvpReference: response.rsvpReference,
        });
        return;
      }

      const relOption = RELATIONSHIP_OPTIONS.find(
        (opt) => opt.code === relationshipCode
      );
      setConfirmedPhone(cleanPhone);
      setConfirmedRelationshipLabel(relOption?.label ?? '');
      setConfirmation(response.registration);
    } catch (err) {
      setSubmitError({
        message:
          err instanceof ApiRequestError
            ? err.message
            : 'Unable to submit your RSVP right now. Please try again.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const celebrationDetails = invitationConfig.placeholderCelebration;
  const venueAddress =
    availability?.event.venueAddress || celebrationDetails.venueAddress;
  const venueName = availability?.event.venueName || celebrationDetails.venueName;
  const rsvpClosed = availability ? !availability.rsvpOpen : false;

  return (
    <div
      style={{
        backgroundImage:
          'radial-gradient(circle at 88% 12%, rgba(216, 178, 176, 0.22) 0%, transparent 42%), radial-gradient(circle at 10% 68%, rgba(224, 196, 186, 0.2) 0%, transparent 44%)',
      }}
      className="min-h-[100dvh] w-full bg-[#FCF9F8] text-[#1F1B1A] safe-area-inset"
    >
      <main className="mx-auto flex w-full max-w-2xl flex-col px-4 py-8 sm:px-8 sm:py-12">
        <div>
          <button
            type="button"
            onClick={onBackToInvitation}
            aria-label="Back to Invitation"
            title="Back to Invitation"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[#7B5849]/25 bg-white/80 text-[#6F3F47] transition-colors hover:border-[#6F3F47] hover:bg-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6F3F47]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Welcoming Guest Header + Event Location & Get Directions */}
        <header className="mt-6 pb-6">
          <p className="text-xs font-medium tracking-[0.34em] uppercase text-[#7B5849]">
            {brandTitle}
          </p>
          <h1 className="mt-2 font-serif text-3xl font-medium tracking-tight text-[#1F1B1A] sm:text-4xl">
            Confirm Your Attendance
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#5C4E4A] sm:text-base">
            We are honoured to celebrate seventy remarkable years of{' '}
            {celebrationDetails.celebrantFirstName}{' '}
            {celebrationDetails.celebrantLastName} with you.
          </p>

          {/* Event Date & Venue Summary */}
          <div className="mt-5 rounded-3xl border border-[#7B5849]/20 bg-white/90 p-5 shadow-[0_10px_30px_rgba(31,27,26,0.04)] sm:p-6">
            <div className="space-y-1 text-sm">
              <p className="text-[11px] font-medium tracking-[0.2em] uppercase text-[#7B5849]">
                {celebrationDetails.eventDateDisplay} ·{' '}
                {celebrationDetails.eventTimeDisplay}
              </p>
              {venueName && venueName.trim() && (
                <p className="font-medium text-[#1F1B1A]">{venueName}</p>
              )}
              <p className="leading-relaxed text-[#5C4E4A]">{venueAddress}</p>
            </div>
          </div>

          {availabilityError && (
            <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-[#6F3F47]/35 bg-white/95 p-4 text-sm text-[#6F3F47]">
              <p>{availabilityError}</p>
              <button
                type="button"
                onClick={() => void loadAvailability()}
                className="self-start rounded-full border border-[#6F3F47] px-5 py-2 text-xs font-medium tracking-[0.16em] uppercase text-[#6F3F47] transition-colors hover:bg-[#6F3F47] hover:text-white cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}
        </header>

        {confirmation ? (
          <RsvpConfirmationCard
            confirmation={confirmation}
            submittedPhone={confirmedPhone}
            submittedCategoryLabel={confirmedRelationshipLabel}
            brandTitle={brandTitle}
            eventDateDisplay={celebrationDetails.eventDateDisplay}
            eventTimeDisplay={celebrationDetails.eventTimeDisplay}
            venueName={venueName}
            venueAddress={venueAddress}
            onSubmitAnother={handleResetFlow}
            onBackToInvitation={onBackToInvitation}
          />
        ) : (
          <section className="space-y-5">
            {rsvpClosed && (
              <div
                role="status"
                className="rounded-3xl border border-[#7B5849]/30 bg-white/95 p-5 text-sm leading-relaxed text-[#5C4E4A]"
              >
                <p className="font-medium text-[#1F1B1A]">
                  RSVP submissions are currently closed.
                </p>
                <p className="mt-1">
                  Please reach out to the celebration host directly if you need
                  assistance with your attendance.
                </p>
              </div>
            )}

            <form
              onSubmit={handleRegisterSubmit}
              className="rounded-3xl border border-[#7B5849]/20 bg-white/95 p-6 shadow-[0_18px_45px_rgba(31,27,26,0.05)] sm:p-8"
            >
              <div className="border-b border-[#7B5849]/15 pb-5">
                <p className="text-[11px] font-medium tracking-[0.24em] uppercase text-[#6F3F47]">
                  Guest RSVP
                </p>
                <h2 className="mt-1 font-serif text-2xl font-medium text-[#1F1B1A] sm:text-3xl">
                  Your Attendance Details
                </h2>
              </div>

              <div className="mt-6 space-y-5">
                {/* 1. Guest Full Name (Required) */}
                <div>
                  <label
                    htmlFor="rsvp-primary-name"
                    className="block text-xs font-medium tracking-[0.16em] uppercase text-[#5C4E4A]"
                  >
                    Full Name *
                  </label>
                  <input
                    id="rsvp-primary-name"
                    type="text"
                    required
                    autoComplete="name"
                    value={primaryName}
                    onChange={(e) => setPrimaryName(e.target.value)}
                    placeholder="Enter your full name"
                    className="mt-2 w-full min-h-[48px] rounded-2xl border border-[#7B5849]/25 bg-[#FCF9F8] px-4 py-3 text-sm text-[#1F1B1A] placeholder:text-[#7B5849]/55 transition-colors focus:border-[#6F3F47] focus:bg-white focus:outline-none"
                  />
                </div>

                {/* 2. Contact Information */}
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="rsvp-email"
                      className="block text-xs font-medium tracking-[0.16em] uppercase text-[#5C4E4A]"
                    >
                      Email Address *
                    </label>
                    <input
                      id="rsvp-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={guestEmail}
                      onChange={(e) => setGuestEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="mt-2 w-full min-h-[48px] rounded-2xl border border-[#7B5849]/25 bg-[#FCF9F8] px-4 py-3 text-sm text-[#1F1B1A] placeholder:text-[#7B5849]/55 transition-colors focus:border-[#6F3F47] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="rsvp-phone"
                      className="block text-xs font-medium tracking-[0.16em] uppercase text-[#5C4E4A]"
                    >
                      Phone Number (Optional)
                    </label>
                    <input
                      id="rsvp-phone"
                      type="tel"
                      autoComplete="tel"
                      value={guestPhone}
                      onChange={(e) => setGuestPhone(e.target.value)}
                      placeholder="Your phone number"
                      className="mt-2 w-full min-h-[48px] rounded-2xl border border-[#7B5849]/25 bg-[#FCF9F8] px-4 py-3 text-sm text-[#1F1B1A] placeholder:text-[#7B5849]/55 transition-colors focus:border-[#6F3F47] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                {/* 3. Relationship to the Celebrant (Required) */}
                <div>
                  <label
                    htmlFor="rsvp-relationship"
                    className="block text-xs font-medium tracking-[0.16em] uppercase text-[#5C4E4A]"
                  >
                    Relationship to the Celebrant *
                  </label>
                  <div className="relative mt-2">
                    <select
                      id="rsvp-relationship"
                      required
                      value={relationshipCode}
                      onChange={(e) => {
                        setRelationshipCode(e.target.value);
                        setSubmitError(null);
                      }}
                      className="w-full min-h-[48px] appearance-none rounded-2xl border border-[#7B5849]/25 bg-[#FCF9F8] py-3 pr-11 pl-4 text-sm text-[#1F1B1A] transition-colors focus:border-[#6F3F47] focus:bg-white focus:outline-none cursor-pointer"
                    >
                      <option value="" disabled>
                        Select your relationship
                      </option>
                      {RELATIONSHIP_OPTIONS.map((opt) => (
                        <option key={opt.code} value={opt.code}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      className="pointer-events-none absolute top-1/2 right-4 h-4 w-4 -translate-y-1/2 text-[#7B5849]"
                      aria-hidden="true"
                    />
                  </div>
                </div>

                {/* 4. Number of Attendees (1 or 2, strict max 2 total) */}
                <div>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-xs font-medium tracking-[0.16em] uppercase text-[#5C4E4A]">
                      Number of Attendees *
                    </span>
                    <span className="text-xs text-[#7B5849]">
                      Maximum 2 people total
                    </span>
                  </div>

                  <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPartySize(1);
                        setSubmitError(null);
                      }}
                      className={`flex min-h-[54px] items-center justify-between rounded-2xl border px-4 py-3 text-left text-sm transition-colors cursor-pointer ${
                        partySize === 1
                          ? 'border-[#6F3F47] bg-[#6F3F47]/6 text-[#1F1B1A]'
                          : 'border-[#7B5849]/25 bg-[#FCF9F8] text-[#5C4E4A] hover:border-[#7B5849]/50'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 font-medium">
                        <Users
                          className="h-4 w-4 shrink-0 text-[#6F3F47]"
                          aria-hidden="true"
                        />
                        <span>1 Person (Attending alone)</span>
                      </span>
                      <span
                        className={`h-3.5 w-3.5 shrink-0 rounded-full border ${
                          partySize === 1
                            ? 'border-[#6F3F47] bg-[#6F3F47]'
                            : 'border-[#7B5849]/40'
                        }`}
                        aria-hidden="true"
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setPartySize(2);
                        setSubmitError(null);
                      }}
                      className={`flex min-h-[54px] items-center justify-between rounded-2xl border px-4 py-3 text-left text-sm transition-colors cursor-pointer ${
                        partySize === 2
                          ? 'border-[#6F3F47] bg-[#6F3F47]/6 text-[#1F1B1A]'
                          : 'border-[#7B5849]/25 bg-[#FCF9F8] text-[#5C4E4A] hover:border-[#7B5849]/50'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 font-medium">
                        <Users
                          className="h-4 w-4 shrink-0 text-[#6F3F47]"
                          aria-hidden="true"
                        />
                        <span>2 People (With companion)</span>
                      </span>
                      <span
                        className={`h-3.5 w-3.5 shrink-0 rounded-full border ${
                          partySize === 2
                            ? 'border-[#6F3F47] bg-[#6F3F47]'
                            : 'border-[#7B5849]/40'
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  </div>
                </div>

                {/* 5. Companion Name (Optional, only relevant for 2 attendees) */}
                {partySize === 2 && (
                  <div className="rounded-2xl border border-[#7B5849]/15 bg-[#FCF9F8]/70 p-4 sm:p-5">
                    <label
                      htmlFor="rsvp-companion-name"
                      className="block text-xs font-medium tracking-[0.16em] uppercase text-[#5C4E4A]"
                    >
                      Companion Name (Optional)
                    </label>
                    <input
                      id="rsvp-companion-name"
                      type="text"
                      value={companionName}
                      onChange={(e) => setCompanionName(e.target.value)}
                      placeholder="Optional — enter your companion's name if known"
                      className="mt-2 w-full min-h-[48px] rounded-2xl border border-[#7B5849]/25 bg-white px-4 py-3 text-sm text-[#1F1B1A] placeholder:text-[#7B5849]/55 transition-colors focus:border-[#6F3F47] focus:outline-none"
                    />
                    <p className="mt-2 text-xs text-[#7B5849]">
                      Optional — you may leave this blank and still submit your
                      RSVP.
                    </p>
                  </div>
                )}

                {submitError && (
                  <div
                    role="alert"
                    className="rounded-2xl border border-[#6F3F47]/35 bg-[#6F3F47]/5 p-4 text-sm text-[#6F3F47]"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertCircle
                        className="mt-0.5 h-4 w-4 shrink-0"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="font-medium">{submitError.message}</p>
                        {submitError.errorCode === 'DUPLICATE_REGISTRATION' && (
                          <button
                            type="button"
                            onClick={() => void handleViewDuplicateConfirmation()}
                            className="mt-3 inline-flex min-h-[42px] items-center rounded-full border border-[#6F3F47] bg-white px-5 py-2 text-xs font-medium tracking-[0.14em] uppercase text-[#6F3F47] transition-colors hover:bg-[#6F3F47] hover:text-white cursor-pointer"
                          >
                            View My Confirmation
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex flex-col gap-3 pt-1">
                  <button
                    type="submit"
                    disabled={submitting || loadingAvailability || rsvpClosed}
                    className="inline-flex min-h-[52px] w-full items-center justify-center rounded-full bg-[#6F3F47] px-8 py-3.5 text-xs font-medium tracking-[0.2em] uppercase text-white shadow-[0_10px_24px_rgba(111,63,71,0.2)] transition-colors hover:bg-[#5B3239] disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6F3F47]"
                  >
                    {submitting ? 'Submitting RSVP…' : 'Confirm RSVP'}
                  </button>

                  <a
                    href={buildDirectionsUrl(venueAddress)}
                    className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full border border-[#6F3F47]/45 bg-white px-8 py-3 text-xs font-medium tracking-[0.18em] uppercase text-[#6F3F47] transition-colors hover:border-[#6F3F47] hover:bg-[#6F3F47]/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6F3F47]"
                  >
                    <MapPin className="h-4 w-4" aria-hidden="true" />
                    <span>Get Directions</span>
                  </a>
                </div>
              </div>
            </form>
          </section>
        )}
      </main>
    </div>
  );
}
