/**
 * @file dashboard-departments-detail.tsx
 * @path apps/frontend-vite/src/routes/dashboard-departments-detail.tsx
 * @description [SA-SIMRS-0035] Detail departemen Nathara SIMRS: info departemen,
 *   tabel anggota (dokter/staf) + tambah/pindah & keluarkan anggota.
 *   Pintu internal `/departments/:id`; gating `departments.read` (route) / `departments.write` (aksi).
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Search, UserPlus, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { PageContainer, PageHeader } from "@/components/shared";
import { DataTable } from "@/components/shared/data-table";
import type { DataTableColumn } from "@/components/shared/data-table";
import { ErrorState, LoadingState, toast } from "@/components/shared/feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator
} from "@/components/ui/breadcrumb";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle
} from "@/components/ui/sheet";
import {
  addDepartmentMember,
  getDepartmentCandidates,
  getDepartmentMembers,
  removeDepartmentMember
} from "@/lib/hospital-admin-api";
import type { DepartmentCandidate, DepartmentCandidatesResponse } from "@/lib/hospital-admin-api";
import { getApiErrorMessage as getApiError } from "@/lib/simrs-api";
import { Link, useParams } from "@/lib/navigation";
import { hasPermission } from "@/lib/nav/registry";
import { getMyProfile } from "@/lib/profile-api";

type MemberType = "doctor" | "staff";
type MemberRow = {
  id: string;
  name: string;
  type: MemberType;
  code?: string;
  roleKeys?: string[];
  departmentId: string | null;
};

const NOT_FOUND_MESSAGE =
  "Departemen tidak ditemukan atau bukan milik rumah sakit sesi.";

/** [DEV-SIMRS-0068] Daftar kandidat dipisah agar render-nya diuji langsung dengan bentuk respons API aktual. */
export function DepartmentCandidatesList({
  adding,
  candidates,
  onAdd
}: {
  adding: boolean;
  candidates: DepartmentCandidatesResponse | undefined;
  onAdd: (candidate: DepartmentCandidate) => void;
}) {
  if (!candidates) return null;
  if (candidates.data.length === 0) {
    return <p className="text-sm text-muted-foreground">Tidak ada kandidat yang cocok.</p>;
  }
  return (
    <div className="space-y-2">
      {candidates.data.map((candidate) => (
        <div
          key={`${candidate.type}:${candidate.id}`}
          className="flex items-center justify-between gap-3 rounded-md border p-3"
        >
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">
              {candidate.name}
              {candidate.code ? <span className="ml-1 font-mono text-xs text-muted-foreground">({candidate.code})</span> : null}
            </p>
            {(candidate.roleKeys ?? []).length > 0 ? (
              <p className="text-xs text-muted-foreground">{(candidate.roleKeys ?? []).join(", ")}</p>
            ) : null}
            {candidate.needsMove ? (
              <p className="text-xs text-amber-700">
                Saat ini di {candidate.currentDepartmentCode ?? "departemen lain"} — akan dipindah
              </p>
            ) : null}
          </div>
          <Button
            disabled={adding}
            onClick={() => onAdd(candidate)}
            size="sm"
          >
            Tambah
          </Button>
        </div>
      ))}
    </div>
  );
}

export default function DashboardDepartmentsDetailPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const [addOpen, setAddOpen] = useState(false);
  const [candidateType, setCandidateType] = useState<MemberType>("doctor");
  const [searchInput, setSearchInput] = useState("");
  const [queryText, setQueryText] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setQueryText(searchInput.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const profile = useQuery({ queryKey: ["profile"], queryFn: getMyProfile });
  const canWrite = hasPermission(profile.data ?? { permissions: [], roles: [] }, "departments.write");

  const members = useQuery({
    queryKey: ["department-members", id],
    queryFn: () => getDepartmentMembers(id),
    retry: false
  });

  const candidates = useQuery({
    queryKey: ["department-candidates", id, candidateType, queryText],
    queryFn: () =>
      getDepartmentCandidates(id, {
        type: candidateType,
        q: queryText || undefined,
        page: 1,
        limit: 50
      }),
    enabled: addOpen && canWrite,
    retry: false
  });

  const invalidate = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["department-members", id] }),
      qc.invalidateQueries({ queryKey: ["department-candidates"] }),
      qc.invalidateQueries({ queryKey: ["departments"] }),
      qc.invalidateQueries({ queryKey: ["appointments", "doctors-options"] }),
      qc.invalidateQueries({ queryKey: ["queues", "doctors-options"] }),
      qc.invalidateQueries({ queryKey: ["dashboard-visits", "doctors"] })
    ]);
  };

  const add = useMutation({
    mutationFn: (candidate: { id: string; type: MemberType }) =>
      addDepartmentMember(id, candidate.type, candidate.id),
    onSuccess: async (_result, variables) => {
      setActionError(null);
      toast.success(variables.type === "doctor" ? "Dokter ditambahkan ke departemen" : "Staf ditambahkan ke departemen");
      await invalidate();
    },
    onError: (error) => {
      const message = getApiError(error);
      setActionError(message);
      toast.error(message);
    }
  });

  const remove = useMutation({
    mutationFn: (row: MemberRow) => removeDepartmentMember(id, row.type, row.id),
    onSuccess: async () => {
      setActionError(null);
      toast.success("Anggota dikeluarkan dari departemen");
      await invalidate();
    },
    onError: (error) => {
      const message = getApiError(error);
      setActionError(message);
      toast.error(message);
    }
  });

  const rows = useMemo<MemberRow[]>(() => {
    if (!members.data) return [];
    return [
      ...members.data.doctors.map((d) => ({ ...d, type: "doctor" as const })),
      ...members.data.staff.map((s) => ({ ...s, type: "staff" as const }))
    ];
  }, [members.data]);

  const columns = useMemo<DataTableColumn<MemberRow>[]>(
    () => [
      {
        id: "name",
        header: "Nama",
        sortable: true,
        value: (row) => row.name,
        cell: (row) => <span className="font-medium">{row.name}</span>
      },
      {
        id: "type",
        header: "Tipe",
        sortable: true,
        value: (row) => (row.type === "doctor" ? "Dokter" : "Staf"),
        cell: (row) => <Badge variant="outline">{row.type === "doctor" ? "Dokter" : "Staf"}</Badge>
      },
      {
        id: "code",
        header: "Kode / Role",
        value: (row) => row.code ?? (row.roleKeys ?? []).join(", "),
        cell: (row) =>
          row.type === "doctor" ? (
            <span className="font-mono text-xs">{row.code ?? "—"}</span>
          ) : (
            <span className="text-xs text-muted-foreground">
              {(row.roleKeys ?? []).join(", ") || "—"}
            </span>
          )
      }
    ],
    []
  );

  if (members.isLoading) {
    return (
      <PageContainer>
        <LoadingState label="Memuat detail departemen..." />
      </PageContainer>
    );
  }
  if (members.isError || !members.data) {
    const status = (members.error as { response?: { status?: number } } | null)?.response?.status;
    const message = status === 404
      ? NOT_FOUND_MESSAGE
      : members.isError
        ? getApiError(members.error)
        : NOT_FOUND_MESSAGE;
    return (
      <PageContainer>
        <Breadcrumb className="mb-4">
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink asChild>
                <Link href="/dashboard/departments">Departemen</Link>
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>Detail</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
        <ErrorState
          message={message}
          onRetry={status === 404 ? undefined : () => { void members.refetch(); }}
          title="Departemen tidak tersedia"
        />
        <div className="mt-4">
          <Link href="/dashboard/departments" className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
            <ArrowLeft className="h-4 w-4" /> Kembali ke Departemen
          </Link>
        </div>
      </PageContainer>
    );
  }

  const dept = members.data;
  const memberCount = dept._count.doctors + dept._count.users;

  return (
    <PageContainer>
      <Breadcrumb className="mb-4">
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link href="/dashboard/departments">Departemen</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{dept.name}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <PageHeader
        action={
          canWrite ? (
            <Button onClick={() => { setActionError(null); setAddOpen(true); }}>
              <UserPlus className="mr-2 h-4 w-4" /> Tambah anggota
            </Button>
          ) : null
        }
        description={dept.description ?? "Unit / poli rumah sakit."}
        title={`${dept.name} (${dept.code})`}
      />

      {actionError ? (
        <div role="alert" className="mb-4 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          {actionError}
        </div>
      ) : null}

      <Card className="mb-4">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Users className="h-4 w-4" /> Informasi departemen
          </CardTitle>
          <CardDescription>Anggota terikat pada satu departemen; dokter tanpa departemen sah.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-3">
          <div>
            <p className="text-xs text-muted-foreground">Nama</p>
            <p className="font-medium">{dept.name}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Kode</p>
            <p className="font-mono">{dept.code}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Jumlah anggota</p>
            <p className="font-medium">
              {memberCount} anggota ({dept._count.doctors} dokter, {dept._count.users} staf)
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Anggota departemen</CardTitle>
          <CardDescription>Dokter & staf yang saat ini ditempatkan di departemen ini.</CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            columns={columns}
            data={rows}
            emptyMessage="Belum ada anggota di departemen ini."
            getRowId={(row) => `${row.type}:${row.id}`}
            loading={members.isFetching}
            rowActions={(row) =>
              canWrite ? (
                <Button
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(row)}
                  size="sm"
                  variant="outline"
                >
                  Keluarkan
                </Button>
              ) : null
            }
            searchable={false}
          />
        </CardContent>
      </Card>

      <div className="mt-4">
        <Link href="/dashboard/departments" className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
          <ArrowLeft className="h-4 w-4" /> Kembali ke Departemen
        </Link>
      </div>

      <Sheet open={addOpen} onOpenChange={setAddOpen}>
        <SheetContent className="overflow-y-auto sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>Tambah anggota</SheetTitle>
            <SheetDescription>
              Pilih dokter atau staf rumah sakit sesi. Anggota yang sudah berdepartemen lain akan dipindah.
            </SheetDescription>
          </SheetHeader>
          <div className="mt-4 space-y-4">
            <div className="flex gap-2">
              <Button
                onClick={() => setCandidateType("doctor")}
                size="sm"
                variant={candidateType === "doctor" ? "default" : "outline"}
                type="button"
              >
                Dokter
              </Button>
              <Button
                onClick={() => setCandidateType("staff")}
                size="sm"
                variant={candidateType === "staff" ? "default" : "outline"}
                type="button"
              >
                Staf
              </Button>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                className="pl-8"
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={candidateType === "doctor" ? "Cari nama atau kode dokter…" : "Cari nama staf…"}
                value={searchInput}
              />
            </div>
            {candidates.isError ? (
              <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
                Gagal memuat kandidat: {getApiError(candidates.error)}
              </div>
            ) : null}
            {candidates.isLoading ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Memuat kandidat…
              </p>
            ) : null}
            {candidates.isSuccess ? (
              <DepartmentCandidatesList
                adding={add.isPending}
                candidates={candidates.data}
                onAdd={(candidate) => add.mutate({ id: candidate.id, type: candidateType })}
              />
            ) : null}
          </div>
        </SheetContent>
      </Sheet>
    </PageContainer>
  );
}
