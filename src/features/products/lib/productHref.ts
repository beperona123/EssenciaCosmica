// slug é opcional para suportar itens legados no carrinho salvos antes dos slugs (src/proxy.ts redireciona id -> slug)
export function productHref(product: { slug?: string | null; id: string }): string {
  return `/produtos/${product.slug || product.id}`;
}
