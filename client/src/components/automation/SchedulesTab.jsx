import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Pause, Play, Plus, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { automationApi } from '@/api/automation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function SchedulesTab() {
  const queryClient = useQueryClient();
  const [name, setName] = useState('Daily Drop');
  const [timezone, setTimezone] = useState('UTC');
  const [timeOfDay, setTimeOfDay] = useState('09:00');
  const [perRun, setPerRun] = useState('2');
  const [durationHours, setDurationHours] = useState('72');
  const [endSpreadMinutes, setEndSpreadMinutes] = useState('30');
  const [selectedId, setSelectedId] = useState(null);
  const [busy, setBusy] = useState(false);

  const schedulesQuery = useQuery({
    queryKey: ['automation', 'schedules'],
    queryFn: automationApi.listSchedules,
  });

  const previewQuery = useQuery({
    queryKey: ['automation', 'schedule', 'preview', selectedId],
    enabled: Boolean(selectedId),
    queryFn: () => automationApi.previewSchedule(selectedId, 6),
  });

  const schedules = schedulesQuery.data?.schedules || [];

  const handleCreate = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await automationApi.createSchedule({
        name: name.trim(),
        timezone: timezone.trim() || 'UTC',
        strategy: 'per_day',
        timesOfDay: [timeOfDay],
        perRun: Number(perRun) || 2,
        durationHours: Number(durationHours) || 72,
        endSpreadMinutes: Number(endSpreadMinutes) || 30,
      });
      setSelectedId(res.schedule._id);
      await queryClient.invalidateQueries({ queryKey: ['automation', 'schedules'] });
      toast.success('Drip schedule created');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Failed to create schedule');
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = async (s) => {
    setBusy(true);
    try {
      await automationApi.updateSchedule(s._id, { active: !s.active });
      await queryClient.invalidateQueries({ queryKey: ['automation', 'schedules'] });
      toast.success(s.active ? 'Schedule paused' : 'Schedule resumed');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Update failed');
    } finally {
      setBusy(false);
    }
  };

  const handleRunNow = async (s) => {
    setBusy(true);
    try {
      const res = await automationApi.runScheduleNow(s._id);
      await queryClient.invalidateQueries({ queryKey: ['automation', 'schedules'] });
      toast.success(`Published ${res.result?.publishedCount || 0} queued draft(s)`);
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Run failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Plus className="h-4 w-4 text-primary" />
            Create Drip Schedule
          </CardTitle>
          <CardDescription>
            Automatically publish queued drafts in DST-safe local time with spread ending times
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="grid sm:grid-cols-3 gap-3 text-xs">
            <div>
              <Label htmlFor="sched-name" className="text-xs">Name</Label>
              <Input id="sched-name" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div>
              <Label htmlFor="sched-tz" className="text-xs">Timezone (IANA)</Label>
              <Input
                id="sched-tz"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                placeholder="America/New_York"
              />
            </div>
            <div>
              <Label htmlFor="sched-time" className="text-xs">Time of Day (HH:MM)</Label>
              <Input id="sched-time" value={timeOfDay} onChange={(e) => setTimeOfDay(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="sched-per-run" className="text-xs">Items / Run</Label>
              <Input id="sched-per-run" type="number" min={1} max={50} value={perRun} onChange={(e) => setPerRun(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="sched-dur" className="text-xs">Duration (hours)</Label>
              <Input id="sched-dur" type="number" min={1} max={720} value={durationHours} onChange={(e) => setDurationHours(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="sched-spread" className="text-xs">End Spread (mins)</Label>
              <Input id="sched-spread" type="number" min={0} max={240} value={endSpreadMinutes} onChange={(e) => setEndSpreadMinutes(e.target.value)} />
            </div>
            <div className="sm:col-span-3">
              <Button type="submit" size="sm" disabled={busy}>
                Create Schedule
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-primary" />
            Your Drip Schedules
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {schedules.map((s) => (
            <div key={s._id} className="rounded-xl border p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-sm">{s.name}</span>
                  <Badge variant={s.active ? 'default' : 'secondary'}>
                    {s.active ? 'Active' : 'Paused'}
                  </Badge>
                  <Badge variant="outline">{s.queuedCount || 0} queued</Badge>
                </div>
                <p className="text-muted-foreground">
                  {s.timesOfDay?.join(', ')} ({s.timezone}) · {s.perRun}/run · Next:{' '}
                  {s.nextRunAt ? new Date(s.nextRunAt).toLocaleString() : '—'}
                </p>
                {s.pausedReason && <p className="text-destructive">{s.pausedReason}</p>}
              </div>
              <div className="flex items-center gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setSelectedId(s._id)}>
                  Preview
                </Button>
                <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => handleToggle(s)}>
                  {s.active ? <Pause className="h-3.5 w-3.5 mr-1" /> : <Play className="h-3.5 w-3.5 mr-1" />}
                  {s.active ? 'Pause' : 'Resume'}
                </Button>
                <Button type="button" size="sm" disabled={busy} onClick={() => handleRunNow(s)}>
                  <RefreshCw className="h-3.5 w-3.5 mr-1" />
                  Run Now
                </Button>
              </div>
            </div>
          ))}
          {schedules.length === 0 && (
            <p className="text-xs text-muted-foreground">No drip schedules created yet.</p>
          )}
        </CardContent>
      </Card>

      {selectedId && previewQuery.data?.timeline && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Upcoming Schedule Timeline Preview</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 text-xs">
            {previewQuery.data.timeline.map((slot) => (
              <div key={slot.slot} className="flex justify-between border-b last:border-0 py-1.5">
                <span>Slot #{slot.slot}</span>
                <span className="font-mono text-muted-foreground">
                  Starts {new Date(slot.startsAt).toLocaleString()} → Ends{' '}
                  {new Date(slot.endsAt).toLocaleString()}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
