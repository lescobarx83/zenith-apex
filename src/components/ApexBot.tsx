import { useId } from "react";
import type { InferenceState, MascotStyle } from "../types/ipc";

interface ApexBotProps {
  inferenceState: InferenceState;
  mascotStyle?: MascotStyle;
  hovered?: boolean;
  size?: number;
}

export function ApexBot({
  inferenceState,
  mascotStyle = "bot",
  hovered = false,
  size = 22,
}: ApexBotProps) {
  const uid = useId().replace(/:/g, "");
  const visorGradId = `apex-visor-${uid}`;
  const eyeGradId = `apex-eye-${uid}`;
  const shellGradId = `apex-shell-${uid}`;

  const stateClass =
    inferenceState === "thinking"
      ? "apex-bot--thinking"
      : inferenceState === "error"
        ? "apex-bot--error"
        : hovered
          ? "apex-bot--hovered"
          : "apex-bot--idle";

  const primaryEyeColor =
    inferenceState === "error"
      ? "#f87171"
      : inferenceState === "thinking"
        ? "#a78bfa"
        : "#34d399";
  const secondaryEyeColor =
    inferenceState === "error"
      ? "#fb7185"
      : inferenceState === "thinking"
        ? "#60a5fa"
        : "#38bdf8";

  if (mascotStyle === "orb") {
    return (
      <svg
        className={`apex-bot apex-orb ${stateClass}`}
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={shellGradId} cx="35%" cy="30%" r="70%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.9" />
            <stop offset="45%" stopColor={primaryEyeColor} />
            <stop offset="100%" stopColor="#312e81" />
          </radialGradient>
          <linearGradient id={eyeGradId} x1="4" y1="12" x2="28" y2="20" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={primaryEyeColor} />
            <stop offset="100%" stopColor={secondaryEyeColor} />
          </linearGradient>
        </defs>
        <ellipse
          className="apex-orb__ring"
          cx="16"
          cy="16"
          rx="12.5"
          ry="5.2"
          transform="rotate(-24 16 16)"
          stroke={`url(#${eyeGradId})`}
          strokeWidth="1.5"
          strokeOpacity="0.85"
        />
        <circle
          className="apex-orb__core"
          cx="16"
          cy="16"
          r="7.4"
          fill={`url(#${shellGradId})`}
          stroke="rgba(255,255,255,0.28)"
          strokeWidth="0.8"
        />
      </svg>
    );
  }

  if (mascotStyle === "ghost") {
    return (
      <svg
        className={`apex-bot apex-ghost ${stateClass}`}
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={shellGradId} x1="6" y1="4" x2="26" y2="29" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#31364c" />
            <stop offset="100%" stopColor="#141724" />
          </linearGradient>
          <linearGradient id={eyeGradId} x1="10" y1="13" x2="22" y2="19" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={primaryEyeColor} />
            <stop offset="100%" stopColor={secondaryEyeColor} />
          </linearGradient>
        </defs>
        <g className="apex-ghost__body">
          <path
            d="M7 15.5C7 9.98 11.03 5.5 16 5.5C20.97 5.5 25 9.98 25 15.5V26.2L21.8 23.8L18.9 26.4L16 23.8L13.1 26.4L10.2 23.8L7 26.2V15.5Z"
            fill={`url(#${shellGradId})`}
            stroke="rgba(255,255,255,0.24)"
            strokeWidth="1.1"
            strokeLinejoin="round"
          />
          {inferenceState === "error" ? (
            <g stroke={`url(#${eyeGradId})`} strokeWidth="1.8" strokeLinecap="round">
              <path d="M11 13.8 L13.4 16.2 M13.4 13.8 L11 16.2" />
              <path d="M18.6 13.8 L21 16.2 M21 13.8 L18.6 16.2" />
            </g>
          ) : hovered && inferenceState === "idle" ? (
            <g stroke={`url(#${eyeGradId})`} strokeWidth="2" strokeLinecap="round">
              <path d="M10.6 15.8 Q12.2 13.4 13.8 15.8" />
              <path d="M18.2 15.8 Q19.8 13.4 21.4 15.8" />
            </g>
          ) : (
            <g className="apex-bot__eyes">
              <ellipse
                className="apex-bot__eye"
                cx="12.3"
                cy="15.2"
                rx="1.7"
                ry="2.5"
                fill={`url(#${eyeGradId})`}
              />
              <ellipse
                className="apex-bot__eye"
                cx="19.7"
                cy="15.2"
                rx="1.7"
                ry="2.5"
                fill={`url(#${eyeGradId})`}
              />
            </g>
          )}
        </g>
      </svg>
    );
  }

  if (mascotStyle === "cat") {
    return (
      <svg
        className={`apex-bot apex-neko ${stateClass}`}
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={shellGradId} x1="4" y1="6" x2="28" y2="28" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#2b3044" />
            <stop offset="100%" stopColor="#12141e" />
          </linearGradient>
          <linearGradient id={eyeGradId} x1="9" y1="14" x2="23" y2="21" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={primaryEyeColor} />
            <stop offset="100%" stopColor={secondaryEyeColor} />
          </linearGradient>
        </defs>

        {/* Ears */}
        <path
          className="apex-neko__ear-left"
          d="M6.5 14 L5.5 5.8 L12.5 9.8 Z"
          fill={`url(#${shellGradId})`}
          stroke="rgba(255,255,255,0.22)"
          strokeWidth="1"
          strokeLinejoin="round"
        />
        <path
          className="apex-neko__ear-right"
          d="M25.5 14 L26.5 5.8 L19.5 9.8 Z"
          fill={`url(#${shellGradId})`}
          stroke="rgba(255,255,255,0.22)"
          strokeWidth="1"
          strokeLinejoin="round"
        />

        {/* Head */}
        <rect
          x="5"
          y="9.2"
          width="22"
          height="18"
          rx="8.5"
          fill={`url(#${shellGradId})`}
          stroke="rgba(255,255,255,0.22)"
          strokeWidth="1"
        />

        {/* Whiskers */}
        <g stroke="rgba(255,255,255,0.24)" strokeWidth="1" strokeLinecap="round">
          <path d="M3 18.2 L6.6 18.8" />
          <path d="M3 20.6 L6.6 20.4" />
          <path d="M29 18.2 L25.4 18.8" />
          <path d="M29 20.6 L25.4 20.4" />
        </g>

        {/* Eyes */}
        {inferenceState === "error" ? (
          <g stroke={`url(#${eyeGradId})`} strokeWidth="1.8" strokeLinecap="round">
            <path d="M10.5 15.8 L13.1 18.4 M13.1 15.8 L10.5 18.4" />
            <path d="M18.9 15.8 L21.5 18.4 M21.5 15.8 L18.9 18.4" />
          </g>
        ) : hovered && inferenceState === "idle" ? (
          <g stroke={`url(#${eyeGradId})`} strokeWidth="2" strokeLinecap="round">
            <path d="M10.2 18 Q12 15.2 13.8 18" />
            <path d="M18.2 18 Q20 15.2 21.8 18" />
          </g>
        ) : (
          <g className="apex-bot__eyes">
            <rect
              className="apex-bot__eye"
              x="10.4"
              y="15"
              width="3"
              height="4.4"
              rx="1.5"
              fill={`url(#${eyeGradId})`}
            />
            <rect
              className="apex-bot__eye"
              x="18.6"
              y="15"
              width="3"
              height="4.4"
              rx="1.5"
              fill={`url(#${eyeGradId})`}
            />
          </g>
        )}

        {/* Little nose */}
        <path
          d="M15.1 20.6 L16.9 20.6 L16 21.8 Z"
          fill={`url(#${eyeGradId})`}
        />
      </svg>
    );
  }

  return (
    <svg
      className={`apex-bot ${stateClass}`}
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={shellGradId} x1="4" y1="7" x2="28" y2="29" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#272b3b" />
          <stop offset="100%" stopColor="#12141d" />
        </linearGradient>
        <linearGradient id={visorGradId} x1="7" y1="12" x2="25" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#090b12" />
          <stop offset="100%" stopColor="#040509" />
        </linearGradient>
        <linearGradient id={eyeGradId} x1="9" y1="15" x2="23" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={primaryEyeColor} />
          <stop offset="100%" stopColor={secondaryEyeColor} />
        </linearGradient>
      </defs>

      {/* Antenna stem & glowing orb */}
      <line
        x1="16"
        y1="8"
        x2="16"
        y2="4.5"
        stroke="rgba(255,255,255,0.38)"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <circle
        className="apex-bot__antenna"
        cx="16"
        cy="3.4"
        r="2.1"
        fill={`url(#${eyeGradId})`}
      />

      {/* Side ear pods */}
      <rect x="2.2" y="14.5" width="2.4" height="6.5" rx="1.2" fill="rgba(255,255,255,0.22)" />
      <rect x="27.4" y="14.5" width="2.4" height="6.5" rx="1.2" fill="rgba(255,255,255,0.22)" />

      {/* Head shell */}
      <rect
        x="4.5"
        y="8"
        width="23"
        height="19.5"
        rx="7.5"
        fill={`url(#${shellGradId})`}
        stroke="rgba(255,255,255,0.2)"
        strokeWidth="1"
      />

      {/* Obsidian visor */}
      <rect
        x="7.2"
        y="11.5"
        width="17.6"
        height="11.5"
        rx="4.6"
        fill={`url(#${visorGradId})`}
        stroke="rgba(255,255,255,0.08)"
        strokeWidth="0.75"
      />

      {/* Expressive LED Eyes */}
      {inferenceState === "error" ? (
        <g stroke={`url(#${eyeGradId})`} strokeWidth="1.8" strokeLinecap="round">
          <path d="M10.5 15.6 L13.2 18.4 M13.2 15.6 L10.5 18.4" />
          <path d="M18.8 15.6 L21.5 18.4 M21.5 15.6 L18.8 18.4" />
        </g>
      ) : hovered && inferenceState === "idle" ? (
        <g
          stroke={`url(#${eyeGradId})`}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M10.2 18.1 Q12 15.3 13.8 18.1" />
          <path d="M18.2 18.1 Q20 15.3 21.8 18.1" />
        </g>
      ) : (
        <g className="apex-bot__eyes">
          <rect
            className="apex-bot__eye"
            x="10.4"
            y="15.1"
            width="3.2"
            height="4.4"
            rx="1.6"
            fill={`url(#${eyeGradId})`}
          />
          <rect
            className="apex-bot__eye"
            x="18.4"
            y="15.1"
            width="3.2"
            height="4.4"
            rx="1.6"
            fill={`url(#${eyeGradId})`}
          />
        </g>
      )}
    </svg>
  );
}
