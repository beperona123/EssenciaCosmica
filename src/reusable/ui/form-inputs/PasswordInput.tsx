import React, { useState } from 'react';
import { Input } from '@/reusable/ui/input';
import { Eye, EyeOff } from 'lucide-react';
import { InputProps } from '@/reusable/ui/input';
import { cn } from '@/lib/utils';

export const PasswordInput = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, variant, ...props }, ref) => {
    const [showPassword, setShowPassword] = useState(false);

    return (
      <div className="relative">
        <Input
          type={showPassword ? 'text' : 'password'}
          variant={variant}
          className={`pr-10 ${className || ''}`}
          ref={ref}
          {...props}
        />
        <button
          type="button"
          onClick={() => setShowPassword(!showPassword)}
          className={cn("cursor-pointer absolute right-3 top-1/2 -translate-y-1/2 transition-colors focus:outline-none opacity-50 hover:opacity-100",
            variant === 'editOnLight' ? 'text-umber' : variant === 'onLightBG' ? 'text-secondary' : 'text-white'
          )}
          aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
        >
          {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
        </button>
      </div>
    );
  }
);
PasswordInput.displayName = 'PasswordInput';
