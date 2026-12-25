/* oxlint-disable shadcn/no-raw-colors, shadcn/no-unknown-classes -- A fixed illustration with its own stylesheet. */
import { useId } from "react";
import "./mate.css";

/**
 * The steaming mate shared by yerba features. Its colors stay the same in light and dark themes;
 * the steam strokes take the surrounding text color.
 */
export function MateIcon({
  className,
  steamStrokeWidth = 3.5,
  steamOpacity = 0.55,
}: {
  readonly className?: string;
  readonly steamStrokeWidth?: number;
  readonly steamOpacity?: number;
}) {
  const clipId = `mate-clip-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true" focusable="false">
      <defs>
        <clipPath id={clipId}>
          <ellipse cx="27" cy="42" rx="23" ry="19" />
        </clipPath>
      </defs>
      <g
        fill="#231710"
        stroke="#231710"
        strokeWidth="3"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <ellipse cx="27" cy="42" rx="23" ry="19" />
        <ellipse cx="27" cy="26" rx="18" ry="5.5" />
        <path d="M34 26 50 7h8" fill="none" strokeWidth="10" />
      </g>
      <ellipse cx="27" cy="42" rx="23" ry="19" fill="#B4692F" />
      <ellipse cx="27" cy="60" rx="26" ry="11" fill="#94511F" clipPath={`url(#${clipId})`} />
      <ellipse cx="27" cy="26" rx="18" ry="5.5" fill="#DCE4EC" />
      <ellipse cx="27" cy="26" rx="13.5" ry="3.4" fill="#5E8C31" />
      <path
        d="M34 26 50 7h8"
        fill="none"
        stroke="#DCE4EC"
        strokeWidth="6"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <g
        className="yerba-mate-steam"
        fill="none"
        stroke="currentColor"
        strokeOpacity={steamOpacity}
        strokeWidth={steamStrokeWidth}
        strokeLinecap="round"
      >
        <path d="M14 16c-4-3 4-5 0-8" />
        <path d="M25 14c-4-3 4-5 0-8" />
      </g>
    </svg>
  );
}
