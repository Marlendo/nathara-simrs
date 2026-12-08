/**
 * @file input.tsx
 * @path apps/frontend/src/components/ui/input.tsx
 * @description Komponen UI shadcn/ui: input.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import * as React from "react"

import { cn } from "@/lib/utils"

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "flex h-9 w-full rounded-control border border-input bg-background px-3 py-1 text-base transition-[border-color,box-shadow,background-color] hover:border-border-hover file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
          className
        )}
        ref={ref}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input }
