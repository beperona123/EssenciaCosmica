import React from 'react';
import { Check, X } from 'lucide-react';
import { Typography } from '@/components/ui/typography';

interface PasswordRequirementsProps {
  password?: string;
}

export function PasswordRequirements({ password = '' }: PasswordRequirementsProps) {
  const reqs = [
    { label: 'No mínimo 8 caracteres', test: (p: string) => p.length >= 8 },
    { label: 'Uma letra maiúscula', test: (p: string) => /[A-Z]/.test(p) },
    { label: 'Uma letra minúscula', test: (p: string) => /[a-z]/.test(p) },
    { label: 'Um número', test: (p: string) => /\d/.test(p) },
    { label: 'Um caractere especial (@$!%*?&)', test: (p: string) => /[@$!%*?&]/.test(p) },
  ];

  return (
    <div className="space-y-2 py-2">
      <Typography variant="label" className="text-gray-500 text-xs">Sua senha deve conter:</Typography>
      <ul className="space-y-1">
        {reqs.map((req, idx) => {
          const isValid = req.test(password);
          return (
            <li key={idx} className={`flex items-center gap-2 text-xs transition-colors ${isValid ? 'text-green-600 dark:text-green-400' : 'text-gray-400'}`}>
              {isValid ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />}
              {req.label}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
