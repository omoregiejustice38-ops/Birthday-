import { useState } from 'react';

interface HeroSectionProps {
  brandTitle: string;
  firstName: string;
  lastName: string;
  portraitUrl: string;
  portraitAlt: string;
}

/**
 * Stage Two Hero positioned cleanly near the top:
 * - Scrollable FOREVER QUEEN wordmark that fades upward with the hero on scroll
 * - Full-bleed edge-to-edge portrait with soft top and bottom feathered fades
 * - Overlapping Justina + script Ehimen name lockup
 */
export function HeroSection({
  brandTitle,
  firstName,
  lastName,
  portraitUrl,
  portraitAlt,
}: HeroSectionProps) {
  const [imageFailed, setImageFailed] = useState(false);

  return (
    <section
      id="hero"
      aria-labelledby="hero-celebrant-name"
      className="relative w-full overflow-hidden pt-[max(0.9rem,calc(env(safe-area-inset-top)+0.6rem))] pb-2"
    >
      <div className="flex w-full flex-col items-center text-center">
        <p className="px-4 text-[10px] sm:text-[12px] font-medium tracking-[0.4em] uppercase text-[#7B5849]">
          {brandTitle}
        </p>

        {/* Full-bleed edge-to-edge portrait frame with soft top & bottom feathered fades */}
        <div className="relative z-10 mt-1.5 w-full">
          {!imageFailed ? (
            <div
              style={{
                maskImage:
                  'linear-gradient(to bottom, transparent 0%, rgba(0, 0, 0, 0.72) 8%, black 18%, black 70%, rgba(0, 0, 0, 0.72) 85%, transparent 100%)',
                WebkitMaskImage:
                  'linear-gradient(to bottom, transparent 0%, rgba(0, 0, 0, 0.72) 8%, black 18%, black 70%, rgba(0, 0, 0, 0.72) 85%, transparent 100%)',
              }}
              className="relative aspect-[4/3] sm:aspect-[16/7] md:aspect-[21/9] max-h-[45dvh] w-full overflow-hidden"
            >
              <img
                src={portraitUrl}
                alt={portraitAlt}
                referrerPolicy="no-referrer"
                onError={() => setImageFailed(true)}
                className="h-full w-full object-cover object-[50%_18%]"
              />
            </div>
          ) : (
            <div className="flex aspect-[4/3] sm:aspect-[16/7] max-h-[45dvh] w-full flex-col items-center justify-center bg-[#F4ECE8] p-6 text-center">
              <p className="text-sm text-[#7B5849]">
                {firstName} {lastName}
              </p>
            </div>
          )}

          {/* Celebrant name lockup overlapping portrait lower edge */}
          <div className="relative z-20 mx-auto -mt-10 sm:-mt-12 flex w-full max-w-xl flex-col items-start px-6 text-left sm:px-8">
            <h1
              id="hero-celebrant-name"
              className="font-sans text-[2.5rem] sm:text-[3.25rem] font-extrabold leading-[0.88] tracking-[-0.03em] text-[#0D0D0D]"
            >
              {firstName}
            </h1>
            <span
              style={{
                fontFamily: "'Alex Brush', 'Cormorant Garamond', cursive",
              }}
              className="-mt-2.5 sm:-mt-3 -ml-1 -rotate-3 text-[2.1rem] sm:text-[2.75rem] font-normal leading-none text-[#8A614A]"
            >
              {lastName}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
