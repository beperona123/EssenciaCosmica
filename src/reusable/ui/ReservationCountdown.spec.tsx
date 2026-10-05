import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { ReservationCountdown, formatMmSs } from './ReservationCountdown';

describe('formatMmSs', () => {
  it.each([
    [0, '00:00'],
    [5, '00:05'],
    [65, '01:05'],
    [125, '02:05'],
    [900, '15:00'],
    [-3, '00:00'],
  ])('formats %s seconds as %s', (input, expected) => {
    expect(formatMmSs(input)).toBe(expected);
  });
});

describe('ReservationCountdown', () => {
  it('renders nothing when there are no holds (secondsLeft null)', () => {
    const { container } = render(<ReservationCountdown secondsLeft={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows a mm:ss countdown when a hold is live', () => {
    render(<ReservationCountdown secondsLeft={125} />);
    expect(screen.getByTestId('reservation-countdown')).toHaveTextContent('Seus itens estão reservados por 02:05');
  });

  it('shows 00:00 at the zero state rather than disappearing', () => {
    render(<ReservationCountdown secondsLeft={0} />);
    expect(screen.getByTestId('reservation-countdown')).toHaveTextContent('00:00');
  });

  it('accepts a custom label', () => {
    render(<ReservationCountdown secondsLeft={30} label="Carrinho reservado" />);
    expect(screen.getByTestId('reservation-countdown')).toHaveTextContent('Carrinho reservado 00:30');
  });
});
