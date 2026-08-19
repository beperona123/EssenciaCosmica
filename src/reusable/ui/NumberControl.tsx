import { useState } from "react";
import { Minus, Plus } from "lucide-react";

export function NumberControl({
  label,
  value,
  onChange,
  id,
  defaultStep = 0.1,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  id?: string;
  defaultStep?: number;
}) {
  const [step, setStep] = useState(defaultStep);

  const handleDecrement = () => {
    onChange(Number((value - step).toFixed(4)));
  };

  const handleIncrement = () => {
    onChange(Number((value + step).toFixed(4)));
  };

  return (
    <div className="flex flex-col gap-2 border border-antique-yellow/10 p-3 rounded-md bg-black/20">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="text-xs uppercase font-label tracking-widest text-antique-yellow/90">
          {label}
        </label>
        <div className="flex items-center gap-2">
          <span className="text-[10px] uppercase tracking-wider text-antique-yellow/50">Step:</span>
          <input
            type="number"
            value={step}
            min={0.001}
            step={0.01}
            onChange={(e) => setStep(parseFloat(e.target.value) || defaultStep)}
            className="w-16 bg-black/40 border border-antique-yellow/20 rounded px-1.5 py-0.5 text-xs text-center text-warm-parchment outline-none focus:border-ritual-crimson transition-colors"
          />
        </div>
      </div>
      
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={handleDecrement}
          className="flex items-center justify-center h-8 w-10 bg-black/40 border border-antique-yellow/20 rounded hover:border-ritual-crimson hover:text-ritual-crimson transition-colors text-antique-yellow"
        >
          <Minus size={16} />
        </button>
        
        <input
          type="number"
          id={id}
          value={value}
          step={step}
          onChange={(e) => {
            const val = parseFloat(e.target.value);
            if (!isNaN(val)) onChange(val);
          }}
          className="flex-1 h-8 bg-black/40 border border-antique-yellow/20 rounded px-2 text-sm text-center text-warm-parchment font-mono outline-none focus:border-ritual-crimson transition-colors"
        />
        
        <button
          type="button"
          onClick={handleIncrement}
          className="flex items-center justify-center h-8 w-10 bg-black/40 border border-antique-yellow/20 rounded hover:border-ritual-crimson hover:text-ritual-crimson transition-colors text-antique-yellow"
        >
          <Plus size={16} />
        </button>
      </div>
    </div>
  );
}
