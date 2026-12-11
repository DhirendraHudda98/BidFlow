import { Link } from 'react-router-dom';
import { Gavel } from 'lucide-react';

export function Footer() {
  return (
    <footer className="border-t border-border bg-card/60 pb-20 md:pb-8">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-muted-foreground">
        <div className="flex items-center gap-2 font-display font-semibold text-foreground">
          <span className="p-1.5 rounded-lg bg-primary text-primary-foreground">
            <Gavel className="h-4 w-4" />
          </span>
          <span>BidFlow</span>
        </div>

        <nav className="flex flex-wrap items-center gap-5 text-xs font-medium">
          <Link to="/" className="hover:text-foreground transition-colors">
            Live Auctions
          </Link>
          <Link to="/auctions/new" className="hover:text-foreground transition-colors">
            Sell an Item
          </Link>
          <Link to="/watchlist" className="hover:text-foreground transition-colors">
            Watchlist
          </Link>
          <Link to="/dashboard" className="hover:text-foreground transition-colors">
            Dashboard
          </Link>
        </nav>

        <p className="text-xs">© {new Date().getFullYear()} BidFlow. Atomic real-time auctions.</p>
      </div>
    </footer>
  );
}
