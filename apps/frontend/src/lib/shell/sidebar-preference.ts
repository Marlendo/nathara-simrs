"use client";

/**
 * @file sidebar-preference.ts
 * @path apps/frontend/src/lib/shell/sidebar-preference.ts
 * @description Preferensi buka/tutup sidebar yang dipertahankan lintas reload.
 *   Menggunakan cookie `sidebar_state` yang sudah ditulis ui/sidebar.tsx —
 *   TANPA storage baru, TANPA mengubah primitive shadcn.
 */

import { useEffect, useState } from "react";

const SIDEBAR_COOKIE_NAME = "sidebar_state";

export function useSidebarPreference() {
  const [defaultOpen, setDefaultOpen] = useState(true);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const entry = document.cookie
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${SIDEBAR_COOKIE_NAME}=`));
    if (entry) setDefaultOpen(entry.split("=")[1] !== "false");
    setReady(true);
  }, []);

  // `key` di SidebarProvider memaksa provider membaca nilai tersimpan sekali
  // setelah mount, sehingga tidak ada mismatch SSR/client.
  return { defaultOpen, ready, storageKey: defaultOpen ? "sidebar-open" : "sidebar-closed" };
}
