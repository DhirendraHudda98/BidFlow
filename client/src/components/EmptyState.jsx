import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';

export function EmptyState({
  title = 'Nothing here yet',
  description = 'Check back soon or explore live auctions.',
  actionLabel,
  actionTo,
  onAction,
}) {
  return (
    <div className="rounded-3xl border border-dashed border-border bg-card/50 px-6 py-14 text-center flex flex-col items-center">
      <svg
        width="96"
        height="96"
        viewBox="0 0 96 96"
        fill="none"
        aria-hidden="true"
        className="mb-4 text-muted-foreground/50"
      >
        <circle cx="48" cy="48" r="40" stroke="currentColor" strokeWidth="2" strokeDasharray="6 6" />
        <path
          d="M35 55L55 35M49 29L67 47M30 62L38 70"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
      <h3 className="font-display text-lg font-semibold text-foreground">{title}</h3>
      <p className="text-sm text-muted-foreground mt-1 max-w-sm">{description}</p>
      {actionLabel && actionTo && (
        <Button asChild className="mt-5">
          <Link to={actionTo}>{actionLabel}</Link>
        </Button>
      )}
      {actionLabel && onAction && !actionTo && (
        <Button onClick={onAction} className="mt-5">
          {actionLabel}
        </Button>
      )}
    </div>
  );
}
