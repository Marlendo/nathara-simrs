/**
 * @file app-header.tsx
 * @path apps/frontend/src/components/shell/app-header.tsx
 * @description Header aplikasi: toggle sidebar, breadcrumb, konteks kerja,
 *   theme toggle existing, dan menu pengguna (Avatar inisial/nama/role/logout).
 *   Tidak pernah menampilkan UUID, email, atau token sesi.
 * @see plan/sa_simrs_0008_audit_ui.md §3.2, §7.4
 */

import { ChevronsUpDown, LogOut } from "lucide-react";
import { Link } from "@/lib/navigation";
import { Fragment } from "react";

import { ThemeToggle } from "@/components/theme-toggle";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { DISPLAY_NAME_FALLBACK } from "@/lib/display-name";
import type { Crumb } from "@/lib/shell/navigation";

type AppHeaderProps = {
  crumbs: Crumb[];
  user: { name: string; role: string; context?: string };
  onLogout: () => void;
};

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0];
  const last = parts[parts.length - 1];
  // SA-SIMRS-0017: label fallback helper → inisial tetap "NS" (bukan "PS"/"SU").
  if (!first || name.trim() === DISPLAY_NAME_FALLBACK) return "NS";
  if (!last || parts.length === 1) return first.slice(0, 2).toUpperCase();
  return `${first[0] ?? ""}${last[0] ?? ""}`.toUpperCase() || "NS";
}

export function AppHeader({ crumbs, user, onLogout }: AppHeaderProps) {
  const initials = initialsOf(user.name);

  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b border-border-subtle bg-background/95 px-4 backdrop-blur md:px-6">
      <SidebarTrigger className="-ml-1" aria-label="Buka atau tutup navigasi" />
      <Separator orientation="vertical" className="mr-1 hidden h-4 md:block" />
      <div className="min-w-0 flex-1">
        <Breadcrumb className="min-w-0">
          <BreadcrumbList className="flex-nowrap">
            {crumbs.map((crumb, index) => (
              <Fragment key={`${crumb.label}-${index}`}>
                {index > 0 ? <BreadcrumbSeparator /> : null}
                <BreadcrumbItem className="min-w-0">
                  {crumb.href ? (
                    <BreadcrumbLink asChild>
                      <Link href={crumb.href} className="truncate">
                        {crumb.label}
                      </Link>
                    </BreadcrumbLink>
                  ) : (
                    <BreadcrumbPage className="truncate">{crumb.label}</BreadcrumbPage>
                  )}
                </BreadcrumbItem>
              </Fragment>
            ))}
          </BreadcrumbList>
        </Breadcrumb>
        {user.context ? (
          <p className="truncate text-xs text-muted-foreground">{user.context}</p>
        ) : null}
      </div>

      <ThemeToggle />

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="gap-2 px-1.5 md:px-2"
            aria-label="Menu pengguna"
          >
            <Avatar className="h-7 w-7">
              <AvatarFallback className="text-xs">{initials}</AvatarFallback>
            </Avatar>
            <span className="hidden max-w-40 truncate text-sm font-medium md:inline">
              {user.name}
            </span>
            <ChevronsUpDown className="hidden size-4 text-muted-foreground md:inline" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel className="p-0 font-normal">
            <div className="flex items-center gap-2 px-2 py-2">
              <Avatar className="h-9 w-9">
                <AvatarFallback>{initials}</AvatarFallback>
              </Avatar>
              <div className="grid min-w-0 flex-1 text-left text-sm leading-tight">
                <span className="truncate font-semibold">{user.name}</span>
                <span className="truncate text-xs text-muted-foreground">{user.role}</span>
              </div>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={onLogout}>
            <LogOut />
            Keluar
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}
