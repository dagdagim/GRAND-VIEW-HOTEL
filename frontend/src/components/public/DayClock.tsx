import React from 'react';

const around = (hour: number, far: number) => {
  const angle = (hour * Math.PI) / 6;
  return { x: 100 + Math.sin(angle) * far, y: 100 - Math.cos(angle) * far };
};

/**
 * One clock, told in both ways: the outer numbers are the international hours, the inner ones the Ethiopian hours.
 * The hands run through all the time in between, and the dial turns dark when the sun is down.
 */
export const DayClock: React.FC<{ hour: number; minute: number; className?: string }> = ({ hour, minute, className = '' }) => {
  const night = hour >= 18 || hour < 6;
  const minutes = hour * 60 + minute;
  const hand = (degrees: number): React.CSSProperties => ({
    transform: `rotate(${degrees}deg)`,
    transformOrigin: '100px 100px',
    transition: 'transform 1000ms cubic-bezier(.6,0,.2,1)'
  });
  return (
    <svg viewBox="0 0 200 200" aria-hidden className={`transition-colors duration-1000 ${night ? 'text-white' : 'text-ink'} ${className}`}>
      <circle cx="100" cy="100" r="99" className={`transition-[fill] duration-1000 ${night ? 'fill-pine-dark' : 'fill-white'}`} />
      <circle cx="100" cy="100" r="63" className={`transition-[fill] duration-1000 ${night ? 'fill-pine' : 'fill-mist'}`} />
      <g fill="currentColor" textAnchor="middle" dominantBaseline="central" className="font-body">
        {Array.from({ length: 12 }, (_, i) => i + 1).map((number) => (
          <React.Fragment key={number}>
            <text {...around(number, 81)} fontSize="15">
              {number}
            </text>
            <text {...around(number, 50)} fontSize="13" opacity="0.85">
              {(number + 6) % 12 || 12}
            </text>
          </React.Fragment>
        ))}
      </g>
      <g stroke="currentColor" strokeLinecap="round">
        <line x1="100" y1="100" x2="100" y2="64" strokeWidth="5" style={hand(minutes / 2)} />
        <line x1="100" y1="100" x2="100" y2="30" strokeWidth="2.5" style={hand(minutes * 6)} />
      </g>
      <circle cx="100" cy="100" r="6" fill="#e8b454" />
    </svg>
  );
};
