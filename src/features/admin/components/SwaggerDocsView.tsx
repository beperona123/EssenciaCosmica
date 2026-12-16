'use client';

import { useEffect, useRef } from 'react';
import 'swagger-ui-dist/swagger-ui.css';

interface SwaggerDocsViewProps {
  readonly specUrl?: string;
}

/**
 * Mounts the classic Swagger UI bundle locally (no external CDN, React 19 / Next.js 16 safe).
 */
export function SwaggerDocsView({ specUrl = '/api/openapi.json' }: SwaggerDocsViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    let cancelled = false;

    void import('swagger-ui-dist/swagger-ui-bundle').then(({ default: SwaggerUIBundle }) => {
      if (cancelled || !containerRef.current) return;
      SwaggerUIBundle({
        domNode: containerRef.current,
        url: specUrl,
        deepLinking: true,
        docExpansion: 'list',
        defaultModelsExpandDepth: 1,
        persistAuthorization: true,
      });
    });

    return () => {
      cancelled = true;
      node.replaceChildren();
    };
  }, [specUrl]);

  return (
    <div
      ref={containerRef}
      data-testid="swagger-ui-container"
      className="swagger-ui-wrapper rounded-lg border border-umber/20 bg-card p-4 text-foreground"
    />
  );
}
