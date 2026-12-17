/**
 * @file navigation.tsx — adaptertipis Next-API → TanStack Router.
 * @description Satu-satunya jembatan API navigasi: seluruh hook di sini
 *   dibangun dari TanStack Router (`Link`, `useLocation`, `useNavigate`,
 *   `useParams`, `useRouter`, `useSearch`). TIDAK ada `next/*` di bundle.
 *   Call site page/components dipertahankan 1:1 (UI/UX + logika tak berubah).
 */
import {
  Link as RouterLink,
  useLocation,
  useNavigate,
  useParams as useRouterParams,
  useRouter as useRouterInternal,
  useSearch as useRouterSearch
} from "@tanstack/react-router";
import type { ComponentProps } from "react";

type RouterLinkProps = ComponentProps<typeof RouterLink>;

export function Link({ href, ...rest }: Omit<RouterLinkProps, "to"> & { href: string }) {
  return <RouterLink to={href as never} {...rest} />;
}

export function usePathname(): string {
  return useLocation().pathname;
}

export function useRouter() {
  const router = useRouterInternal();
  const navigate = useNavigate();
  return {
    // DEV-SIMRS-0023: search opsional agar guard bisa meneruskan `next` saat
    // memantul ke /login (callback SSO memakai pola navigate+search yang sama).
    replace: (to: string, search?: Record<string, string>) =>
      search
        ? navigate({ to: to as never, search: search as never, replace: true })
        : navigate({ to: to as never, replace: true }),
    push: (to: string) => navigate({ to: to as never }),
    back: () => router.history.back(),
    refresh: () => router.invalidate()
  };
}

export function useParams<T extends Record<string, string>>(): T {
  // `strict: false` melemahkan narrow type TanStack; cast eksplisit di sini
  // menjaga call site page 1:1 tanpa mengubah logika/apa pun yang dipanggil.
  const readParams = useRouterParams as unknown as (options: { strict: false }) => Record<string, string>;
  return readParams({ strict: false }) as T;
}

export function useSearchParams() {
  const search = useRouterSearch({ strict: false }) as Record<string, unknown>;
  return {
    get(key: string): string | null {
      const value = search[key];
      if (value == null) return null;
      return Array.isArray(value) ? String(value[0] ?? "") : String(value);
    },
    has(key: string): boolean {
      return key in search;
    },
    toString(): string {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(search)) {
        if (value == null) continue;
        if (Array.isArray(value)) for (const item of value) params.append(key, String(item));
        else params.set(key, String(value));
      }
      return params.toString();
    }
  };
}
