/**
 * @file nav-flat.tsx
 * @path apps/frontend/src/components/nav-flat.tsx
 * @description Navigasi datar untuk dashboard.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { Link } from "@/lib/navigation";
import { usePathname } from "@/lib/navigation";
import { resolveActiveNavUrl } from "@/lib/shell/navigation";
import type { LucideIcon } from "lucide-react";

import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem
} from "@/components/ui/sidebar";

export function NavFlat({
  items
}: {
  items: { title: string; url: string; icon?: LucideIcon }[];
}) {
  const pathname = usePathname();
  // [DEV-SIMRS-0046] SATU item aktif — aturan boundary `/` + match terpanjang.
  const activeUrl = resolveActiveNavUrl(pathname, items.map((item) => item.url));

  return (
    <SidebarGroup>
      <SidebarGroupLabel>Menu</SidebarGroupLabel>
      <SidebarMenu>
        {items.map((item) => (
          <SidebarMenuItem key={item.url}>
            <SidebarMenuButton
              asChild
              isActive={item.url === activeUrl}
              tooltip={item.title}
            >
              <Link href={item.url}>
                {item.icon && <item.icon />}
                <span>{item.title}</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </SidebarGroup>
  );
}
