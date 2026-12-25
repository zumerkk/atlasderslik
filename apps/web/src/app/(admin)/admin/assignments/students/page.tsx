"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Plus, Loader2, CheckCircle, AlertCircle, Trash2, GraduationCap } from "lucide-react";
import { apiGet, apiPost, apiDelete } from "@/lib/api";

interface Grade { _id: string; level: number; label?: string; isActive?: boolean; }
interface Student { _id: string; firstName: string; lastName: string; email: string; isActive?: boolean; }
interface Enrollment {
    _id: string;
    studentId: { _id: string; firstName: string; lastName: string; email: string } | null;
    gradeId: { _id: string; level: number; label?: string } | null;
    enrollmentDate: string;
    accessSource?: "manual" | "package";
    accessGranted: boolean;
    activePaidGrant: boolean;
    accessEndsAt?: string | null;
}

export default function StudentEnrollmentsPage() {
    const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
    const [grades, setGrades] = useState<Grade[]>([]);
    const [students, setStudents] = useState<Student[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

    const [dialogOpen, setDialogOpen] = useState(false);
    const [selectedGrade, setSelectedGrade] = useState("");
    const [selectedStudent, setSelectedStudent] = useState("");

    const [deleteItem, setDeleteItem] = useState<Enrollment | null>(null);
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

    useEffect(() => { fetchAll(); }, []);
    useEffect(() => { if (feedback) { const t = setTimeout(() => setFeedback(null), 3000); return () => clearTimeout(t); } }, [feedback]);

    const fetchAll = async () => {
        setLoadError("");
        try {
            const [enrollRes, gradeRes, usersRes] = await Promise.all([
                apiGet("/education/student-enrollments"),
                apiGet("/education/grades"),
                apiGet("/users?role=STUDENT"),
            ]);
            if (!enrollRes.ok || !gradeRes.ok || !usersRes.ok) throw new Error("Incomplete enrollment data");
            const [nextEnrollments, nextGrades, nextStudents] = await Promise.all([enrollRes.json(), gradeRes.json(), usersRes.json()]);
            if (![nextEnrollments, nextGrades, nextStudents].every(Array.isArray)) throw new Error("Invalid enrollment data");
            setEnrollments(nextEnrollments); setGrades(nextGrades); setStudents(nextStudents);
        } catch { setLoadError("Öğrenci kayıtları ve sınıf bilgileri yüklenemedi. Lütfen yeniden deneyin."); }
        finally { setLoading(false); }
    };

    const handleCreate = async () => {
        if (!selectedGrade || !selectedStudent) return;
        setSubmitting(true); setFeedback(null);
        try {
            const res = await apiPost("/education/student-enrollments", { gradeId: selectedGrade, studentId: selectedStudent });
            if (res.ok) {
                setFeedback({ type: "success", message: "Öğrenci başarıyla kaydedildi!" });
                setDialogOpen(false);
                setSelectedGrade(""); setSelectedStudent("");
                fetchAll();
            } else {
                const data = await res.json().catch(() => ({}));
                setFeedback({ type: "error", message: data.message || "Kayıt başarısız." });
            }
        } catch { setFeedback({ type: "error", message: "Bir hata oluştu." }); }
        finally { setSubmitting(false); }
    };

    const handleDelete = async () => {
        if (!deleteItem) return;
        setSubmitting(true);
        try {
            const res = await apiDelete(`/education/student-enrollments/${deleteItem._id}`);
            if (res.ok) { setFeedback({ type: "success", message: "Kayıt silindi!" }); setDeleteDialogOpen(false); fetchAll(); }
            else { const data = await res.json().catch(() => ({})); setFeedback({ type: "error", message: typeof data.message === "string" ? data.message : "Silme başarısız." }); }
        } catch { setFeedback({ type: "error", message: "Bir hata oluştu." }); }
        finally { setSubmitting(false); }
    };

    const selectClass = "flex h-11 w-full rounded-xl border border-input bg-background px-4 py-2 text-sm shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-ring/30 focus:border-ring";
    const activeGrades = grades.filter(grade => grade.isActive !== false);
    const activeStudents = students.filter(student => student.isActive !== false);
    const activeStudentIds = new Set(activeStudents.map(student => student._id));
    const activeGradeIds = new Set(activeGrades.map(grade => grade._id));
    const hasActiveClass = (enrollment: Enrollment) => !!enrollment.gradeId && activeGradeIds.has(enrollment.gradeId._id);
    const studentsWithAccess = new Set(enrollments.filter(enrollment => enrollment.accessGranted && hasActiveClass(enrollment)).map(enrollment => enrollment.studentId?._id));
    const studentsNeedingClass = new Set(enrollments.filter(enrollment => enrollment.studentId && activeStudentIds.has(enrollment.studentId._id) && enrollment.accessGranted && !hasActiveClass(enrollment)
        && !studentsWithAccess.has(enrollment.studentId._id)).map(enrollment => enrollment.studentId!._id));

    return (
        <div className="space-y-6 animate-fade-in">
            <PageHeader title="Öğrenci Kayıtları" description="Kurum kayıtlarını ve satın alınmış ders haklarını inceleyin.">
                <Button disabled={loading || !!loadError} onClick={() => setDialogOpen(true)}>
                    <Plus className="h-4 w-4" />
                    Yeni Kayıt
                </Button>
            </PageHeader>

            {!loading && !loadError && studentsNeedingClass.size > 0 && (
                <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                    <p className="font-semibold">{studentsNeedingClass.size} öğrencinin güncel sınıf bağlantısı eksik.</p>
                    <p className="mt-1">Bu öğrencilerin derslere ve AtlasAI müfredatına erişebilmesi için aşağıdaki “Sınıf seç” düğmesiyle doğru sınıfı belirleyin.</p>
                </div>
            )}
            {loadError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{loadError}<Button variant="outline" size="sm" className="ml-3" onClick={fetchAll}>Yeniden dene</Button></div>}

            {/* Feedback */}
            {feedback && (
                <div className={`flex items-center gap-2 px-4 py-3 rounded-xl text-sm animate-toast-in ${feedback.type === "success" ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-rose-50 text-rose-700 border border-rose-200"
                    }`}>
                    {feedback.type === "success" ? <CheckCircle className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
                    {feedback.message}
                </div>
            )}

            {/* Table */}
            {loading ? (
                <div className="space-y-3">
                    {[1, 2, 3].map(i => <div key={i} className="skeleton h-14 rounded-xl" />)}
                </div>
            ) : loadError ? null : enrollments.length === 0 ? (
                <EmptyState icon={GraduationCap} title="Henüz öğrenci kayıt edilmemiş" description="'Yeni Kayıt' butonunu kullanarak öğrenci ekleyin." />
            ) : (
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>Öğrenci</TableHead>
                            <TableHead>E-posta</TableHead>
                            <TableHead>Sınıf</TableHead>
                            <TableHead>Kayıt Tarihi</TableHead>
                            <TableHead>Erişim</TableHead>
                            <TableHead className="text-right">İşlemler</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {enrollments.map((e) => (
                            <TableRow key={e._id}>
                                <TableCell className="font-semibold">{e.studentId?.firstName} {e.studentId?.lastName}</TableCell>
                                <TableCell className="text-muted-foreground">{e.studentId?.email}</TableCell>
                                <TableCell>
                                    <Badge variant={hasActiveClass(e) ? "info" : "warning"}>{e.gradeId ? e.gradeId.label || `${e.gradeId.level}. Sınıf` : "Sınıf bağlantısı bulunamadı"}</Badge>
                                    {e.gradeId && !hasActiveClass(e) && <p className="mt-1 text-xs text-muted-foreground">Sınıf aktif değil.</p>}
                                </TableCell>
                                <TableCell className="text-muted-foreground">{new Date(e.enrollmentDate).toLocaleDateString("tr-TR")}</TableCell>
                                <TableCell><Badge variant={e.accessGranted && hasActiveClass(e) ? "success" : "warning"}>{e.accessSource === "package" ? "Satın alma" : "Kurum kaydı"} · {e.accessGranted && hasActiveClass(e) ? "Açık" : "Kapalı"}</Badge><p className="mt-1 text-xs text-muted-foreground">{!hasActiveClass(e) ? "Güncel sınıf bağlantısı doğrulanmalı." : e.accessEndsAt ? `Bitiş: ${new Date(e.accessEndsAt).toLocaleDateString("tr-TR")}` : e.accessGranted ? "Süresiz kurum veya tek seferlik paket hakkı" : "Geçerli paket hakkı bulunmuyor"}</p></TableCell>
                                <TableCell className="text-right">
                                    {e.studentId && studentsNeedingClass.has(e.studentId._id) && (
                                        <Button variant="outline" size="sm" className="mr-2" onClick={() => { setSelectedStudent(e.studentId!._id); setSelectedGrade(""); setDialogOpen(true); }}>
                                            Sınıf seç
                                        </Button>
                                    )}
                                    <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" disabled={e.activePaidGrant} title={e.activePaidGrant ? "Aktif satın alma hakkını Siparişler ekranından inceleyin" : "Kurum kaydını kaldır"} aria-label="Kurum kaydını kaldır" onClick={() => { setDeleteItem(e); setDeleteDialogOpen(true); }}>
                                        <Trash2 className="h-4 w-4" />
                                    </Button>
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            )}

            {/* Create Dialog */}
            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Yeni Öğrenci Kaydı</DialogTitle>
                        <DialogDescription>Bu işlem öğrenciyi sınıfa süresiz kurum hakkıyla kaydeder; ödeme oluşturmaz. Aynı sınıftaki satın alma kaydı varsa kurum kaydına dönüştürür.</DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                        <div className="grid gap-2">
                            <label className="text-sm font-medium">Öğrenci</label>
                            <select className={selectClass} value={selectedStudent} onChange={(e) => setSelectedStudent(e.target.value)}>
                                <option value="">Öğrenci Seçin</option>
                                {activeStudents.map(s => <option key={s._id} value={s._id}>{s.firstName} {s.lastName} ({s.email})</option>)}
                            </select>
                        </div>
                        <div className="grid gap-2">
                            <label className="text-sm font-medium">Sınıf</label>
                            <select className={selectClass} value={selectedGrade} onChange={(e) => setSelectedGrade(e.target.value)}>
                                <option value="">Sınıf Seçin</option>
                                {activeGrades.map(g => <option key={g._id} value={g._id}>{g.label || `${g.level}. Sınıf`}</option>)}
                            </select>
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setDialogOpen(false)}>İptal</Button>
                        <Button onClick={handleCreate} disabled={submitting || !selectedGrade || !selectedStudent}>
                            {submitting && <Loader2 className="h-4 w-4 animate-spin" />} Kaydet
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Delete Dialog */}
            <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Kayıt Sil</DialogTitle>
                        <DialogDescription>Bu kayıt geri alınamaz şekilde silinecek. Emin misiniz?</DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setDeleteDialogOpen(false)}>İptal</Button>
                        <Button variant="destructive" onClick={handleDelete} disabled={submitting}>
                            {submitting && <Loader2 className="h-4 w-4 animate-spin" />} Sil
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
