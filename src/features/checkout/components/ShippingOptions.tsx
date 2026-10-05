import React from 'react';
import { Typography } from '@/reusable/ui/typography';
import { RadioGroup, RadioGroupItem } from '@/reusable/ui/radio-group';
import type { OrderQuoteState } from '../hooks/useOrderQuote';
import { formatFreight, shippingOptionDetail, shippingOptionLabel, type ShippingOption } from '../lib/freight';

/**
 * The checkout's "Entrega" section: the quoted freight at its final price
 * (`checkout-shipping-quote` "The buyer chooses a service at its final price").
 * One option is a plain line; more than one is a radio list.
 */
export function ShippingOptions({ quote: state }: { quote: OrderQuoteState }) {
  const { quote, selectedServiceId, isQuoting, selectShipping } = state;
  const options = quote?.shippingOptions ?? [];
  if (options.length === 0) return null;

  const price = (option: ShippingOption) => (
    <Typography
      as="span"
      variant="body"
      color="inherit"
      className={option.price === 0 ? 'font-medium tabular-nums text-success' : 'font-medium tabular-nums'}
    >
      {formatFreight(option.price)}
    </Typography>
  );

  return (
    <section className="flex flex-col gap-3 border border-outline rounded-[var(--radius)] p-4 lg:p-6 bg-transparent">
      <Typography variant="h2" color="light-bg">Entrega</Typography>

      {options.length === 1 ? (
        <div className="flex flex-col gap-0.5 text-[color:var(--color-text-on-image-light)]">
          <div className="flex justify-between gap-3">
            <Typography as="span" variant="body" color="inherit">{shippingOptionLabel(options[0])}</Typography>
            {price(options[0])}
          </div>
          <Typography as="span" variant="body" color="light-bg" className="!text-xs lg:!text-sm">
            {shippingOptionDetail(options[0])}
          </Typography>
        </div>
      ) : (
        <RadioGroup
          value={String(selectedServiceId ?? quote!.shippingServiceId)}
          onValueChange={(value) => void selectShipping(Number(value))}
          className="flex flex-col gap-3"
        >
          {options.map((option) => (
            <label
              key={option.serviceId}
              htmlFor={`shipping-option-${option.serviceId}`}
              className="flex items-start gap-2 cursor-pointer text-[color:var(--color-text-on-image-light)]"
            >
              <RadioGroupItem
                id={`shipping-option-${option.serviceId}`}
                aria-label={shippingOptionLabel(option)}
                value={String(option.serviceId)}
                disabled={isQuoting}
                className="mt-1"
              />
              <div className="flex flex-col flex-1 gap-0.5">
                <div className="flex justify-between gap-3">
                  <Typography as="span" variant="body" color="inherit">{shippingOptionLabel(option)}</Typography>
                  {price(option)}
                </div>
                <Typography as="span" variant="body" color="light-bg" className="!text-xs lg:!text-sm">
                  {shippingOptionDetail(option)}
                </Typography>
              </div>
            </label>
          ))}
        </RadioGroup>
      )}
    </section>
  );
}
