"use client"

import * as React from "react"
import * as LabelPrimitive from "@radix-ui/react-label"
import { Slot } from "@radix-ui/react-slot"
import { Lock } from "lucide-react"
import {
  Controller,
  FormProvider,
  useFormContext,
  type ControllerProps,
  type FieldPath,
  type FieldValues,
} from "react-hook-form"

import { cn } from "@/lib/utils"
import { Label } from "@/reusable/ui/label"
import { Typography } from "@/reusable/ui/typography"

const Form = FormProvider

type FormFieldContextValue<
  TFieldValues extends FieldValues = FieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>
> = {
  name: TName
}

const FormFieldContext = React.createContext<FormFieldContextValue | null>(null)

const FormField = <
  TFieldValues extends FieldValues = FieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
  TTransformedValues = TFieldValues
>({
  ...props
}: ControllerProps<TFieldValues, TName, TTransformedValues>) => {
  return (
    <FormFieldContext.Provider value={{ name: props.name }}>
      <Controller {...props} />
    </FormFieldContext.Provider>
  )
}

const useFormField = () => {
  const fieldContext = React.useContext(FormFieldContext)
  const itemContext = React.useContext(FormItemContext)
  const { getFieldState, formState } = useFormContext()

  if (!fieldContext) {
    throw new Error("useFormField should be used within <FormField>")
  }

  if (!itemContext) {
    throw new Error("useFormField should be used within <FormItem>")
  }

  const fieldState = getFieldState(fieldContext.name, formState)

  const { id } = itemContext

  return {
    id,
    name: fieldContext.name,
    formItemId: `${id}-form-item`,
    formDescriptionId: `${id}-form-item-description`,
    formMessageId: `${id}-form-item-message`,
    ...fieldState,
  }
}

type FormItemContextValue = {
  id: string
}

const FormItemContext = React.createContext<FormItemContextValue | null>(null)

const FormItem = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => {
  const id = React.useId()

  return (
    <FormItemContext.Provider value={{ id }}>
      <div ref={ref} className={cn("space-y-2 flex flex-col justify-start text-left text-white", className)} {...props} />
    </FormItemContext.Provider>
  )
})
FormItem.displayName = "FormItem"

const FormLabel = React.forwardRef<
  React.ElementRef<typeof LabelPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root>
>(({ className, ...props }, ref) => {
  const { error, formItemId } = useFormField()

  return (
    <Label
      ref={ref}
      className={cn(error && "text-destructive", "text-xs lg:text-sm", className)}
      htmlFor={formItemId}
      {...props}
    />
  )
})
FormLabel.displayName = "FormLabel"

interface FormControlProps extends React.ComponentPropsWithoutRef<typeof Slot> {
  /** Set from elsewhere (e.g. by a CEP lookup): shows a lock and `lockedNote`. */
  locked?: boolean
  /**
   * Why the field is locked, for assistive tech only — the lock says it on
   * screen. Passing it (locked or not) keeps the field in a stable wrapper, so
   * locking doesn't remount the input.
   */
  lockedNote?: string
}

const FormControl = React.forwardRef<React.ElementRef<typeof Slot>, FormControlProps>(
  ({ locked = false, lockedNote, ...props }, ref) => {
  const { error, formItemId, formDescriptionId, formMessageId } = useFormField()
  // Its own id: the item's description id belongs to the "alterado" mark.
  const lockedNoteId = `${formItemId}-locked-note`
  const describedBy = [
    formDescriptionId,
    error && formMessageId,
    locked && lockedNote && lockedNoteId,
  ].filter(Boolean).join(" ")

  const control = (
    <Slot
      ref={ref}
      id={formItemId}
      aria-describedby={describedBy}
      aria-invalid={!!error}
      {...props}
    />
  )

  if (lockedNote === undefined) {
    return control
  }

  return (
    <div className="relative w-full">
      {control}
      {locked && (
        <>
          <Lock
            data-locked-icon
            aria-hidden="true"
            className="pointer-events-none absolute right-3 top-1/2 size-3.5 -translate-y-1/2 opacity-60"
          />
          <span id={lockedNoteId} className="sr-only">{lockedNote}</span>
        </>
      )}
    </div>
  )
})
FormControl.displayName = "FormControl"

const FormDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => {
  const { formDescriptionId } = useFormField()

  return (
    <p
      ref={ref}
      id={formDescriptionId}
      className={cn("text-xs lg:text-sm text-muted-foreground", className)}
      {...props}
    />
  )
})
FormDescription.displayName = "FormDescription"

const FormMessage = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, children, ...props }, ref) => {
  const { error, formMessageId } = useFormField()
  const body = error ? String(error?.message ?? "") : children

  if (!body) {
    return null
  }

  return (
    <p
      ref={ref}
      id={formMessageId}
      className={cn("text-xs lg:text-sm font-medium text-red-500/80", className)}
      {...props}
    >
      {body}
    </p>
  )
})
FormMessage.displayName = "FormMessage"

/**
 * Marks a field "alterado" while its value differs from the saved (default)
 * one. It takes the item's description id, so the input's existing
 * `aria-describedby` announces it; the dot alone would be colour-only.
 */
const FormChangedMark = ({ className }: { className?: string }) => {
  const { isDirty, formDescriptionId } = useFormField()

  if (!isDirty) {
    return null
  }

  return (
    <Typography
      as="span"
      id={formDescriptionId}
      variant="label"
      color="inherit"
      className={cn("inline-flex items-center gap-1.5 text-xs normal-case tracking-normal text-umber", className)}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-secondary" />
      alterado
    </Typography>
  )
}

export {
  useFormField,
  FormChangedMark,
  Form,
  FormItem,
  FormLabel,
  FormControl,
  FormDescription,
  FormMessage,
  FormField,
}
