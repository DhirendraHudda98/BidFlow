import { useState } from 'react';
import { Calendar as CalendarIcon, Moon, Sun } from 'lucide-react';
import { useThemeStore } from '@/store/themeStore';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Skeleton } from '@/components/ui/skeleton';
import { Separator } from '@/components/ui/separator';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { Pagination } from '@/components/ui/pagination';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

const SWATCHES = [
  { name: 'Background', cls: 'bg-background border' },
  { name: 'Card', cls: 'bg-card border' },
  { name: 'Primary', cls: 'bg-primary text-primary-foreground' },
  { name: 'Accent', cls: 'bg-accent text-accent-foreground' },
  { name: 'Secondary', cls: 'bg-secondary text-secondary-foreground' },
  { name: 'Muted', cls: 'bg-muted text-muted-foreground' },
  { name: 'Success', cls: 'bg-success text-success-foreground' },
  { name: 'Warning', cls: 'bg-warning text-warning-foreground' },
  { name: 'Destructive', cls: 'bg-destructive text-destructive-foreground' },
];

export function DesignSystemPage() {
  const { dark, toggle } = useThemeStore();
  const [page, setPage] = useState(2);
  const [date, setDate] = useState(new Date());

  return (
    <TooltipProvider>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-10">
        <div className="flex items-center justify-between gap-4">
          <div>
            <Badge variant="accent" className="mb-2">
              Dev QA Route
            </Badge>
            <h1 className="fluid-h1 font-bold">BidFlow Design System</h1>
            <p className="text-muted-foreground mt-1">
              Tokens, typography, light/dark themes, and all 19 UI primitives.
            </p>
          </div>
          <Button variant="outline" onClick={toggle}>
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            {dark ? 'Light mode' : 'Dark mode'}
          </Button>
        </div>

        <Separator />

        {/* Colour Tokens */}
        <section className="space-y-4">
          <h2 className="fluid-h2 font-semibold">Semantic Colours</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
            {SWATCHES.map((s) => (
              <div key={s.name} className="space-y-1.5">
                <div className={`h-16 rounded-2xl flex items-end p-2.5 text-xs font-semibold ${s.cls}`}>
                  {s.name}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Typography */}
        <section className="space-y-3">
          <h2 className="fluid-h2 font-semibold">Typography (Outfit + Inter)</h2>
          <Card>
            <CardContent className="pt-6 space-y-3">
              <p className="fluid-h1 font-bold">Display H1 — Bid live, win instant</p>
              <p className="fluid-h2 font-semibold">Section H2 — Ending soon lots</p>
              <p className="fluid-price font-bold">$1,450.00</p>
              <p className="text-sm text-muted-foreground">
                Body text in Inter Variable with tabular numerals: 00:04:59
              </p>
            </CardContent>
          </Card>
        </section>

        {/* Buttons & Badges */}
        <section className="space-y-4">
          <h2 className="fluid-h2 font-semibold">Buttons & Badges</h2>
          <Card>
            <CardContent className="pt-6 space-y-4">
              <div className="flex flex-wrap gap-3">
                <Button>Primary</Button>
                <Button variant="accent">Accent</Button>
                <Button variant="secondary">Secondary</Button>
                <Button variant="outline">Outline</Button>
                <Button variant="ghost">Ghost</Button>
                <Button variant="destructive">Destructive</Button>
                <Button size="sm">Small</Button>
                <Button size="lg">Large</Button>
                <Button disabled>Disabled</Button>
              </div>
              <div className="flex flex-wrap gap-2">
                <Badge>Default</Badge>
                <Badge variant="accent">Hot Lot</Badge>
                <Badge variant="success">Winning</Badge>
                <Badge variant="warning">Outbid</Badge>
                <Badge variant="destructive">Ending Soon</Badge>
                <Badge variant="outline">Outline</Badge>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* Form Controls */}
        <section className="space-y-4">
          <h2 className="fluid-h2 font-semibold">Inputs, Select, Popover & Calendar</h2>
          <Card>
            <CardContent className="pt-6 grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-3">
                <div>
                  <Label htmlFor="qa-title">Auction Title</Label>
                  <Input id="qa-title" placeholder="Vintage Leica M6" className="mt-1.5" />
                </div>
                <div>
                  <Label htmlFor="qa-desc">Description</Label>
                  <Textarea id="qa-desc" placeholder="Describe condition..." className="mt-1.5" />
                </div>
                <div>
                  <Label>Category</Label>
                  <Select defaultValue="watches">
                    <SelectTrigger className="mt-1.5">
                      <SelectValue placeholder="Choose category" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="watches">Watches</SelectItem>
                      <SelectItem value="electronics">Electronics</SelectItem>
                      <SelectItem value="art">Art</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-3">
                <Label>Schedule Date</Label>
                <div>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline">
                        <CalendarIcon className="h-4 w-4" />
                        {date.toDateString()}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent>
                      <Calendar selected={date} onSelect={(d) => d && setDate(d)} />
                    </PopoverContent>
                  </Popover>
                </div>

                <div className="flex items-center gap-3 pt-4">
                  <Avatar>
                    <AvatarFallback>BF</AvatarFallback>
                  </Avatar>
                  <Skeleton className="h-10 w-40" />
                </div>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* Overlays & Navigation */}
        <section className="space-y-4">
          <h2 className="fluid-h2 font-semibold">Tabs, Dialog, Sheet, Dropdown & Tooltip</h2>
          <Card>
            <CardHeader>
              <CardTitle>Interactive Primitives</CardTitle>
              <CardDescription>Keyboard accessible overlays with focus trapping.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Tabs defaultValue="tab1">
                <TabsList>
                  <TabsTrigger value="tab1">Overview</TabsTrigger>
                  <TabsTrigger value="tab2">Bid History</TabsTrigger>
                </TabsList>
                <TabsContent value="tab1" className="text-sm text-muted-foreground">
                  Overview content rendered inside Radix Tabs.
                </TabsContent>
                <TabsContent value="tab2" className="text-sm text-muted-foreground">
                  Bid history tab content.
                </TabsContent>
              </Tabs>

              <div className="flex flex-wrap gap-3">
                <Dialog>
                  <DialogTrigger asChild>
                    <Button variant="outline">Open Dialog</Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Confirm Bid</DialogTitle>
                      <DialogDescription>
                        Bids are binding and cannot be retracted once accepted.
                      </DialogDescription>
                    </DialogHeader>
                  </DialogContent>
                </Dialog>

                <Sheet>
                  <SheetTrigger asChild>
                    <Button variant="outline">Open Sheet</Button>
                  </SheetTrigger>
                  <SheetContent>
                    <SheetHeader>
                      <SheetTitle>Filters Drawer</SheetTitle>
                    </SheetHeader>
                    <p className="text-sm text-muted-foreground mt-3">
                      Mobile/side filter drawer using Radix Dialog.
                    </p>
                  </SheetContent>
                </Sheet>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline">Dropdown Menu</Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent>
                    <DropdownMenuLabel>Account</DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem>Dashboard</DropdownMenuItem>
                    <DropdownMenuItem>Watchlist</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="secondary">Hover Tooltip</Button>
                  </TooltipTrigger>
                  <TooltipContent>Connected to Socket.IO</TooltipContent>
                </Tooltip>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* Table & Pagination */}
        <section className="space-y-4">
          <h2 className="fluid-h2 font-semibold">Table & Pagination</h2>
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Lot</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Current Bid</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow>
                  <TableCell className="font-medium">Omega Speedmaster</TableCell>
                  <TableCell>
                    <Badge variant="success">Live</Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums font-semibold">$3,250</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell className="font-medium">Polaroid SX-70</TableCell>
                  <TableCell>
                    <Badge variant="destructive">Ending Soon</Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums font-semibold">$180</TableCell>
                </TableRow>
              </TableBody>
            </Table>
            <div className="p-4 border-t">
              <Pagination page={page} totalPages={5} onPageChange={setPage} />
            </div>
          </Card>
        </section>
      </div>
    </TooltipProvider>
  );
}
