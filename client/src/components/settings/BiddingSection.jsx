import { useState } from 'react';
import { Gavel } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

const ALLOWED_MULTIPLIERS = [1, 2, 5, 10];

export default function BiddingSection({ bidding, autosaveSection }) {
  const [thresholdInput, setThresholdInput] = useState(
    bidding?.confirmBidAboveAmount ? String(bidding.confirmBidAboveAmount) : '500'
  );

  const selectedMults = bidding?.quickBidMultipliers || [1, 2, 5];
  const confirmEnabled = bidding?.confirmBidAboveAmount !== null && bidding?.confirmBidAboveAmount !== undefined;

  const toggleMultiplier = (m) => {
    const exists = selectedMults.includes(m);
    let next;
    if (exists) {
      if (selectedMults.length <= 1) {
        toast.error('Select at least 1 quick-bid multiplier');
        return;
      }
      next = selectedMults.filter((x) => x !== m);
    } else {
      if (selectedMults.length >= 3) {
        toast.error('You can select up to 3 quick-bid multipliers');
        return;
      }
      next = [...selectedMults, m].sort((a, b) => a - b);
    }
    autosaveSection('bidding', { quickBidMultipliers: next });
  };

  const handleConfirmToggle = (enabled) => {
    if (!enabled) {
      autosaveSection('bidding', { confirmBidAboveAmount: null });
    } else {
      const parsed = Math.max(1, Number(thresholdInput) || 500);
      setThresholdInput(String(parsed));
      autosaveSection('bidding', { confirmBidAboveAmount: parsed });
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Gavel className="h-5 w-5 text-primary" />
          Bidding Preferences
        </CardTitle>
        <CardDescription>
          Customize quick-bid buttons, confirmation safeguards, and automatic watchlist behavior.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6 text-sm">
        <div className="space-y-2">
          <p className="font-medium">Quick-Bid Increment Multipliers (choose 1–3)</p>
          <p className="text-xs text-muted-foreground">
            Shown as one-tap increment buttons in live auction rooms.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            {ALLOWED_MULTIPLIERS.map((m) => {
              const active = selectedMults.includes(m);
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => toggleMultiplier(m)}
                  className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
                    active
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-background hover:bg-accent'
                  }`}
                >
                  +{m}x Min Increment
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-3 border-t border-border/60 pt-4">
          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <p className="font-medium">Confirm High-Value Bids</p>
              <p className="text-xs text-muted-foreground">
                Ask for confirmation before submitting a bid above your threshold
              </p>
            </div>
            <input
              type="checkbox"
              checked={confirmEnabled}
              onChange={(e) => handleConfirmToggle(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
          </label>
          {confirmEnabled && (
            <div className="flex items-center gap-2 max-w-xs">
              <span className="text-muted-foreground font-medium">$</span>
              <Input
                type="number"
                min={1}
                step={1}
                value={thresholdInput}
                onChange={(e) => setThresholdInput(e.target.value)}
                onBlur={() => {
                  const val = Math.max(1, Number(thresholdInput) || 500);
                  setThresholdInput(String(val));
                  autosaveSection('bidding', { confirmBidAboveAmount: val });
                }}
              />
            </div>
          )}
        </div>

        <label className="flex items-center justify-between gap-4 border-t border-border/60 pt-4 cursor-pointer">
          <div>
            <p className="font-medium">Auto-Watch Auctions I Bid On</p>
            <p className="text-xs text-muted-foreground">
              Automatically add any auction you bid on to your Watchlist
            </p>
          </div>
          <input
            type="checkbox"
            checked={Boolean(bidding?.autoWatchOnBid ?? true)}
            onChange={(e) => autosaveSection('bidding', { autoWatchOnBid: e.target.checked })}
            className="h-4 w-4 accent-primary"
          />
        </label>

        <label className="flex items-center justify-between gap-4 border-t border-border/60 pt-4 cursor-pointer">
          <div>
            <p className="font-medium">Outbid Sound Alert</p>
            <p className="text-xs text-muted-foreground">
              Play a subtle audio chime when another bidder tops your bid
            </p>
          </div>
          <input
            type="checkbox"
            checked={Boolean(bidding?.outbidAlertSound)}
            onChange={(e) => autosaveSection('bidding', { outbidAlertSound: e.target.checked })}
            className="h-4 w-4 accent-primary"
          />
        </label>

        <div className="border-t border-border/60 pt-4 max-w-xs">
          <label htmlFor="default-bid-mode" className="block font-medium mb-1">
            Default Bid Input Amount
          </label>
          <select
            id="default-bid-mode"
            value={bidding?.defaultBidAmountMode || 'minimum'}
            onChange={(e) =>
              autosaveSection('bidding', { defaultBidAmountMode: e.target.value })
            }
            className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="minimum">Minimum valid next bid</option>
            <option value="lastUsed">Last bid amount I entered</option>
          </select>
        </div>
      </CardContent>
    </Card>
  );
}
