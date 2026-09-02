"use client"

import * as React from "react"
import { addDays, differenceInCalendarDays, format } from "date-fns"
import { ptBR } from "date-fns/locale"
import { CalendarDays } from "lucide-react"
import type { DateRange } from "react-day-picker"

import { cn } from "@/lib/utils"
import { Button } from "@/reusable/ui/button"
import { Calendar } from "@/reusable/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/reusable/ui/popover"
import { Typography } from "@/reusable/ui/typography"

export interface DateRange$ {
  from: Date
  to: Date
}

export interface DateRangePickerProps {
  value: DateRange$
  onChange: (range: DateRange$) => void
  /** Largest selectable span, in calendar days. Defaults to 366. */
  maxSpanDays?: number
  className?: string
}

function label(range: DateRange$) {
  const f = (d: Date) => format(d, "dd MMM yyyy", { locale: ptBR })
  return `${f(range.from)} – ${f(range.to)}`
}

/**
 * Clamp a `from`..`to` span to at most `maxSpanDays` calendar days, moving `to`
 * back toward `from`. Exported for unit testing.
 */
export function clampRange(from: Date, to: Date, maxSpanDays: number): DateRange$ {
  return differenceInCalendarDays(to, from) > maxSpanDays
    ? { from, to: addDays(from, maxSpanDays) }
    : { from, to }
}

/**
 * Calendar-driven date-range picker (shared primitive). A `Calendar`
 * (`mode="range"`) inside a `Popover`; the selected span is clamped to
 * `maxSpanDays`. Text renders through `Typography` (`light-bg`) and the trigger
 * border uses the `umber` token, per the admin UI-foundations rule.
 */
export function DateRangePicker({
  value,
  onChange,
  maxSpanDays = 366,
  className,
}: DateRangePickerProps) {
  const [open, setOpen] = React.useState(false)

  function handleSelect(next: DateRange | undefined) {
    if (!next?.from) return
    if (!next.to) {
      // first click of a new range — keep the popover open for the second click
      onChange({ from: next.from, to: next.from })
      return
    }
    onChange(clampRange(next.from, next.to, maxSpanDays))
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          aria-label="Selecionar período"
          className={cn("border-umber gap-2", className)}
        >
          <CalendarDays className="size-4" />
          <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
            {label(value)}
          </Typography>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-auto p-0 bg-pure-white text-umber border-umber shadow-lg"
        align="start"
      >
        <Calendar
          mode="range"
          defaultMonth={value.from}
          selected={value}
          onSelect={handleSelect}
          numberOfMonths={2}
          locale={ptBR}
        />
      </PopoverContent>
    </Popover>
  )
}
