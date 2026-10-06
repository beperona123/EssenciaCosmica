import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { ReservationRing, RING_CIRCUMFERENCE } from './ReservationRing';

function arcOffset(): number {
  const arc = screen.getByTestId('reservation-ring-arc');
  return Number(arc.getAttribute('stroke-dashoffset'));
}

describe('ReservationRing', () => {
  it('shows the remaining time as m:ss in the centre and says the items are reserved', () => {
    render(<ReservationRing status="reserved" secondsLeft={768} ttlSeconds={900} />);
    expect(screen.getByTestId('reservation-ring-time')).toHaveTextContent('12:48');
    expect(screen.getByText('Seus itens estão reservados')).toBeInTheDocument();
    expect(screen.getByText('Finalize o pagamento antes do tempo acabar.')).toBeInTheDocument();
  });

  it('empties the arc clockwise in proportion to the time left (full at ttl, empty at 0)', () => {
    const { rerender } = render(<ReservationRing status="reserved" secondsLeft={900} ttlSeconds={900} />);
    expect(arcOffset()).toBeCloseTo(0);

    rerender(<ReservationRing status="reserved" secondsLeft={450} ttlSeconds={900} />);
    // Negative offset: the start of the arc moves clockwise from 12 o'clock.
    expect(arcOffset()).toBeCloseTo(-RING_CIRCUMFERENCE / 2);

    rerender(<ReservationRing status="unreserved" secondsLeft={0} ttlSeconds={900} />);
    expect(arcOffset()).toBeCloseTo(-RING_CIRCUMFERENCE);
  });

  it('in the last minutes only the arc colour changes', () => {
    const { rerender } = render(<ReservationRing status="reserved" secondsLeft={300} ttlSeconds={900} />);
    expect(screen.getByTestId('reservation-ring-arc')).toHaveClass('stroke-primary');

    rerender(<ReservationRing status="ending" secondsLeft={105} ttlSeconds={900} />);
    expect(screen.getByTestId('reservation-ring-arc')).toHaveClass('stroke-warning');
    expect(screen.getByTestId('reservation-ring-time')).toHaveTextContent('1:45');
    expect(screen.getByText('Seus itens estão reservados')).toBeInTheDocument();
  });

  it('when unreserved, reads "Sua reserva acabou" and offers to reserve again', () => {
    const onReserveAgain = jest.fn();
    render(<ReservationRing status="unreserved" secondsLeft={0} ttlSeconds={900} onReserveAgain={onReserveAgain} />);

    expect(screen.getByText('Sua reserva acabou')).toBeInTheDocument();
    expect(screen.getByText('Reserve de novo para pagar.')).toBeInTheDocument();
    expect(screen.getByTestId('reservation-ring-time')).toHaveTextContent('0:00');

    fireEvent.click(screen.getByRole('button', { name: 'Reservar novamente' }));
    expect(onReserveAgain).toHaveBeenCalledTimes(1);
  });

  it('when the reservation store is unavailable, says so and offers a retry', () => {
    const onReserveAgain = jest.fn();
    render(<ReservationRing status="unavailable" secondsLeft={null} ttlSeconds={900} onReserveAgain={onReserveAgain} />);

    expect(screen.getByText('Não foi possível confirmar a reserva do seu carrinho.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(onReserveAgain).toHaveBeenCalledTimes(1);
  });

  it('renders nothing for an empty or still-loading cart', () => {
    const { container, rerender } = render(<ReservationRing status="idle" secondsLeft={null} ttlSeconds={900} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<ReservationRing status="loading" secondsLeft={null} ttlSeconds={900} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('never uses the dark-surface text colour', () => {
    const { container } = render(<ReservationRing status="reserved" secondsLeft={768} ttlSeconds={900} />);
    expect(container.innerHTML).not.toContain('text-on-surface');
  });
});
