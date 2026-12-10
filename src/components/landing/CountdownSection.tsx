import { useEffect, useState } from 'react';

interface CountdownSectionProps {
  eventDateIso: string;
}

interface CountdownParts {
  days: number;
  hours: number;
  mins: number;
  secs: number;
  hasArrived: boolean;
}

function computeRemaining(targetMs: number): CountdownParts {
  const diff = targetMs - Date.now();
  if (diff <= 0) {
    return { days: 0, hours: 0, mins: 0, secs: 0, hasArrived: true };
  }

  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;

  return { days, hours, mins, secs, hasArrived: false };
}

function padTwo(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Live event countdown matching the flyer's burgundy-plum bar with
 * hairline dividers and tabular numerals.
 */
export function CountdownSection({ eventDateIso }: CountdownSectionProps) {
  const targetMs = new Date(eventDateIso).getTime();
  const [remaining, setRemaining] = useState<CountdownParts>(() =>
    computeRemaining(targetMs)
  );

  useEffect(() => {
    setRemaining(computeRemaining(targetMs));
    const intervalId = window.setInterval(() => {
      setRemaining(computeRemaining(targetMs));
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [targetMs]);

  const units = [
    { key: 'days', label: 'Days', value: String(remaining.days) },
    { key: 'hours', label: 'Hours', value: padTwo(remaining.hours) },
    { key: 'mins', label: 'Mins', value: padTwo(remaining.mins) },
    { key: 'secs', label: 'Secs', value: padTwo(remaining.secs) },
  ] as const;

  return (
    <section
      id="countdown"
      aria-label="Event countdown"
      className="mx-auto w-full max-w-xl px-5 py-3 sm:px-8"
    >
      <div className="rounded-2xl bg-[#6F3F47] px-3 py-5 text-white shadow-[0_10px_28px_rgba(111,63,71,0.18)] sm:px-6 sm:py-6">
        {remaining.hasArrived ? (
          <p className="py-2 text-center font-serif text-xl sm:text-2xl tracking-wide text-white">
            Today we celebrate seventy radiant years.
          </p>
        ) : (
          <div className="grid grid-cols-4 divide-x divide-white/30 text-center">
            {units.map((unit) => (
              <div key={unit.key} className="px-1.5 sm:px-3">
                <div className="text-[1.75rem] sm:text-[2.15rem] font-bold leading-none tabular-nums tracking-tight">
                  {unit.value}
                </div>
                <div className="mt-1.5 text-xs sm:text-[13px] font-normal tracking-wide text-white/90">
                  {unit.label}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
