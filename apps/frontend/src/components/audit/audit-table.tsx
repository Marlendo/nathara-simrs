'use client';

/**
 * @file audit-table.tsx
 * @path apps/frontend/src/components/audit/audit-table.tsx
 * @description Tabel log audit — disatukan dengan token design system (D3).
 * @see plan/sa_simrs_0008_audit_ui.md §5 D3, D5.
 */

import { formatDistanceToNow } from 'date-fns';
import { id } from 'date-fns/locale';

import { TableSkeleton } from '@/components/shared/feedback';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { AuditLogRecord } from '@/lib/audit-api';
import { getActionLabel, getActionColor, getStatusLabel, getStatusColor, getModuleLabel } from '@/lib/audit-utils';

interface AuditLogTableProps {
  logs: AuditLogRecord[];
  isLoading: boolean;
}

export function AuditLogTable({ logs, isLoading }: AuditLogTableProps) {
  if (isLoading) return <TableSkeleton columns={8} rows={8} />;

  return (
    <div className="overflow-x-auto rounded-card border border-border bg-card">
      <Table>
        <TableHeader className="bg-muted/50">
          <TableRow className="border-b border-border">
            <TableHead className="font-semibold">Waktu</TableHead>
            <TableHead className="font-semibold">Pengguna</TableHead>
            <TableHead className="font-semibold">Peran</TableHead>
            <TableHead className="font-semibold">Modul</TableHead>
            <TableHead className="font-semibold">Aktivitas</TableHead>
            <TableHead className="font-semibold">Deskripsi</TableHead>
            <TableHead className="font-semibold">Status</TableHead>
            <TableHead className="font-semibold">Alamat IP</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {logs.map((log) => (
            <TableRow key={log.id} className="border-b border-border transition-colors hover:bg-muted/40">
              <TableCell className="text-sm text-muted-foreground">
                {formatDistanceToNow(new Date(log.createdAt), { addSuffix: true, locale: id })}
                <div className="text-xs">
                  {new Date(log.createdAt).toLocaleString('id-ID')}
                </div>
              </TableCell>
              <TableCell>
                <div className="text-sm font-medium text-foreground">{log.actor?.name || '-'}</div>
                <div className="text-xs text-muted-foreground">{log.actor?.email || '-'}</div>
              </TableCell>
              <TableCell className="text-sm text-muted-foreground">
                {log.actor?.roles[0]?.role.name || '-'}
              </TableCell>
              <TableCell className="text-sm text-muted-foreground">
                {getModuleLabel(log.module)}
              </TableCell>
              <TableCell>
                <Badge className={getActionColor(log.action)}>{getActionLabel(log.action)}</Badge>
              </TableCell>
              <TableCell className="max-w-xs truncate text-sm text-muted-foreground">
                {log.description || '-'}
              </TableCell>
              <TableCell>
                <Badge className={getStatusColor(log.status)}>{getStatusLabel(log.status)}</Badge>
              </TableCell>
              <TableCell className="font-mono text-sm text-muted-foreground">
                {log.ip || '-'}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
