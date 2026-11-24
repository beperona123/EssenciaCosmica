import React from 'react';
import { render } from '@testing-library/react';

jest.mock('@/reusable/layout/PublicHeader', () => ({ PublicHeader: () => null }));

import PrivacyPage from './privacidade/page';
import TermsPage from './termos/page';
import ReturnsPage from './trocas-e-envio/page';

// fix-legal-contact-email: only lojaessenciacosmica.com.br belongs to the store.
const CONTACT = 'contato@lojaessenciacosmica.com.br';

const pages: Array<[string, () => React.ReactElement, number]> = [
  ['/privacidade', () => <PrivacyPage />, 1],
  ['/termos', () => <TermsPage />, 1],
  ['/trocas-e-envio', () => <ReturnsPage />, 2],
];

describe('legal pages contact address', () => {
  it.each(pages)('%s shows and links the store contact address', (_route, element, expected) => {
    const { container } = render(element());
    const links = Array.from(container.querySelectorAll<HTMLAnchorElement>('a[href^="mailto:"]'));
    expect(links).toHaveLength(expected);
    for (const link of links) {
      expect(link.getAttribute('href')).toBe(`mailto:${CONTACT}`);
      expect(link.textContent).toBe(CONTACT);
    }
  });
});
