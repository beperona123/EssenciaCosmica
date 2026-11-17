'use client';

import { useFormContext } from 'react-hook-form';
import { Checkbox } from '@/reusable/ui/checkbox';
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/reusable/ui/form';
import { NewTabLink } from '@/reusable/ui/NewTabLink';

/**
 * Required acceptance of the Terms of Use and Privacy Policy, shared by e-mail
 * sign-up and Google profile completion (`auth-terms-and-entry-fixes` D1).
 * The links open the published pages in a new tab so the form keeps its state.
 */
export function TermsAcceptanceField() {
  const { control } = useFormContext<{ agreeToTerms: boolean }>();

  return (
    <FormField
      control={control}
      name="agreeToTerms"
      render={({ field }) => (
        <FormItem className="flex flex-row items-start space-x-3 space-y-0 rounded-md border p-4 shadow-sm bg-white">
          <FormControl>
            <Checkbox checked={field.value} onCheckedChange={field.onChange} className="cursor-pointer" />
          </FormControl>
          <div className="space-y-1 leading-none">
            <FormLabel className="text-gray-900">
              <span>
                Li e concordo com os{' '}
                <NewTabLink href="/termos" className="text-primary hover:underline">Termos de Uso</NewTabLink>
                {' '}e a{' '}
                <NewTabLink href="/privacidade" className="text-primary hover:underline">Política de Privacidade</NewTabLink>
              </span>
            </FormLabel>
            <FormMessage />
          </div>
        </FormItem>
      )}
    />
  );
}
