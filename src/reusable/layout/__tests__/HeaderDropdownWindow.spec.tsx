import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { HeaderDropdownWindow } from '../HeaderDropdownWindow';
import { useCartStore } from '@/store/useCartStore';
import { DeferredCartDrawer } from '@/features/checkout/components/DeferredCartDrawer';

// perf-home-startup-js: the cart drawer's code loads after the page load; load it once up front so
// every test sees the open cart as soon as it renders.
beforeAll(() => DeferredCartDrawer.preload());

// Mocks
jest.mock('@/store/useCartStore', () => ({
  useCartStore: jest.fn(),
}));

jest.mock('@/features/auth/providers/AuthProvider', () => ({
  useAuth: () => ({ isAuthenticated: true, logout: jest.fn() }),
}));

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock('@/reusable/ui/TransitionLink', () => ({
  TransitionLink: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>
}));

describe('HeaderDropdownWindow Layout Tests', () => {
  it('should wrap a long product name inside the fixed-width cart panel instead of widening it', () => {
    // Configura o mock do carrinho com um nome longo
    (useCartStore as unknown as jest.Mock).mockReturnValue({
      items: [
        {
          productId: 'p1',
          name: 'Produto de Nome Extremamente Longo Para Testar o Layout do Card e Forçar Expansão',
          category: 'Categoria Teste',
          price: 100,
          quantity: 1,
          image: '/test.jpg'
        }
      ]
    });

    render(<HeaderDropdownWindow activeMenu="cart" onClose={jest.fn()} />);

    // Valida o elemento que que contém o nome longo
    const productName = screen.getByText('Produto de Nome Extremamente Longo Para Testar o Layout do Card e Forçar Expansão');
    
    // O painel do carrinho tem largura fixa (440px no desktop, tela cheia no mobile): nomes longos
    // quebram linha dentro dele, sem line-clamp que esconda o nome e sem nowrap que estoure a largura.
    expect(productName).toHaveClass('break-words');
    expect(productName).not.toHaveClass('whitespace-nowrap');
    expect(productName).not.toHaveClass('line-clamp-1');
  });

  it('should apply shrink-0 to product image to prevent compression next to a long name', () => {
    (useCartStore as unknown as jest.Mock).mockReturnValue({
      items: [
        {
          productId: 'p2',
          name: 'Produto Teste Imagem',
          category: 'Categoria',
          price: 150,
          quantity: 2,
          image: '/test-img.jpg'
        }
      ]
    });

    render(<HeaderDropdownWindow activeMenu="cart" onClose={jest.fn()} />);

    const productImage = screen.getByAltText('Produto Teste Imagem');
    expect(productImage).toHaveClass('shrink-0');
  });
});
