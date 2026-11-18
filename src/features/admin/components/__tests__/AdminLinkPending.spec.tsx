import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { AdminLinkPending } from '../AdminLinkPending';

const mockUseLinkStatus = jest.fn();
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
  useLinkStatus: () => mockUseLinkStatus(),
}));

// admin-layout-legibility AD2: a client page behind a slow RSC request never mounts a
// route-level loading.tsx, so the link itself must show that the navigation is under way.
describe('AdminLinkPending', () => {
  it('announces a loading status while the link navigation is pending', () => {
    mockUseLinkStatus.mockReturnValue({ pending: true });
    render(<AdminLinkPending />);
    expect(screen.getByRole('status')).toHaveTextContent('Carregando…');
  });

  it('renders nothing once the navigation settled', () => {
    mockUseLinkStatus.mockReturnValue({ pending: false });
    const { container } = render(<AdminLinkPending />);
    expect(container).toBeEmptyDOMElement();
  });
});
