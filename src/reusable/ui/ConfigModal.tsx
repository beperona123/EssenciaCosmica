export function ConfigModal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-xl border border-antique-yellow/20 bg-ink-black p-6 text-warm-parchment shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg uppercase tracking-widest text-antique-yellow">
            {title}
          </h2>

          <button
            onClick={onClose}
            className="rounded border border-antique-yellow/20 px-3 py-1 text-xs uppercase hover:border-ritual-crimson hover:text-ritual-crimson"
          >
            Close
          </button>
        </div>

        <div className="max-h-[70vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
