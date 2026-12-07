"use client";

/**
 * @file theme-toggle.tsx
 * @path apps/frontend/src/components/theme-toggle.tsx
 * @description Toggle tema 3 mode (Terang/Gelap/Sistem) untuk header shell.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";

const THEME_OPTIONS = [
  { value: "light", label: "Terang", icon: Sun },
  { value: "dark", label: "Gelap", icon: Moon },
  { value: "system", label: "Sistem", icon: Monitor }
] as const;

export function ThemeToggle() {
  const [mounted, setMounted] = useState(false);
  const { theme, setTheme } = useTheme();

  useEffect(() => {
    setMounted(true);
  }, []);

  // Server & client harus render markup identik sebelum mount (theme hanya ada di localStorage).
  const activeValue = mounted ? (theme ?? "system") : "system";
  const ActiveIcon = THEME_OPTIONS.find((option) => option.value === activeValue)?.icon ?? Monitor;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Ubah tema tampilan" title="Tema tampilan">
          <ActiveIcon aria-hidden="true" />
          <span className="sr-only">Tema tampilan</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Tema tampilan</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {THEME_OPTIONS.map(({ value, label, icon: Icon }) => (
          <DropdownMenuItem
            key={value}
            onSelect={() => setTheme(value)}
            aria-current={activeValue === value ? "true" : undefined}
          >
            <Icon aria-hidden="true" />
            {label}
            {activeValue === value ? <span className="ml-auto text-xs text-muted-foreground">Aktif</span> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
