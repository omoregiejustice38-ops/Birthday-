import { useEffect, useId, useState } from 'react';
import { useHapticPulse } from '../../hooks/useHapticPulse';
import { useLongPress } from '../../hooks/useLongPress';
import type { HapticPulseConfig, LongPressConfig } from '../../types/invitation';

interface LongPressButtonProps {
  config: LongPressConfig;
  hapticsConfig: HapticPulseConfig;
  textColor: string;
  borderColor: string;
  accentColor: string;
  prefersReducedMotion: boolean;
  disabled?: boolean;
  onComplete: () => void;
}

/**
 * Embossed brown wax seal long-press interaction centered on the opening canvas.
 * Matches the Forever Queen flyer brown palette with natural wax depth, texture,
 * engraved concentric borders, classical Latin outer lettering, handwritten
 * signature center ("Long Press"), and synchronized progress + haptic feedback.
 */
export function LongPressButton({
  config,
  hapticsConfig,
  textColor,
  borderColor,
  accentColor,
  prefersReducedMotion,
  disabled = false,
  onComplete,
}: LongPressButtonProps) {
  const [mountedVisible, setMountedVisible] = useState(prefersReducedMotion);
  const [pulseActive, setPulseActive] = useState(false);
  const [vibrationTestResult, setVibrationTestResult] = useState('');

  const instructionId = useId();
  const sealTextPathId = useId();
  const waxBodyGradId = useId();
  const waxWellGradId = useId();
  const waxSheenGradId = useId();
  const waxTextureFilterId = useId();
  const waxEdgeShadowId = useId();
  const waxClipPathId = useId();

  const {
    visualPulseCount,
    startPulses,
    updateProgress,
    completePulses,
    stopPulses,
  } = useHapticPulse(hapticsConfig);

  const { isPressing, isCompleted, progress, bindHandlers } = useLongPress({
    durationMs: config.holdDurationMs,
    disabled,
    onStart: () => {
      startPulses();
    },
    onProgress: (nextProgress) => {
      updateProgress(nextProgress);
    },
    onCancel: () => {
      stopPulses();
    },
    onComplete: () => {
      completePulses();
      onComplete();
    },
  });

  // Gentle fade-in once the sequence ends or is skipped
  useEffect(() => {
    if (prefersReducedMotion) {
      setMountedVisible(true);
      return;
    }
    const raf = window.requestAnimationFrame(() => {
      setMountedVisible(true);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [prefersReducedMotion]);

  // Synchronized visual-only tactile pulse for unsupported devices (including iOS Safari)
  useEffect(() => {
    if (!isPressing || visualPulseCount === 0) {
      setPulseActive(false);
      return;
    }

    setPulseActive(true);
    const timeout = window.setTimeout(() => {
      setPulseActive(false);
    }, 125);

    return () => window.clearTimeout(timeout);
  }, [isPressing, visualPulseCount]);

  // Circular progress ring geometry (viewBox 240x240)
  const progressRadius = 112;
  const circumference = 2 * Math.PI * progressRadius;
  const dashOffset = circumference * (1 - progress);

  // Subtle organic hand-stamped circular wax silhouette centered at (120, 120)
  const organicWaxPath =
    'M 120 20 C 145 19, 168 27, 187 44 C 204 59, 217 82, 218 109 C 220 137, 212 164, 193 185 C 175 204, 150 218, 121 219 C 93 220, 67 210, 47 191 C 29 173, 20 147, 21 120 C 21 92, 31 66, 50 47 C 69 29, 94 21, 120 20 Z';

  return (
    <div
      style={{
        opacity: mountedVisible ? 1 : 0,
        transitionProperty: 'opacity',
        transitionDuration: prefersReducedMotion ? '0ms' : '700ms',
        transitionTimingFunction: 'cubic-bezier(0.4, 0, 0.2, 1)',
      }}
      className="relative flex items-center justify-center select-none"
    >
      {/* Subtle visual-only pulse ring synchronized with haptic cadence */}
      <span
        aria-hidden="true"
        style={{
          borderColor: accentColor,
          opacity: isPressing
            ? pulseActive
              ? 0.48 + progress * 0.32
              : 0.14 + progress * 0.22
            : 0,
          transform:
            !prefersReducedMotion && isPressing && pulseActive
              ? `scale(${1.04 + progress * 0.06})`
              : 'scale(0.98)',
          transitionProperty: 'opacity, transform',
          transitionDuration: '140ms',
          transitionTimingFunction: 'ease-out',
        }}
        className="pointer-events-none absolute -inset-2 rounded-full border"
      />

      <button
        type="button"
        {...bindHandlers}
        disabled={disabled || isCompleted}
        aria-label="Long press the embossed brown wax seal for 2.5 seconds to open the invitation"
        aria-describedby={instructionId}
        aria-pressed={isPressing}
        style={{
          color: textColor,
          WebkitTouchCallout: 'none',
          WebkitUserSelect: 'none',
          transform:
            !prefersReducedMotion && isPressing ? 'scale(0.972)' : 'scale(1)',
          transitionProperty: 'transform',
          transitionDuration: '180ms',
          transitionTimingFunction: 'cubic-bezier(0.25, 0.1, 0.25, 1)',
        }}
        className="relative isolate flex h-[184px] w-[184px] sm:h-[212px] sm:w-[212px] items-center justify-center rounded-full touch-none select-none cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#C59645] disabled:cursor-default"
      >
        {/* Warm champagne glow rising around the seal rim during hold */}
        <span
          aria-hidden="true"
          style={{
            background: `radial-gradient(circle, rgba(214, 172, 92, 0.26) 35%, rgba(214, 172, 92, 0) 72%)`,
            opacity: isPressing || isCompleted ? 0.2 + progress * 0.8 : 0,
            transitionProperty: 'opacity',
            transitionDuration: isPressing ? '80ms' : '240ms',
          }}
          className="pointer-events-none -inset-4 absolute rounded-full"
        />

        {/* Embossed brown wax seal & synchronized circumference progress ring */}
        <svg
          aria-hidden="true"
          viewBox="0 0 240 240"
          className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
        >
          <defs>
            <clipPath id={waxClipPathId}>
              <path d={organicWaxPath} />
            </clipPath>

            {/* Ambient drop shadow beneath physical wax seal */}
            <filter
              id={waxEdgeShadowId}
              x="-20%"
              y="-20%"
              width="140%"
              height="140%"
            >
              <feDropShadow
                dx="0"
                dy="6"
                stdDeviation="6"
                floodColor="#2D1916"
                floodOpacity="0.34"
              />
              <feDropShadow
                dx="0"
                dy="2"
                stdDeviation="2"
                floodColor="#1F110F"
                floodOpacity="0.22"
              />
            </filter>

            {/* Natural subtle wax grain texture */}
            <filter
              id={waxTextureFilterId}
              x="0%"
              y="0%"
              width="100%"
              height="100%"
            >
              <feTurbulence
                type="fractalNoise"
                baseFrequency="0.72"
                numOctaves="3"
                seed="11"
                result="noise"
              />
              <feColorMatrix
                type="matrix"
                values="
                  0.35 0 0 0 0.18
                  0 0.25 0 0 0.11
                  0 0 0.22 0 0.10
                  0 0 0 0.14 0"
              />
            </filter>

            {/* Rich flyer-inspired brown wax body gradient */}
            <radialGradient id={waxBodyGradId} cx="36%" cy="32%" r="72%">
              <stop offset="0%" stopColor="#8E6454" />
              <stop offset="32%" stopColor="#754A42" />
              <stop offset="68%" stopColor="#5D3631" />
              <stop offset="90%" stopColor="#462622" />
              <stop offset="100%" stopColor="#351B18" />
            </radialGradient>

            {/* Recessed inner stamp well depth */}
            <radialGradient id={waxWellGradId} cx="62%" cy="64%" r="70%">
              <stop offset="0%" stopColor="#6B423B" />
              <stop offset="58%" stopColor="#58332E" />
              <stop offset="100%" stopColor="#3E201C" />
            </radialGradient>

            {/* Satin top-left wax sheen */}
            <radialGradient id={waxSheenGradId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FFF0E0" stopOpacity="0.18" />
              <stop offset="60%" stopColor="#E6C3A8" stopOpacity="0.06" />
              <stop offset="100%" stopColor="#E6C3A8" stopOpacity="0" />
            </radialGradient>

            {/* Circular path for classical outer ring lettering */}
            <path
              id={sealTextPathId}
              d="M 120, 195 A 75,75 0 1,1 120.1,195"
            />
          </defs>

          {/* Subtle circumference track */}
          <circle
            cx="120"
            cy="120"
            r={progressRadius}
            fill="none"
            stroke={borderColor}
            strokeWidth="1.2"
          />

          {/* Smooth clockwise progress ring around the seal circumference */}
          <circle
            cx="120"
            cy="120"
            r={progressRadius}
            fill="none"
            stroke={accentColor}
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            transform="rotate(-90 120 120)"
            style={{
              opacity: isPressing || isCompleted ? 1 : 0,
              transitionProperty: isPressing ? 'none' : 'opacity',
              transitionDuration: '180ms',
            }}
          />

          {/* Base hand-pressed wax disc with natural drop shadow */}
          <path
            d={organicWaxPath}
            fill={`url(#${waxBodyGradId})`}
            filter={`url(#${waxEdgeShadowId})`}
          />

          {/* Clipped tactile layers inside the wax perimeter */}
          <g clipPath={`url(#${waxClipPathId})`}>
            {/* Subtle wax micro-texture */}
            <rect
              x="16"
              y="16"
              width="208"
              height="208"
              filter={`url(#${waxTextureFilterId})`}
            />

            {/* Raised outer wax lip catchlight and inner edge shadow */}
            <path
              d={organicWaxPath}
              fill="none"
              stroke="#C9A28C"
              strokeOpacity="0.34"
              strokeWidth="3.2"
              transform="translate(1.2, 1.4)"
            />
            <path
              d={organicWaxPath}
              fill="none"
              stroke="#24110E"
              strokeOpacity="0.52"
              strokeWidth="4"
              transform="translate(-1.2, -1.4)"
            />

            {/* Outer raised & engraved concentric borders */}
            <circle
              cx="120"
              cy="120"
              r="90"
              fill="none"
              stroke="#281310"
              strokeOpacity="0.62"
              strokeWidth="2"
            />
            <circle
              cx="120"
              cy="120"
              r="88.8"
              fill="none"
              stroke="#CFA78E"
              strokeOpacity="0.34"
              strokeWidth="1.1"
            />
            <circle
              cx="120"
              cy="120"
              r="85"
              fill="none"
              stroke="#2D1613"
              strokeOpacity="0.44"
              strokeWidth="0.9"
            />

            {/* Recessed inner stamp well */}
            <circle
              cx="120"
              cy="120"
              r="60.5"
              fill={`url(#${waxWellGradId})`}
            />

            {/* Engraved inner well rim shadow (top-left) & catchlight (bottom-right) */}
            <circle
              cx="120"
              cy="120"
              r="60.5"
              fill="none"
              stroke="#22100E"
              strokeOpacity="0.7"
              strokeWidth="2.2"
            />
            <circle
              cx="120.7"
              cy="120.9"
              r="60.5"
              fill="none"
              stroke="#D2AC93"
              strokeOpacity="0.32"
              strokeWidth="1"
            />
            <circle
              cx="120"
              cy="120"
              r="55.5"
              fill="none"
              stroke="#2A1411"
              strokeOpacity="0.45"
              strokeWidth="0.8"
            />
            <circle
              cx="120.5"
              cy="120.6"
              r="55.2"
              fill="none"
              stroke="#DFBFA8"
              strokeOpacity="0.22"
              strokeWidth="0.6"
            />

            {/* Classical Greek-inspired embossed outer lettering (shadow + relief) */}
            <text
              fill="#23100D"
              fillOpacity="0.72"
              transform="translate(0.7, 0.9)"
              style={{
                fontFamily: "'Cinzel', Georgia, serif",
                fontSize: '9.4px',
                fontWeight: 600,
                letterSpacing: '2.5px',
              }}
            >
              <textPath
                href={`#${sealTextPathId}`}
                startOffset="50%"
                textAnchor="middle"
              >
                {config.sealInscription}
              </textPath>
            </text>
            <text
              fill={textColor}
              fillOpacity="0.9"
              style={{
                fontFamily: "'Cinzel', Georgia, serif",
                fontSize: '9.4px',
                fontWeight: 600,
                letterSpacing: '2.5px',
              }}
            >
              <textPath
                href={`#${sealTextPathId}`}
                startOffset="50%"
                textAnchor="middle"
              >
                {config.sealInscription}
              </textPath>
            </text>

            {/* Soft satin top-left wax surface highlight */}
            <ellipse
              cx="94"
              cy="84"
              rx="52"
              ry="30"
              transform="rotate(-28 94 84)"
              fill={`url(#${waxSheenGradId})`}
            />
          </g>
        </svg>

        {/* Classical upright editorial serif center wordmark matching the opening typography */}
        <span
          style={{
            color: isPressing ? '#FFFFFF' : textColor,
            textShadow:
              '0 1.5px 4px rgba(20, 9, 7, 0.92), 0 1px 1.5px rgba(20, 9, 7, 0.85)',
          }}
          className="relative z-10 flex flex-col items-center justify-center text-center font-serif text-[23px] sm:text-[26px] font-semibold leading-[1.06] tracking-[0.03em] select-none transition-colors duration-150"
        >
          {config.label.split(' ').map((word, idx) => (
            <span key={`${word}-${idx}`}>{word}</span>
          ))}
        </span>
      </button>

      <div className="mt-3 flex flex-col items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            if (
              typeof navigator === 'undefined' ||
              typeof navigator.vibrate !== 'function'
            ) {
              setVibrationTestResult('Vibration API unavailable in this browser.');
              return;
            }

            if (typeof window !== 'undefined' && !window.isSecureContext) {
              setVibrationTestResult('Not a secure context. Vibration may be blocked.');
              return;
            }

            try {
              const accepted = navigator.vibrate(80);
              setVibrationTestResult(
                accepted
                  ? 'Browser accepted the 80 ms vibration request.'
                  : 'Browser rejected the vibration request.'
              );
            } catch {
              setVibrationTestResult('Vibration request threw an error or was blocked.');
            }
          }}
          className="rounded-full border border-[#7B5849]/35 px-3 py-1.5 text-[10px] tracking-[0.12em] uppercase text-[#7B5849] active:scale-95"
        >
          Test vibration
        </button>
        <p aria-live="polite" className="max-w-[240px] text-center text-[10px] leading-snug text-[#7B5849]/80">
          {vibrationTestResult || 'Diagnostic only · tap to test device vibration'}
        </p>
      </div>

      <span id={instructionId} className="sr-only">
        Press and hold the embossed brown wax seal continuously for 2.5 seconds
        to open the invitation.
      </span>
    </div>
  );
}
