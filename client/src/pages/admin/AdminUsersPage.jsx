import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Search, Users } from 'lucide-react';
import { adminManageApi } from '@/api/adminManage';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export default function AdminUsersPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const q = searchParams.get('q') || '';
  const accountType = searchParams.get('accountType') || '';
  const role = searchParams.get('role') || '';
  const accountStatus = searchParams.get('accountStatus') || '';
  const page = Number(searchParams.get('page')) || 1;

  const updateParam = (key, value) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.set('page', '1');
    setSearchParams(next, { replace: true });
  };

  const query = useQuery({
    queryKey: ['admin', 'users', { q, accountType, role, accountStatus, page }],
    queryFn: () =>
      adminManageApi.listUsers({
        q: q || undefined,
        accountType: accountType || undefined,
        role: role || undefined,
        accountStatus: accountStatus || undefined,
        page,
        limit: 20,
      }),
  });

  const items = query.data?.items || [];
  const total = query.data?.total || 0;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-2xl font-bold flex items-center gap-2">
          <Users className="h-5 w-5 text-primary" />
          Users Management
        </h1>
        <p className="text-sm text-muted-foreground">{total} total accounts</p>
      </div>

      <Card>
        <CardContent className="pt-4 flex flex-wrap gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-2.5" />
            <Input
              value={q}
              onChange={(e) => updateParam('q', e.target.value)}
              placeholder="Search name, email, or User ID..."
              className="pl-9"
            />
          </div>
          <select
            aria-label="Filter by account type"
            value={accountType}
            onChange={(e) => updateParam('accountType', e.target.value)}
            className="rounded-xl border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="">All account types</option>
            <option value="buyer">Buyer</option>
            <option value="seller">Seller</option>
          </select>
          <select
            aria-label="Filter by role"
            value={role}
            onChange={(e) => updateParam('role', e.target.value)}
            className="rounded-xl border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="">All roles</option>
            <option value="user">User</option>
            <option value="moderator">Moderator</option>
            <option value="admin">Admin</option>
          </select>
          <select
            aria-label="Filter by status"
            value={accountStatus}
            onChange={(e) => updateParam('accountStatus', e.target.value)}
            className="rounded-xl border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="banned">Banned</option>
          </select>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Accounts</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                  <th className="py-2 pr-4">User</th>
                  <th className="py-2 px-3">Type</th>
                  <th className="py-2 px-3">Role</th>
                  <th className="py-2 px-3">Seller Status</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 pl-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {items.map((u) => (
                  <tr key={u._id} className="border-b border-border/60 last:border-0">
                    <td className="py-2.5 pr-4">
                      <Link to={`/admin/users/${u._id}`} className="font-medium hover:underline">
                        {u.name}
                      </Link>
                      <p className="text-xs text-muted-foreground">{u.email}</p>
                    </td>
                    <td className="py-2.5 px-3 capitalize">{u.accountType}</td>
                    <td className="py-2.5 px-3">
                      <Badge variant="outline" className="capitalize">
                        {u.role}
                      </Badge>
                    </td>
                    <td className="py-2.5 px-3 capitalize text-xs">
                      {u.sellerStatus || '—'}
                    </td>
                    <td className="py-2.5 px-3">
                      <Badge variant={u.accountStatus === 'banned' ? 'destructive' : 'secondary'}>
                        {u.accountStatus}
                      </Badge>
                    </td>
                    <td className="py-2.5 pl-3 text-right">
                      <Button asChild size="sm" variant="ghost">
                        <Link to={`/admin/users/${u._id}`}>Inspect</Link>
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between pt-4 text-xs text-muted-foreground">
            <span>Page {page}</span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1}
                onClick={() => updateParam('page', String(page - 1))}
              >
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={page * 20 >= total}
                onClick={() => updateParam('page', String(page + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
