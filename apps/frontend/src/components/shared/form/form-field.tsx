"use client";

/**
 * @file form-field.tsx
 * @path apps/frontend/src/components/shared/form/form-field.tsx
 * @description Field RHF+Zod siap pakai: label, kontrol, deskripsi, pesan error (ID).
 * @see plan/sa_simrs_0008_audit_ui.md §5 D6 (form manual panjang).
 *
 * KOMPOSISI di atas `ui/form.tsx` (shadcn KEEP — JANGAN duplikat FormField/FormItem).
 * Schema Zod dan logika submit tetap di feature layer.
 */

import type { ReactNode } from "react";
import type {
  Control,
  ControllerRenderProps,
  FieldPath,
  FieldValues
} from "react-hook-form";

import {
  FormControl,
  FormDescription,
  FormField as RhfFormField,
  FormItem,
  FormLabel,
  FormMessage
} from "@/components/ui/form";

export type FormFieldProps<
  TFieldValues extends FieldValues,
  TName extends FieldPath<TFieldValues>
> = {
  control: Control<TFieldValues>;
  name: TName;
  label: string;
  description?: string;
  required?: boolean;
  /** Render kontrol (Input/Select/Textarea) dengan `field` dari react-hook-form. */
  children: (field: ControllerRenderProps<TFieldValues, TName>) => ReactNode;
};

export function FormField<
  TFieldValues extends FieldValues,
  TName extends FieldPath<TFieldValues>
>({
  control,
  name,
  label,
  description,
  required = false,
  children
}: FormFieldProps<TFieldValues, TName>) {
  return (
    <RhfFormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>
            {label}
            {required ? (
              <span aria-hidden="true" className="text-destructive">
                {" "}
                *
              </span>
            ) : null}
          </FormLabel>
          <FormControl>{children(field)}</FormControl>
          {description ? <FormDescription>{description}</FormDescription> : null}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}
