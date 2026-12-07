'use client';

/**
 * @file stat-card.tsx
 * @path apps/frontend/src/components/audit/stat-card.tsx
 * @description Kartu statistik audit log — token design system (D3).
 * @see plan/sa_simrs_0008_audit_ui.md §5 D3.
 */

import { Activity, LogIn, Pencil, AlertCircle } from 'lucide-react';

import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

interface StatCardProps {
  title: string;
  value: number;
  icon: React.ReactNode;
  color: 'green' | 'blue' | 'purple' | 'red';
}

const TONE_CLASS = {
  green: 'bg-success/10 text-success',
  blue: 'bg-info/10 text-info',
  purple: 'bg-primary/10 text-primary',
  red: 'bg-destructive/10 text-destructive',
} as const;

export function AuditStatCard({ title, value, icon, color }: StatCardProps) {
  return (
    <Card className="border-border shadow-card">
      <CardContent className="p-6">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-muted-foreground">{title}</p>
            <p className="mt-2 text-3xl font-bold text-foreground">{value.toLocaleString('id-ID')}</p>
          </div>
          <div className={cn('rounded-card p-3', TONE_CLASS[color])}>
            {icon}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export function AuditStatsSection({ stats }: any) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
      <AuditStatCard title="Total aktivitas hari ini" value={stats?.totalActivityToday || 0} icon={<Activity className="size-6" />} color="blue" />
      <AuditStatCard title="Total login" value={stats?.totalLogin || 0} icon={<LogIn className="size-6" />} color="green" />
      <AuditStatCard title="Perubahan data" value={stats?.totalDataChanges || 0} icon={<Pencil className="size-6" />} color="purple" />
      <AuditStatCard title="Error sistem" value={stats?.totalErrors || 0} icon={<AlertCircle className="size-6" />} color="red" />
    </div>
  );
}
