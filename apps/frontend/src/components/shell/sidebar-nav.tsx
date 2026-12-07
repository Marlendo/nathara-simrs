"use client";

/**
 * @file sidebar-nav.tsx
 * @path apps/frontend/src/components/shell/sidebar-nav.tsx
 * @description Navigasi sidebar enterprise: 4 grup expandable, active route,
 *   collapse via SidebarProvider, dan drawer mobile via Sheet bawaan primitive.
 * @see plan/sa_simrs_0008_audit_ui.md §3.2, §5 D7
 */

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger
} from "@/components/ui/collapsible";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem
} from "@/components/ui/sidebar";
import type { NavGroupData } from "@/lib/shell/navigation";

export function SidebarNav({ groups }: { groups: readonly NavGroupData[] }) {
  const pathname = usePathname();

  return (
    <div className="flex flex-col gap-1">
      {groups.map((group) => {
        const GroupIcon = group.icon;
        const groupActive = group.items.some(
          (item) => pathname === item.url || pathname.startsWith(`${item.url}/`)
        );

        return (
          <SidebarGroup key={group.title}>
            <SidebarGroupLabel>{group.title}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                <Collapsible asChild defaultOpen={groupActive} className="group/collapsible">
                  <SidebarMenuItem>
                    <CollapsibleTrigger asChild>
                      <SidebarMenuButton tooltip={group.title} isActive={groupActive}>
                        <GroupIcon />
                        <span>{group.title}</span>
                        <ChevronRight className="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
                      </SidebarMenuButton>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <SidebarMenuSub>
                        {group.items.map((item) => {
                          const active =
                            pathname === item.url || pathname.startsWith(`${item.url}/`);
                          return (
                            <SidebarMenuSubItem key={item.url}>
                              <SidebarMenuSubButton asChild isActive={active}>
                                <Link href={item.url}>
                                  <span>{item.title}</span>
                                </Link>
                              </SidebarMenuSubButton>
                            </SidebarMenuSubItem>
                          );
                        })}
                      </SidebarMenuSub>
                    </CollapsibleContent>
                  </SidebarMenuItem>
                </Collapsible>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        );
      })}
    </div>
  );
}
