/**
 * @file page.tsx
 * @path apps/frontend/src/app/(app)/files/page.tsx
 * @description Dokumen medis — design system Nathara SIMRS (FASE 6).
 * @see plan/sa_simrs_0008_audit_ui.md §5 D2/D4/D5.
 *
 * Penyimpanan tetap memakai API/upload existing (R2 di backend); NOL perubahan storage.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, UploadCloud } from "lucide-react";
import { useRef, useState } from "react";

import { PageContainer, PageHeader } from "@/components/shared";
import { DataTable } from "@/components/shared/data-table";
import type { DataTableColumn } from "@/components/shared/data-table";
import { toast } from "@/components/shared/feedback";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { downloadFile, getApiErrorMessage, listFiles, uploadFile } from "@/lib/simrs-api";
import type { FileObject } from "@/lib/types";

export default function FilesPage() {
  const [q, setQ] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const qc = useQueryClient();

  const files = useQuery({
    queryKey: ["files", q],
    queryFn: () => listFiles({ page: 1, limit: 100, q: q || undefined })
  });

  const upload = useMutation({
    mutationFn: uploadFile,
    onSuccess: async () => {
      toast.success("Berkas berhasil diunggah");
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setCreateOpen(false);
      await qc.invalidateQueries({ queryKey: ["files"] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error))
  });

  const handleDownload = async (id: string, filename: string) => {
    try {
      const blob = await downloadFile(id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    }
  };

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const allowedTypes = ["image/jpeg", "image/png", "image/jpg"];
    if (!allowedTypes.includes(file.type)) {
      toast.error("Hanya berkas JPG, PNG, dan JPEG yang diperbolehkan");
      if (fileInputRef.current) fileInputRef.current.value = "";
      setSelectedFile(null);
      return;
    }

    setSelectedFile(file);
  };

  const columns: DataTableColumn<FileObject>[] = [
    {
      id: "filename",
      header: "Nama berkas",
      sortable: true,
      cell: (row) => <span className="font-medium">{row.filename}</span>
    },
    { id: "mimeType", header: "Jenis", cell: (row) => row.mimeType },
    {
      id: "size",
      header: "Ukuran",
      sortable: true,
      align: "right",
      value: (row) => row.size,
      cell: (row) => `${Math.ceil(row.size / 1024)} KB`
    },
    {
      id: "createdAt",
      header: "Diunggah",
      sortable: true,
      value: (row) => row.createdAt,
      cell: (row) => new Date(row.createdAt).toLocaleString("id-ID")
    }
  ];

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) {
          setSelectedFile(null);
          if (fileInputRef.current) fileInputRef.current.value = "";
        }
        setCreateOpen(open);
      }}
      open={createOpen}
    >
      <PageContainer>
        <PageHeader
          action={
            <DialogTrigger asChild>
              <Button>Tambah Berkas</Button>
            </DialogTrigger>
          }
          description="Unggah dan kelola dokumen medis pasien."
          title="Dok Medis"
        />

        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Tambah Berkas</DialogTitle>
            <DialogDescription>Unggah dokumen medis pasien.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="medical-file">Berkas</Label>
            <Input
              id="medical-file"
              ref={fileInputRef}
              accept="image/jpeg,image/png,image/jpg"
              onChange={handleFileSelect}
              type="file"
            />
            <p className="text-sm text-muted-foreground">Format yang diterima: JPG, PNG, JPEG</p>
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button disabled={upload.isPending} type="button" variant="secondary">
                Batal
              </Button>
            </DialogClose>
            <Button
              disabled={upload.isPending}
              onClick={() => {
                if (!selectedFile) {
                  toast.error("Pilih berkas terlebih dahulu");
                  return;
                }
                upload.mutate(selectedFile);
              }}
            >
              <UploadCloud className="size-4" />
              {upload.isPending ? "Mengunggah…" : "Unggah"}
            </Button>
          </DialogFooter>
          </div>
        </DialogContent>

      <Card>
        <CardContent className="space-y-4 pt-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="file-search">Cari berkas</Label>
              <Input
                id="file-search"
                onChange={(event) => setQ(event.target.value)}
                placeholder="Cari nama berkas…"
                value={q}
              />
            </div>
            <Button
              disabled={files.isFetching}
              onClick={() => files.refetch()}
              variant="secondary"
            >
              Cari
            </Button>
          </div>

          <DataTable
            columns={columns}
            data={files.data?.data ?? []}
            emptyMessage="Belum ada berkas."
            error={files.isError ? getApiErrorMessage(files.error) : null}
            getRowId={(row) => row.id}
            loading={files.isLoading}
            onRetry={() => { void files.refetch(); }}
            rowActions={(row) => (
              <Button
                onClick={() => { void handleDownload(row.id, row.filename); }}
                size="sm"
                variant="outline"
              >
                <Download className="size-4" />
                Unduh
              </Button>
            )}
            searchable={false}
          />
        </CardContent>
      </Card>
    </PageContainer>
    </Dialog>
  );
}
