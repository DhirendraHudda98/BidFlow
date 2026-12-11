import { BarChart3, CheckCircle2, Info } from 'lucide-react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

export function PriceAdvisorCard({ pricing, onApply }) {
  if (!pricing) return null;

  const { priceSuggestion, message, sampleSize, dateRange, guidance } = pricing;
  const fromLabel = dateRange?.from ? new Date(dateRange.from).toLocaleDateString() : '';
  const toLabel = dateRange?.to ? new Date(dateRange.to).toLocaleDateString() : '';

  return (
    <div className="rounded-2xl border bg-muted/30 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-primary" />
          <span className="text-sm font-semibold">Comparable Sales Price Advisor</span>
          <Badge variant="outline" className="text-[11px]">
            {sampleSize} sold {sampleSize === 1 ? 'listing' : 'listings'}
          </Badge>
        </div>
        {dateRange?.days && (
          <span className="text-[11px] text-muted-foreground">
            Last {dateRange.days} days ({fromLabel} – {toLabel})
          </span>
        )}
      </div>

      {!priceSuggestion ? (
        <div className="space-y-2 text-xs text-muted-foreground">
          <div className="flex items-center gap-1.5 text-foreground font-medium">
            <Info className="h-3.5 w-3.5 text-primary" />
            <span>{message || 'Not enough comparable sales yet'}</span>
          </div>
          {guidance && (
            <p>
              Category guidance: suggested durations{' '}
              <strong>{(guidance.suggestedDurations || [3, 5, 7]).join(' / ')} days</strong>.{' '}
              {guidance.minIncrementRule}.
            </p>
          )}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-background border p-2">
              <div className="text-[11px] text-muted-foreground">25th Percentile</div>
              <div className="text-sm font-semibold tabular-nums">${priceSuggestion.p25}</div>
            </div>
            <div className="rounded-xl bg-background border p-2">
              <div className="text-[11px] text-muted-foreground">Median Sold</div>
              <div className="text-sm font-bold tabular-nums text-primary">
                ${priceSuggestion.median}
              </div>
            </div>
            <div className="rounded-xl bg-background border p-2">
              <div className="text-[11px] text-muted-foreground">75th Percentile</div>
              <div className="text-sm font-semibold tabular-nums">${priceSuggestion.p75}</div>
            </div>
          </div>

          {Array.isArray(priceSuggestion.buckets) && priceSuggestion.buckets.length > 0 && (
            <div className="h-36 w-full pt-1">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={priceSuggestion.buckets}>
                  <XAxis dataKey="range" tick={{ fontSize: 10 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={26} />
                  <Tooltip />
                  <Bar dataKey="count" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="text-xs text-muted-foreground">
              Suggested: Start <strong>${priceSuggestion.startPrice}</strong> · Reserve{' '}
              <strong>${priceSuggestion.reservePrice}</strong> · Increment{' '}
              <strong>${priceSuggestion.minIncrement}</strong> ·{' '}
              <strong>{priceSuggestion.durationDays}d</strong>
            </div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="gap-1.5"
              onClick={() => onApply?.(priceSuggestion)}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Apply suggested pricing
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
