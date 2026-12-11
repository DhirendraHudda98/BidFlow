import { ShieldAlert, ShieldCheck, ShieldQuestion } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

const STATUS_MAP = {
  unverified: { label: 'Unverified Seller', variant: 'secondary', Icon: ShieldQuestion },
  pending: { label: 'Under Review', variant: 'warning', Icon: ShieldQuestion },
  needs_info: { label: 'Info Requested', variant: 'warning', Icon: ShieldAlert },
  approved: { label: 'Verified Seller', variant: 'success', Icon: ShieldCheck },
  rejected: { label: 'Rejected', variant: 'destructive', Icon: ShieldAlert },
  suspended: { label: 'Suspended', variant: 'destructive', Icon: ShieldAlert },
};

export function SellerStatusBadge({ status }) {
  const cfg = STATUS_MAP[status] || STATUS_MAP.unverified;
  const Icon = cfg.Icon;

  return (
    <Badge variant={cfg.variant} className="gap-1">
      <Icon className="h-3 w-3" />
      <span>{cfg.label}</span>
    </Badge>
  );
}
