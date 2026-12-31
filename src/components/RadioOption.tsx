import { cn } from '@/lib/cn';

export function RadioOption({
  name,
  checked,
  label,
  hint,
  onSelect,
}: {
  name: string;
  checked: boolean;
  label: string;
  hint: string;
  onSelect: () => void;
}) {
  return (
    <label
      className={cn(
        'flex cursor-pointer gap-3 rounded-md border p-3 text-sm',
        checked ? 'border-navy bg-navy-tint' : 'border-grey/60',
      )}
    >
      <input
        type="radio"
        name={name}
        className="mt-1"
        checked={checked}
        onChange={onSelect}
      />
      <span>
        <span className="block font-semibold text-ink">{label}</span>
        <span className="block text-slate">{hint}</span>
      </span>
    </label>
  );
}
