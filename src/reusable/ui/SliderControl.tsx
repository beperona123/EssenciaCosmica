export function SliderControl({
  label,
  value,
  min,
  max,
  step,
  onChange,
  id,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  id?: string;
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-28 text-xs uppercase">{label}</span>

      <input
        type="range"
        id={id}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="flex-1"
      />

      <input
        type="number"
        id={id ? `${id}-number` : undefined}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-20"
      />
    </div>
  );
}
