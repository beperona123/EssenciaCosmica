import React, { useRef, useState, useEffect } from 'react';
import { cn } from '@/lib/utils';

interface CodeInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
  length?: number;
  value?: string;
  onChange?: (value: string) => void;
  onCodeChange?: (code: string) => void;
  error?: boolean;
}

export const CodeInput = React.forwardRef<HTMLInputElement, CodeInputProps>(
  ({ className, length = 6, value, onChange, onCodeChange, error, ...props }, ref) => {
    const [code, setCode] = useState<string[]>(
      (value || '').split('').slice(0, length).concat(Array(length).fill('')).slice(0, length)
    );
    const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

    useEffect(() => {
      if (value !== undefined) {
        const valStr = String(value);
        if (valStr !== code.join('')) {
          setCode(valStr.split('').slice(0, length).concat(Array(length).fill('')).slice(0, length));
        }
      }
      // `code` is read only as a stale-comparison guard against redundant
      // `setCode` calls when the incoming `value` already matches local state —
      // deliberately excluded from deps: including it would re-run this
      // external-value sync on every keystroke (each `updateCode` call changes
      // `code`), fighting in-progress typing instead of only reacting to `value`.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value, length]);

    const updateCode = (newCode: string[]) => {
      setCode(newCode);
      const stringValue = newCode.join('');
      if (onCodeChange) onCodeChange(stringValue);

      // trigger react-hook-form onChange if passed
      if (onChange) {
        onChange(stringValue);
      }
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>, index: number) => {
      const val = e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
      if (!val) return;

      const newCode = [...code];

      // Handle paste of multiple characters
      if (val.length > 1) {
        const chars = val.split('').slice(0, length - index);
        chars.forEach((char, i) => {
          newCode[index + i] = char;
        });
        updateCode(newCode);

        // Focus the appropriate input
        const nextIndex = Math.min(index + chars.length, length - 1);
        inputRefs.current[nextIndex]?.focus();
        return;
      }

      newCode[index] = val;
      updateCode(newCode);

      if (index < length - 1) {
        inputRefs.current[index + 1]?.focus();
      }
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, index: number) => {
      if (e.key === 'Backspace') {
        const newCode = [...code];
        if (!newCode[index] && index > 0) {
          newCode[index - 1] = '';
          inputRefs.current[index - 1]?.focus();
        } else {
          newCode[index] = '';
        }
        updateCode(newCode);
      } else if (e.key === 'ArrowLeft' && index > 0) {
        inputRefs.current[index - 1]?.focus();
      } else if (e.key === 'ArrowRight' && index < length - 1) {
        inputRefs.current[index + 1]?.focus();
      }
    };

    const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
      e.preventDefault();
      const pastedData = e.clipboardData.getData('text/plain').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
      const chars = pastedData.split('').slice(0, length);

      const newCode = [...code];
      chars.forEach((char, i) => {
        newCode[i] = char;
      });
      updateCode(newCode);

      const focusIndex = Math.min(chars.length, length - 1);
      inputRefs.current[focusIndex]?.focus();
    };

    return (
      <div className={cn("flex justify-between gap-1 md:gap-4 w-full", className)}>
        {/* Hidden input to hold the actual value for form validation */}
        <input
          type="hidden"
          ref={ref}
          value={code.join('')}
          {...props}
        />

        {Array.from({ length }).map((_, i) => (
          <input
            key={i}
            ref={(el) => {
              inputRefs.current[i] = el;
            }}
            type="text"
            inputMode="text"
            autoComplete="one-time-code"
            maxLength={length}
            value={code[i]}
            onChange={(e) => handleChange(e, i)}
            onKeyDown={(e) => handleKeyDown(e, i)}
            onPaste={handlePaste}
            className={cn(
              "text-black w-10 h-14 md:w-24 md:h-32 text-center text-2xl lg:text-4xl font-bold uppercase border-2 rounded-xl bg-white transition-all outline-none",
              "focus:border-primary focus:ring-2 focus:ring-primary/20",
              code[i] ? "border-primary" : "border-gray-200",
              error && "border-red-500 focus:border-red-500 focus:ring-red-500/20"
            )}
          />
        ))}
      </div>
    );
  }
);
CodeInput.displayName = 'CodeInput';
