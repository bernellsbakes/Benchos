'use client';

import React from 'react';

interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandMarkProps['size']>, string> = {
  sm: 'h-7 w-7 rounded-lg',
  md: 'h-9 w-9 rounded-lg',
  lg: 'h-11 w-11 rounded-xl',
};

export default function BrandMark({
  size = 'md',
  className = '',
}: BrandMarkProps) {
  return (
    <img
      src="/icon.svg"
      alt="FlourBench"
      className={`${SIZE_CLASSES[size]} shrink-0 object-cover ${className}`.trim()}
    />
  );
}