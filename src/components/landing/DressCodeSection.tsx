import type { DressCodeSwatch } from '../../types/invitation';

interface DressCodeSectionProps {
  title: string;
  paragraphs: string[];
  swatches: DressCodeSwatch[];
}

/**
 * Dress code section preserving the bold black heading, approved editorial
 * all-white dress guidance, and twin raised white/ivory pill swatches.
 */
export function DressCodeSection({
  title,
  paragraphs,
  swatches,
}: DressCodeSectionProps) {
  return (
    <section
      id="dress-code"
      aria-labelledby="dress-code-heading"
      className="mx-auto w-full max-w-xl px-6 py-6 sm:px-8"
    >
      <div className="text-left">
        <h2
          id="dress-code-heading"
          className="text-[1.45rem] sm:text-[1.7rem] font-bold tracking-tight text-[#0D0D0D]"
        >
          {title}
        </h2>

        <div className="mt-2.5 space-y-2.5">
          {paragraphs.map((paragraph, index) => (
            <p
              key={index}
              className="text-[15px] sm:text-base leading-relaxed text-[#2A2322]"
            >
              {paragraph}
            </p>
          ))}
        </div>

        <div className="mt-6 grid grid-cols-2 gap-4 sm:gap-6">
          {swatches.map((swatch) => (
            <div
              key={swatch.label}
              style={{ backgroundColor: swatch.hex }}
              className="flex h-12 sm:h-14 items-center justify-center rounded-full border border-[#7B5849]/10 shadow-[0_10px_26px_rgba(111,63,71,0.12)]"
            >
              <span className="text-[11px] font-medium tracking-[0.16em] uppercase text-[#7B5849]/85">
                {swatch.label}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
