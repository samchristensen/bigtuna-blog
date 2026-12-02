export function Kbd({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <kbd
      className={`rounded-[5px] border border-b-2 border-border bg-surface px-1.5 py-px font-mono text-[11px] font-medium text-muted ${className}`}
    >
      {children}
    </kbd>
  );
}
