import React from 'react';
import clsx from 'clsx';

/** Five stars filled to `value` (0–5), fractional fill included. */
const Stars: React.FC<{ value: number; className?: string }> = ({ value, className }) => {
  const pct = Math.max(0, Math.min(100, (value / 5) * 100));
  return (
    <span
      className={clsx('relative inline-block leading-none tracking-wider', className)}
      role='img'
      aria-label={`${value.toFixed(1)} / 5`}
    >
      <span className='text-base-content/20'>★★★★★</span>
      <span
        className='absolute inset-0 overflow-hidden text-amber-500'
        style={{ width: `${pct}%` }}
      >
        ★★★★★
      </span>
    </span>
  );
};

export default Stars;
