import { CSSProperties } from 'react';

/**
 * The interviewer's face: a peach face inside reVISit's dashed orange loop.
 *
 * - idle: still.
 * - listening: the loop turns and the eyes blink.
 * - thinking: the eyes glance up, the mouth goes level and the loop drifts backward.
 * - speaking: the mouth opens and closes.
 *
 * Motion stops when the participant's system asks for reduced motion.
 * Below 48 px the loop and features are drawn heavier so the face still reads.
 */

export type AvatarState = 'idle' | 'listening' | 'thinking' | 'speaking';

const ORANGE = '#F05A31';
const PEACH = '#FFE6DA';
const INK = '#1f1f1f';

const STYLES = `
@keyframes rv-avatar-spin { to { transform: rotate(360deg); } }
@keyframes rv-avatar-blink { 0%, 93%, 100% { transform: scaleY(1); } 96% { transform: scaleY(.12); } }
@keyframes rv-avatar-talk { from { transform: scaleY(.3); } to { transform: scaleY(1); } }
@keyframes rv-avatar-dots { 0%, 100% { opacity: .25; } 50% { opacity: 1; } }
.rv-avatar-spin { animation: rv-avatar-spin 6s linear infinite; }
.rv-avatar-drift { animation: rv-avatar-spin 14s linear infinite reverse; }
.rv-avatar-blink { animation: rv-avatar-blink 4s infinite; }
.rv-avatar-talk { animation: rv-avatar-talk .35s ease-in-out infinite alternate; }
.rv-avatar-dots { animation: rv-avatar-dots 1.4s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) {
  .rv-avatar-spin, .rv-avatar-drift, .rv-avatar-blink, .rv-avatar-talk, .rv-avatar-dots { animation: none; }
}
`;

const LABELS: Record<AvatarState, string> = {
  idle: 'Interviewer',
  listening: 'Interviewer, listening',
  thinking: 'Interviewer, thinking',
  speaking: 'Interviewer, speaking',
};

// Arrowhead at the upper right of the loop, pointing clockwise.
function arrowPoints(small: boolean) {
  const theta = (-40 * Math.PI) / 180;
  const r = 40;
  const cx = 50 + r * Math.cos(theta);
  const cy = 50 + r * Math.sin(theta);
  const [tx, ty] = [-Math.sin(theta), Math.cos(theta)];
  const [nx, ny] = [Math.cos(theta), Math.sin(theta)];
  const s = small ? 11 : 9;
  const pts = [
    [cx + tx * s * 1.1, cy + ty * s * 1.1],
    [cx + nx * s * 0.85 - tx * s * 0.2, cy + ny * s * 0.85 - ty * s * 0.2],
    [cx - nx * s * 0.85 - tx * s * 0.2, cy - ny * s * 0.85 - ty * s * 0.2],
  ];
  return pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
}

const origin = (x: number, y: number): CSSProperties => ({ transformOrigin: `${x}px ${y}px` });

export function InterviewerAvatar({ state = 'idle', size = 40, decorative = false }: {
  state?: AvatarState;
  size?: number;
  /** Hide from screen readers when a nearby label already says the same thing. */
  decorative?: boolean;
}) {
  const small = size <= 48;
  const look = state === 'thinking' ? { x: 4, y: -5 } : { x: 0, y: 0 };
  const eyeW = small ? 4.6 : 3.6;
  const eyeH = small ? 10 : 9.5;
  const mouthW = (small ? 5.5 : 4.2) * 0.85;

  let mouth;
  if (state === 'speaking') {
    mouth = (
      <g className="rv-avatar-talk" style={origin(50, 61)}>
        <ellipse cx="50" cy="61" rx="5.5" ry="4.2" fill={INK} />
      </g>
    );
  } else if (state === 'thinking') {
    mouth = <path d="M44 63 L56 61" stroke={INK} strokeWidth={mouthW} strokeLinecap="round" fill="none" />;
  } else {
    mouth = <path d="M43 60 Q50 64 57 60" stroke={INK} strokeWidth={mouthW} strokeLinecap="round" fill="none" />;
  }

  let ringClass: string | undefined;
  if (state === 'listening') ringClass = 'rv-avatar-spin';
  else if (state === 'thinking') ringClass = 'rv-avatar-drift';

  return (
    <svg
      viewBox="-2 -4 104 106"
      width={size}
      height={size}
      style={{ flex: 'none', display: 'block' }}
      {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': LABELS[state] })}
    >
      <style>{STYLES}</style>
      <g className={ringClass} style={origin(50, 50)}>
        <circle
          cx="50"
          cy="50"
          r="40"
          fill="none"
          stroke={ORANGE}
          strokeWidth={small ? 8 : 6}
          strokeDasharray={small ? '13 7' : '9 5.5'}
          pathLength={100}
          transform="rotate(-30 50 50)"
        />
        <polygon points={arrowPoints(small)} fill={ORANGE} />
      </g>
      <circle cx="50" cy="50" r="31" fill={PEACH} />
      <g className={state === 'listening' ? 'rv-avatar-blink' : undefined} style={origin(50, 45)}>
        {[-1, 1].map((side) => (
          <rect
            key={side}
            x={50 + side * 12 + look.x - eyeW / 2}
            y={44 + look.y - eyeH / 2}
            width={eyeW}
            height={eyeH}
            rx={eyeW / 2}
            fill={INK}
          />
        ))}
      </g>
      {mouth}
      {state === 'thinking' && !small && (
        <g className="rv-avatar-dots">
          <circle cx="86" cy="12" r="4.5" fill={ORANGE} />
          <circle cx="95" cy="3" r="3" fill={ORANGE} />
        </g>
      )}
    </svg>
  );
}

export default InterviewerAvatar;
