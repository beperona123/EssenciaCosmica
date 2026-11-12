import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Essência Cósmica',
    short_name: 'Essência Cósmica',
    description: 'Comércio ritualístico e simbólico & experiências com Tarot',
    start_url: '/',
    display: 'standalone',
    background_color: '#0D0B18',
    theme_color: '#0D0B18',
    icons: [
      {
        src: '/brand/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
      },
      {
        src: '/brand/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
      },
      {
        src: '/apple-icon.png',
        sizes: '180x180',
        type: 'image/png',
      },
    ],
  };
}
