import React from 'react';

export const BrandMark: React.FC<{ size?: number }> = ({ size = 36 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    className="shrink-0"
  >
    <rect width="64" height="64" rx="14" fill="#FACC15" />
    <circle cx="32" cy="32" r="19" stroke="#111111" strokeWidth="4.5" />
    <circle cx="32" cy="32" r="5" fill="#111111" />
    <path
      d="M32 13V24M32 40V51M13 32H24M40 32H51M18.5 18.5L26 26M38 38L45.5 45.5M45.5 18.5L38 26M26 38L18.5 45.5"
      stroke="#111111"
      strokeWidth="3"
      strokeLinecap="round"
    />
  </svg>
);

export const VegIndicator: React.FC<{ type: 'veg' | 'non_veg' | 'egg' }> = ({ type }) => {
  const color = type === 'veg' ? '#22C55E' : type === 'egg' ? '#FACC15' : '#EF4444';
  const label = type === 'veg' ? 'Veg' : type === 'egg' ? 'Egg' : 'Non-Veg';
  return (
    <span
      title={label}
      aria-label={label}
      className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border"
      style={{ borderColor: color }}
    >
      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
    </span>
  );
};
