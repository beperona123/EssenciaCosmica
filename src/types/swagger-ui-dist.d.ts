declare module 'swagger-ui-dist/swagger-ui-bundle' {
  interface SwaggerUIConfig {
    domNode: HTMLElement;
    url: string;
    deepLinking?: boolean;
    docExpansion?: 'list' | 'full' | 'none';
    defaultModelsExpandDepth?: number;
    persistAuthorization?: boolean;
  }

  function SwaggerUIBundle(config: SwaggerUIConfig): unknown;

  export default SwaggerUIBundle;
}
