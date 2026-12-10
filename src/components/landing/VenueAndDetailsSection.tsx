import { useState } from 'react';

interface VenueAndDetailsSectionProps {
  venueImageUrl: string;
  venueImageAlt: string;
  introParagraphs: string[];
  venueName: string;
  venueAddress: string;
  eventDateDisplay: string;
  eventTimeDisplay: string;
  closingMessage: string;
}

/**
 * Venue and event information section with full-bleed edge-to-edge ballroom
 * photograph, feathered bottom fade, opening message, structured venue details,
 * and closing invitation note.
 */
export function VenueAndDetailsSection({
  venueImageUrl,
  venueImageAlt,
  introParagraphs,
  venueName,
  venueAddress,
  eventDateDisplay,
  eventTimeDisplay,
  closingMessage,
}: VenueAndDetailsSectionProps) {
  const [imageFailed, setImageFailed] = useState(false);

  const trimmedVenueName = venueName.trim();

  return (
    <section
      id="venue"
      aria-label="Event venue and schedule"
      className="w-full py-4"
    >
      <div className="w-full overflow-hidden">
        {!imageFailed ? (
          <div
            style={{
              maskImage:
                'linear-gradient(to bottom, black 70%, rgba(0, 0, 0, 0.72) 86%, transparent 100%)',
              WebkitMaskImage:
                'linear-gradient(to bottom, black 70%, rgba(0, 0, 0, 0.72) 86%, transparent 100%)',
            }}
            className="relative aspect-[4/3] sm:aspect-[16/9] max-h-[60dvh] w-full overflow-hidden bg-[#EFE6E2]"
          >
            <img
              src={venueImageUrl}
              alt={venueImageAlt}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setImageFailed(true)}
              className="h-full w-full object-cover object-center"
            />
          </div>
        ) : (
          <div className="flex h-48 sm:h-56 w-full flex-col items-center justify-center bg-gradient-to-b from-[#EDE1DC] to-[#FAF5F3] px-6 text-center">
            <p className="text-xs font-medium tracking-[0.22em] uppercase text-[#7B5849]">
              Event Venue
            </p>
          </div>
        )}

        <div className="mx-auto -mt-2 max-w-xl px-6 pb-5 pt-3 text-center sm:px-8">
          <div className="space-y-3">
            {introParagraphs.map((paragraph, index) => (
              <p
                key={index}
                className="text-[15px] sm:text-base leading-[1.68] text-[#2A2322]"
              >
                {paragraph}
              </p>
            ))}
          </div>

          <dl className="mx-auto mt-6 max-w-md space-y-2.5 border-y border-[#7B5849]/15 py-4 text-sm sm:text-[15px]">
            {trimmedVenueName.length > 0 && (
              <div>
                <dt className="inline font-semibold tracking-wide text-[#6F3F47]">
                  Venue:{' '}
                </dt>
                <dd className="inline text-[#2A2322]">{trimmedVenueName}</dd>
              </div>
            )}
            <div>
              <dt className="inline font-semibold tracking-wide text-[#6F3F47]">
                Address:{' '}
              </dt>
              <dd className="inline text-[#2A2322]">{venueAddress}</dd>
            </div>
            <div>
              <dt className="inline font-semibold tracking-wide text-[#6F3F47]">
                Date:{' '}
              </dt>
              <dd className="inline text-[#2A2322]">{eventDateDisplay}</dd>
            </div>
            <div>
              <dt className="inline font-semibold tracking-wide text-[#6F3F47]">
                Time:{' '}
              </dt>
              <dd className="inline text-[#2A2322]">{eventTimeDisplay}</dd>
            </div>
          </dl>

          <p className="mt-5 font-serif text-lg sm:text-xl italic text-[#6F3F47]">
            {closingMessage}
          </p>
        </div>
      </div>
    </section>
  );
}
