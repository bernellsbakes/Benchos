import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'FlourBench — Artisan Bakery Operations',
    short_name: 'FlourBench',
    description:
      'Baker’s percentage scaling, DDT water temps, recipe costing, FDA labels, and daily bake-day planning.',
    start_url: '/bench',
    display: 'standalone',
    background_color: '#0c0a09',
    theme_color: '#f59e0b',
    icons: [
      {
        src: '/icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'any',
      },
    ],
  };
}