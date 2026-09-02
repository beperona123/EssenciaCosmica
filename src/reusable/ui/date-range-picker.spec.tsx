import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { addDays, differenceInCalendarDays } from 'date-fns';
import { DateRangePicker, clampRange } from './date-range-picker';

describe('clampRange', () => {
  const from = new Date('2026-01-01T00:00:00');

  it('passes a within-limit span through unchanged', () => {
    const to = addDays(from, 10);
    expect(clampRange(from, to, 366)).toEqual({ from, to });
  });

  it('clamps an over-limit span to from + maxSpanDays', () => {
    const to = addDays(from, 400);
    const result = clampRange(from, to, 366);
    expect(result.from).toBe(from);
    expect(differenceInCalendarDays(result.to, from)).toBe(366);
  });

  it('keeps a span exactly at the limit', () => {
    const to = addDays(from, 366);
    expect(clampRange(from, to, 366)).toEqual({ from, to });
  });
});

describe('<DateRangePicker />', () => {
  it('renders the current range on the trigger and labels it', () => {
    const value = { from: new Date('2026-02-01T00:00:00'), to: new Date('2026-02-28T00:00:00') };
    render(<DateRangePicker value={value} onChange={jest.fn()} />);

    const trigger = screen.getByRole('button', { name: /selecionar período/i });
    expect(trigger).toHaveTextContent('01 fev 2026');
    expect(trigger).toHaveTextContent('28 fev 2026');
  });
});
