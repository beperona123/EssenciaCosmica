"use client"

import * as React from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { DayPicker } from "react-day-picker"

import { cn } from "@/lib/utils"
import { buttonVariants } from "@/reusable/ui/button"

export type CalendarProps = React.ComponentProps<typeof DayPicker>

// Stable identities — recreating these each render makes DayPicker remount its
// day grid, which breaks selection mid-interaction.
const CALENDAR_CLASS_NAMES: CalendarProps["classNames"] = {
  months: "flex flex-col sm:flex-row gap-2",
  month: "flex flex-col gap-4",
  month_caption: "flex justify-center pt-1 relative items-center w-full",
  caption_label: "text-sm font-medium text-umber",
  nav: "flex items-center gap-1",
  button_previous: cn(
    buttonVariants({ variant: "outline" }),
    "absolute left-1 size-7 bg-transparent p-0 opacity-70 hover:opacity-100 border-umber",
  ),
  button_next: cn(
    buttonVariants({ variant: "outline" }),
    "absolute right-1 size-7 bg-transparent p-0 opacity-70 hover:opacity-100 border-umber",
  ),
  month_grid: "w-full border-collapse space-x-1",
  weekdays: "flex",
  weekday: "text-umber/60 rounded-md w-8 font-normal text-[0.8rem]",
  week: "flex w-full mt-2",
  day: cn(
    "relative p-0 text-center text-sm focus-within:relative focus-within:z-20",
    "[&:has([aria-selected])]:bg-primary/10",
    "[&:has([aria-selected].range_end)]:rounded-r-md",
    "[&:has([aria-selected].range_start)]:rounded-l-md",
  ),
  day_button: cn(
    buttonVariants({ variant: "ghost" }),
    "size-8 p-0 font-normal text-umber hover:bg-umber/10 aria-selected:opacity-100",
  ),
  range_start: "range_start rounded-l-md bg-primary text-[color:var(--button-text-color)]",
  range_end: "range_end rounded-r-md bg-primary text-[color:var(--button-text-color)]",
  range_middle: "rounded-none bg-primary/10 text-umber",
  selected: "bg-primary text-[color:var(--button-text-color)]",
  today: "border border-umber rounded-md",
  outside: "text-umber/40",
  disabled: "text-umber/30 opacity-50",
  hidden: "invisible",
}

function CalendarChevron({
  orientation,
  className,
}: {
  orientation?: "left" | "right" | "up" | "down"
  className?: string
}) {
  const Icon = orientation === "left" ? ChevronLeft : ChevronRight
  return <Icon className={cn("size-4", className)} />
}

const CALENDAR_COMPONENTS: CalendarProps["components"] = { Chevron: CalendarChevron }

/**
 * Shared calendar primitive (react-day-picker v9), styled with the design-system
 * semantic tokens. Borders use the near-black `umber` token per the admin
 * "UI foundations" rule; no hardcoded palette colours.
 */
function Calendar({ className, classNames, showOutsideDays = true, ...props }: CalendarProps) {
  const mergedClassNames = React.useMemo(
    () => ({ ...CALENDAR_CLASS_NAMES, ...classNames }),
    [classNames],
  )
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn("p-3", className)}
      classNames={mergedClassNames}
      components={CALENDAR_COMPONENTS}
      {...props}
    />
  )
}
Calendar.displayName = "Calendar"

export { Calendar }
