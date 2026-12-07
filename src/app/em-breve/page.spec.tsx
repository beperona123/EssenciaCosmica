import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import ComingSoonPage from './page';

describe('ComingSoonPage', () => {
  it('renders brand logo, heading, and pt-BR copy on a high-contrast surface', () => {
    render(<ComingSoonPage />);

    const container = screen.getByTestId('coming-soon-container');
    expect(container).toBeInTheDocument();
    expect(container).toHaveClass('bg-surface-container', 'text-on-surface');
    expect(container).not.toHaveClass('bg-surface');

    expect(screen.queryByText('Portal em Preparação')).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: /essência cósmica/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /em breve/i })).toBeInTheDocument();
    expect(
      screen.getByText(/estamos alinhando as energias cósmicas e preparando nossos rituais botânicos/i),
    ).toBeInTheDocument();
  });
});
