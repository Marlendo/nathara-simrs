/**
 * @file providers.tsx
 * @path apps/frontend/src/app/providers.tsx
 * @description Provider global React: theme (3 mode), QueryClient, toast.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { ThemeProvider } from "next-themes";
import { useState } from "react";
import { Toaster } from "sonner";

import { queryRetryDelay, shouldRetryQuery } from "@/lib/query-retry";

export function Providers({ children }: { children: React.ReactNode }) {
  // SA-SIMRS-0025: default RQ v5 (retry 3× termasuk 429/401, staleTime 0,
  // refetchOnWindowFocus) memperparah 429 storm. Kebijakan retry 4xx = TIDAK
  // retry; Retry-After dihormati; cache 30 detik agar mount ulang tidak menembak
  // ulang endpoint yang sama.
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: shouldRetryQuery,
            retryDelay: queryRetryDelay,
            staleTime: 30_000,
            refetchOnWindowFocus: false
          }
        }
      })
  );
  const isDevelopment = import.meta.env.DEV;

  return (
    /**
     * 3 tema: light / dark / system (deteksi OS via enableSystem).
     * next-themes menyuntik inline script sebelum paint → no-flash,
     * dan menyimpan pilihan ke localStorage storageKey → persist.
     * <html suppressHydrationWarning> sudah ada di app/layout.tsx.
     */
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      enableColorScheme
      themes={["light", "dark", "system"]}
      storageKey="theme"
      disableTransitionOnChange
    >
      <QueryClientProvider client={client}>
        {children}
        <Toaster richColors />
        {isDevelopment ? <ReactQueryDevtools initialIsOpen={false} /> : null}
      </QueryClientProvider>
    </ThemeProvider>
  );
}
