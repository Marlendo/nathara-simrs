"use client";

/**
 * @file app-sidebar.tsx
 * @path apps/frontend/src/components/app-sidebar.tsx
 * @description Sidebar enterprise Nathara SIMRS: brand, 4 grup navigasi,
 *   collapse/expand, active route, drawer mobile (via primitive), footer user.
 * @see plan/sa_simrs_0008_audit_ui.md §3.2 · master prompt §5
 */

import { ClipboardList } from "lucide-react";
import type { ComponentProps } from "react";

import { NavUser } from "@/components/nav-user";
import { SidebarNav } from "@/components/shell/sidebar-nav";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail
} from "@/components/ui/sidebar";
import {
  LEGACY_NAV_GROUPS,
  type NavGroupData
} from "@/lib/shell/navigation";

export function AppSidebar({
  user,
  onLogout,
  groups,
  ...props
}: ComponentProps<typeof Sidebar> & {
  user: { name: string; role: string };
  onLogout: () => void;
  groups?: readonly NavGroupData[];
}) {
  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg">
              <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                <ClipboardList className="size-4" />
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-semibold">Nathara SIMRS</span>
                <span className="truncate text-xs text-muted-foreground">
                  Sistem Informasi RS
                </span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarNav groups={groups ?? LEGACY_NAV_GROUPS} />
      </SidebarContent>
      <SidebarFooter>
        <NavUser user={user} onLogout={onLogout} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
