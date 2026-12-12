"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Video as VideoIcon, Plus, Trash2, ExternalLink, PlayCircle, Loader2, CheckCircle, AlertCircle, Pencil } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { apiGet, apiPost, apiDelete, apiPatch } from "@/lib/api";
import { useRouter } from "next/navigation";
import { uploadLessonVideo } from "@/lib/lesson-video";
import { LessonVideoPlayer } from "@/components/lesson-video/lesson-video-player";
import { parseTeachingAssignments, type TeachingAssignment } from "@/lib/teaching-scope";

interface Video {
    _id: string;
    title: string;
    description: string;
    videoUrl: string;
    source?: 'link' | 'upload';
    gradeLevel: number;
    gradeId?: { _id: string; level: number; label?: string };
    subjectId: { _id: string; name: string };
    views: number;
}

export default function TeacherVideosPage() {
    const router = useRouter();
    const [videos, setVideos] = useState<Video[]>([]);
    const [assignments, setAssignments] = useState<TeachingAssignment[]>([]);
    const [assignmentsLoading, setAssignmentsLoading] = useState(true);
    const [assignmentsError, setAssignmentsError] = useState("");
    const [skippedAssignments, setSkippedAssignments] = useState(0);
    const [listError, setListError] = useState("");
    const [creationError, setCreationError] = useState("");
    const [statusLoading, setStatusLoading] = useState(true);
    const [statusError, setStatusError] = useState("");
    const [topicsLoading, setTopicsLoading] = useState(true);
    const [topicsError, setTopicsError] = useState("");
    const [reloadCount, setReloadCount] = useState(0);
    const optionsRequest = useRef(0);
    const assignmentSelection = useRef<{ assignmentId: string; gradeId: string; subjectId: string } | null>(null);
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [isDialogOpen, setIsDialogOpen] = useState(false);
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState<Video | null>(null);
    const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);
    const [sourceMode, setSourceMode] = useState<'link' | 'upload'>('upload');
    const [uploadFile, setUploadFile] = useState<File | null>(null);
    const [uploadLimits, setUploadLimits] = useState({ uploadReady: false, maxUploadMb: 256, maxDurationMinutes: 60 });
    const [curriculumTopics, setCurriculumTopics] = useState<{ id: string; name: string; gradeId: string; subjectId: string }[]>([]);
    const [topicId, setTopicId] = useState('');
    const [activeVideo, setActiveVideo] = useState<Video | null>(null);

    const [formData, setFormData] = useState({ title: "", description: "", videoUrl: "", assignmentId: "" });
    const [editDialogOpen, setEditDialogOpen] = useState(false);
    const [editTarget, setEditTarget] = useState<Video | null>(null);
    const [editFormData, setEditFormData] = useState({ title: "", description: "", videoUrl: "" });

    const fetchVideos = useCallback((signal?: AbortSignal) => {
        return apiGet('/education/videos', { signal, retries: 0, cache: 'no-store' }).then(async res => {
            if (!res.ok) throw new Error('Videolar alınamadı. Yeniden deneyin.');
            const data: unknown = await res.json();
            if (!Array.isArray(data)) throw new Error('Video listesi alınamadı. Yeniden deneyin.');
            if (!signal?.aborted) { setVideos(data.filter((row: Video | null): row is Video => !!row && typeof row === 'object' && typeof row._id === 'string')); setListError(''); }
        }).catch(error => { if (!signal?.aborted) setListError(error instanceof Error ? error.message : 'Videolar alınamadı.'); })
            .finally(() => { if (!signal?.aborted) setLoading(false); });
    }, []);

    const refreshOptions = useCallback(async (signal: AbortSignal) => {
        const requestId = ++optionsRequest.current;
        const current = () => !signal.aborted && requestId === optionsRequest.current;
        await Promise.allSettled([
            (async () => {
                try {
                    const res = await apiGet('/education/teacher-assignments/mine', { signal, retries: 0, cache: 'no-store' });
                    if (!res.ok) throw new Error('Ders atamaları alınamadı. Yeniden deneyin.');
                    const parsed = parseTeachingAssignments(await res.json());
                    if (!current()) return;
                    setAssignments(parsed.assignments); setSkippedAssignments(parsed.skipped);
                    const previousScope = assignmentSelection.current;
                    const selected = parsed.assignments.find(row => row._id === previousScope?.assignmentId);
                    assignmentSelection.current = selected ? { assignmentId: selected._id, gradeId: selected.gradeId._id, subjectId: selected.subjectId._id } : null;
                    setFormData(previous => ({ ...previous, assignmentId: selected?._id || '' }));
                    if (!selected || selected.gradeId._id !== previousScope?.gradeId || selected.subjectId._id !== previousScope?.subjectId) setTopicId('');
                } catch (error) {
                    if (!current()) return;
                    setAssignments([]);
                    setAssignmentsError(error instanceof Error ? error.message : 'Ders atamaları alınamadı.');
                } finally { if (requestId === optionsRequest.current) setAssignmentsLoading(false); }
            })(),
            (async () => {
                try {
                    const res = await apiGet('/lesson-videos/status', { signal, retries: 0, cache: 'no-store' });
                    if (!res.ok) throw new Error('Video yükleme durumu alınamadı. Yeniden deneyin.');
                    const data = await res.json();
                    if (typeof data.uploadReady !== 'boolean' || !(data.maxUploadMb > 0) || !(data.maxDurationMinutes > 0)) throw new Error('Video yükleme durumu doğrulanamadı.');
                    if (current()) setUploadLimits(data);
                } catch (error) {
                    if (!current()) return;
                    setUploadLimits(previous => ({ ...previous, uploadReady: false }));
                    setStatusError(error instanceof Error ? error.message : 'Video yükleme durumu alınamadı.');
                } finally { if (requestId === optionsRequest.current) setStatusLoading(false); }
            })(),
            (async () => {
                try {
                    const res = await apiGet('/atlas-ai/curriculum/scope', { signal, retries: 0, cache: 'no-store' });
                    if (!res.ok) throw new Error('AI konu eşleşmeleri alınamadı. Kayıt yükleyebilir, konuyu daha sonra eşleştirebilirsiniz.');
                    const data = await res.json();
                    if (!Array.isArray(data.topics)) throw new Error('AI konu eşleşmeleri alınamadı.');
                    if (current()) {
                        const topics = data.topics.filter((topic: { id?: unknown; name?: unknown; gradeId?: unknown; subjectId?: unknown } | null) => topic && typeof topic.id === 'string' && typeof topic.name === 'string' && typeof topic.gradeId === 'string' && typeof topic.subjectId === 'string');
                        setCurriculumTopics(topics);
                        setTopicId(previous => topics.some((topic: { id: string; gradeId: string; subjectId: string }) => topic.id === previous && topic.gradeId === assignmentSelection.current?.gradeId && topic.subjectId === assignmentSelection.current?.subjectId) ? previous : '');
                    }
                } catch (error) { if (current()) { setTopicId(''); setTopicsError(error instanceof Error ? error.message : 'AI konu eşleşmeleri alınamadı.'); } }
                finally { if (requestId === optionsRequest.current) setTopicsLoading(false); }
            })(),
        ]);
    }, []);
    const beginOptionsRefresh = () => {
        setAssignmentsLoading(true); setAssignmentsError('');
        setStatusLoading(true); setStatusError(''); setTopicsLoading(true); setTopicsError('');
        setCurriculumTopics([]);
    };

    useEffect(() => { const controller = new AbortController(); void fetchVideos(controller.signal); return () => controller.abort(); }, [fetchVideos]);
    useEffect(() => { const controller = new AbortController(); void refreshOptions(controller.signal); return () => controller.abort(); }, [refreshOptions, reloadCount]);
    useEffect(() => {
        if (!isDialogOpen) return;
        const controller = new AbortController(); void refreshOptions(controller.signal);
        return () => controller.abort();
    }, [isDialogOpen, refreshOptions]);
    useEffect(() => { if (feedback?.type === 'success') { const timer = setTimeout(() => setFeedback(null), 3000); return () => clearTimeout(timer); } }, [feedback]);

    const selectedAssignment = assignments.find(a => a._id === formData.assignmentId);
    const availableTopics = curriculumTopics.filter(topic => topic.gradeId === selectedAssignment?.gradeId._id && topic.subjectId === selectedAssignment?.subjectId._id);
    const validTopic = !topicId || availableTopics.some(topic => topic.id === topicId);

    const handleCreate = async () => {
        setCreationError('');
        if (!selectedAssignment || assignmentsLoading || assignmentsError) { setCreationError('Geçerli ve güncel bir sınıf–ders ataması seçin.'); return; }
        if (sourceMode === 'upload' && !validTopic) { setTopicId(''); setCreationError('Konu eşleşmesi değişmiş. Konuyu yeniden seçin veya eşleştirmeden yükleyin.'); return; }
        setSubmitting(true);
        try {
            const payload = {
                title: formData.title, description: formData.description, videoUrl: formData.videoUrl,
                subjectId: selectedAssignment.subjectId._id, gradeLevel: selectedAssignment.gradeId.level,
                gradeId: selectedAssignment.gradeId._id,
            };
            let res: Response;
            if (sourceMode === 'upload') {
                if (!uploadFile) throw new Error('Video dosyası seçin.');
                if (!uploadLimits.uploadReady || statusLoading) throw new Error('Video yükleme hazırlığını kontrol edip yeniden deneyin.');
                if (uploadFile.size > uploadLimits.maxUploadMb * 1024 * 1024) throw new Error(`Video en fazla ${uploadLimits.maxUploadMb} MB olabilir.`);
                const form = new FormData();
                form.append('file', uploadFile); form.append('title', payload.title); form.append('description', payload.description);
                form.append('subjectId', payload.subjectId); form.append('gradeId', payload.gradeId); if (topicId) form.append('topicId', topicId);
                res = await uploadLessonVideo(form);
            } else res = await apiPost("/education/videos", payload);
            if (res.ok) {
                setIsDialogOpen(false); void fetchVideos();
                setFormData({ title: "", description: "", videoUrl: "", assignmentId: "" });
                assignmentSelection.current = null;
                setUploadFile(null); setTopicId('');
                setFeedback({ type: "success", message: "Video başarıyla eklendi!" });
            } else { const err = await res.json().catch(() => ({})); setCreationError(Array.isArray(err.message) ? err.message.join(' ') : err.message || 'Video eklenirken hata oluştu.'); }
        } catch (error) { setCreationError(error instanceof Error ? error.message : 'Bir hata oluştu.'); }
        finally { setSubmitting(false); }
    };

    const handleDelete = async () => {
        if (!deleteTarget) return;
        setSubmitting(true);
        try {
            const res = await apiDelete(`${deleteTarget.source === 'upload' ? '/lesson-videos' : '/education/videos'}/${deleteTarget._id}`);
            if (res.ok) { setDeleteDialogOpen(false); setDeleteTarget(null); fetchVideos(); setFeedback({ type: "success", message: "Video silindi." }); }
            else { setFeedback({ type: "error", message: "Silme başarısız." }); }
        } catch { setFeedback({ type: "error", message: "Bir hata oluştu." }); }
        finally { setSubmitting(false); }
    };

    const openEditDialog = (vid: Video) => {
        setEditTarget(vid);
        setEditFormData({ title: vid.title, description: vid.description || "", videoUrl: vid.videoUrl });
        setEditDialogOpen(true);
    };

    const handleEdit = async () => {
        if (!editTarget) return;
        if (editTarget.source !== 'upload' && !editFormData.videoUrl.trim()) {
            setFeedback({ type: "error", message: "Video URL boş olamaz." });
            return;
        }
        setSubmitting(true);
        try {
            const res = await apiPatch(`${editTarget.source === 'upload' ? '/lesson-videos' : '/education/videos'}/${editTarget._id}`, editTarget.source === 'upload' ? { title: editFormData.title, description: editFormData.description } : editFormData);
            if (res.ok) {
                setEditDialogOpen(false);
                setEditTarget(null);
                fetchVideos();
                setFeedback({ type: "success", message: "Video güncellendi!" });
            } else {
                const err = await res.json().catch(() => ({}));
                setFeedback({ type: "error", message: err.message || "Güncelleme başarısız." });
            }
        } catch { setFeedback({ type: "error", message: "Bir hata oluştu." }); }
        finally { setSubmitting(false); }
    };

    return (
        <div className="space-y-6 animate-fade-in">
            <PageHeader title="Video Kütüphanesi" description="Ders anlatım videolarınızı yönetin.">
                <Button onClick={() => { setCreationError(''); beginOptionsRefresh(); setIsDialogOpen(true); }} disabled={assignmentsLoading || assignments.length === 0}>
                    <Plus className="h-4 w-4" /> Video Ekle
                </Button>
            </PageHeader>
            {assignmentsError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{assignmentsError} <Button size="sm" variant="outline" onClick={() => { beginOptionsRefresh(); setReloadCount(value => value + 1); }}>Atamaları yeniden yükle</Button></div>}
            {skippedAssignments > 0 && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Eksik veya sınıfıyla uyumsuz {skippedAssignments} eski atama seçimden çıkarıldı. Düzeltme için kurum yöneticinizle görüşün.</p>}
            {listError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{listError} <Button size="sm" variant="outline" onClick={() => { setLoading(true); setListError(''); void fetchVideos(); }}>Videoları yeniden yükle</Button></div>}

            {feedback && (
                <div className={`flex items-center gap-2 px-4 py-3 rounded-xl text-sm animate-toast-in ${feedback.type === "success" ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-rose-50 text-rose-700 border border-rose-200"
                    }`}>
                    {feedback.type === "success" ? <CheckCircle className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
                    {feedback.message}
                </div>
            )}

            {!loading && !assignmentsLoading && !assignmentsError && assignments.length === 0 && (
                <EmptyState icon={AlertCircle} title="Ders ataması yok" description="Bu işlem için önce size bir ders-sınıf ataması yapılmalı."
                    action={{ label: "Atanan Derslerimi Gör", onClick: () => router.push("/teacher/classes") }}
                />
            )}

            {loading ? (
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                    {[1, 2, 3].map(i => <div key={i} className="skeleton h-64 rounded-2xl" />)}
                </div>
            ) : (
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                    {videos.map((vid) => (
                        <Card key={vid._id} className="hover:shadow-md transition-shadow">
                            <CardHeader className="pb-2">
                                <Badge variant="secondary" className="w-fit">
                                    {vid.gradeId ? `${vid.gradeId.level}. Sınıf ${vid.gradeId.label ? `(${vid.gradeId.label}) ` : ''}• ` : ''}
                                    {vid.subjectId?.name}
                                </Badge>
                                <CardTitle className="text-lg truncate mt-2" title={vid.title}>{vid.title}</CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-3">
                                <div className="aspect-video bg-muted rounded-xl flex items-center justify-center relative group cursor-pointer" onClick={() => vid.source === 'upload' ? setActiveVideo(vid) : window.open(vid.videoUrl, '_blank', 'noopener,noreferrer')}>
                                    <PlayCircle className="h-12 w-12 text-primary opacity-70 group-hover:opacity-100 group-hover:scale-110 transition-all" />
                                </div>
                                <p className="text-sm text-muted-foreground truncate">{vid.description || "Açıklama yok"}</p>
                            </CardContent>
                            <CardFooter className="flex justify-between border-t pt-4">
                                <div className="flex gap-1">
                                    <Button variant="ghost" size="sm" onClick={() => openEditDialog(vid)}>
                                        <Pencil className="h-4 w-4" />
                                    </Button>
                                    <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => { setDeleteTarget(vid); setDeleteDialogOpen(true); }}>
                                        <Trash2 className="h-4 w-4" />
                                    </Button>
                                </div>
                                {vid.source === 'upload' ? <Button size="sm" variant="outline" onClick={() => setActiveVideo(vid)}>İzle ve özetle <PlayCircle className="ml-1.5 h-3.5 w-3.5" /></Button> : <Button size="sm" variant="outline" asChild><a href={vid.videoUrl} target="_blank" rel="noopener noreferrer">İzle <ExternalLink className="ml-1.5 h-3.5 w-3.5" /></a></Button>}
                            </CardFooter>
                        </Card>
                    ))}
                    {videos.length === 0 && !listError && assignments.length > 0 && (
                        <div className="col-span-full">
                            <EmptyState icon={VideoIcon} title="Henüz video eklenmemiş" description="Yeni bir video eklemek için yukarıdaki butonu kullanın." />
                        </div>
                    )}
                </div>
            )}

            {/* Create Dialog */}
            <Dialog open={isDialogOpen} onOpenChange={open => { if (submitting) return; setIsDialogOpen(open); if (!open) { setUploadFile(null); setCreationError(''); } }}>
                <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>Yeni Video Ekle</DialogTitle>
                        <DialogDescription>Ders kaydınızı yükleyin. AtlasAI, kayıttaki ses ve görüntüleri onaylı müfredatla birlikte inceleyebilir.</DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                        <div className="flex gap-2"><Button disabled={submitting} aria-pressed={sourceMode === 'upload'} variant={sourceMode === 'upload' ? 'default' : 'outline'} size="sm" onClick={() => { setSourceMode('upload'); setCreationError(''); }}>Video dosyası</Button><Button disabled={submitting} aria-pressed={sourceMode === 'link'} variant={sourceMode === 'link' ? 'default' : 'outline'} size="sm" onClick={() => { setSourceMode('link'); setCreationError(''); }}>Video bağlantısı</Button></div>
                        <div className="grid gap-2">
                            <Label htmlFor="video-assignment">Atanmış Dersim</Label>
                            <Select value={formData.assignmentId} disabled={submitting || assignmentsLoading} onValueChange={(val) => { const selected = assignments.find(row => row._id === val); assignmentSelection.current = selected ? { assignmentId: selected._id, gradeId: selected.gradeId._id, subjectId: selected.subjectId._id } : null; setFormData(previous => ({ ...previous, assignmentId: selected?._id || '' })); setTopicId(''); setCreationError(''); }}>
                                <SelectTrigger id="video-assignment"><SelectValue placeholder={assignmentsLoading ? 'Atamalar yenileniyor…' : 'Sınıf + Ders Seçin'} /></SelectTrigger>
                                <SelectContent>
                                    {assignments.map(a => (<SelectItem key={a._id} value={a._id}>{a.gradeId?.level}. Sınıf {a.gradeId?.label ? `(${a.gradeId.label}) ` : ''}• {a.subjectId?.name}</SelectItem>))}
                                </SelectContent>
                            </Select>
                        </div>
                        {assignmentsError && <p role="alert" className="text-sm text-destructive">{assignmentsError}</p>}
                        {sourceMode === 'upload' && <div className="grid gap-2"><Label htmlFor="video-topic">AI konu eşleşmesi (isteğe bağlı)</Label><Select value={validTopic ? topicId || 'none' : 'none'} disabled={submitting || topicsLoading || !selectedAssignment} onValueChange={value => { setTopicId(value === 'none' ? '' : value); setCreationError(''); }}><SelectTrigger id="video-topic"><SelectValue placeholder="Eşleştirmeden yükle" /></SelectTrigger><SelectContent><SelectItem value="none">Eşleştirmeden yükle</SelectItem>{availableTopics.map(topic => <SelectItem key={topic.id} value={topic.id}>{topic.name}</SelectItem>)}</SelectContent></Select><p className="text-xs text-muted-foreground">Kayıt müfredat onayı olmadan yüklenebilir. AtlasAI özeti için sınıf ve dersin güncel müfredatı onaylanmalıdır.</p>{topicsError && <p role="status" className="text-xs text-amber-700">{topicsError}</p>}</div>}
                        <div className="grid gap-2">
                            <Label htmlFor="video-title">Video Başlığı</Label>
                            <Input id="video-title" disabled={submitting} value={formData.title} onChange={(e) => setFormData({ ...formData, title: e.target.value })} placeholder="Örn: Hücre Bölünmesi Konu Anlatımı" />
                        </div>
                        {sourceMode === 'link' ? <div className="grid gap-2">
                            <Label htmlFor="video-url">Video URL</Label>
                            <Input id="video-url" disabled={submitting} value={formData.videoUrl} onChange={(e) => setFormData({ ...formData, videoUrl: e.target.value })} placeholder="https://youtube.com/watch?v=..." />
                            <p className="text-xs text-muted-foreground">Bağlantıyla eklenen videolarda AtlasAI ders özeti kullanılamaz.</p>
                        </div> : <div className="grid gap-2"><Label htmlFor="lesson-file">Ders videosu</Label><Input id="lesson-file" disabled={submitting} type="file" accept="video/mp4,video/webm" onChange={e => setUploadFile(e.target.files?.[0] || null)} /><p className="text-xs text-muted-foreground">MP4 veya WebM; en fazla {uploadLimits.maxUploadMb} MB, {uploadLimits.maxDurationMinutes} dakika.</p>{statusLoading ? <p role="status" className="text-xs text-muted-foreground">Video yükleme hazırlığı kontrol ediliyor…</p> : statusError ? <p role="alert" className="text-xs text-destructive">{statusError}</p> : !uploadLimits.uploadReady && <p className="text-xs text-amber-700">Video yükleme altyapısı henüz hazır değil.</p>}</div>}
                        <div className="grid gap-2">
                            <Label htmlFor="video-description">Açıklama</Label>
                            <Input id="video-description" disabled={submitting} value={formData.description} onChange={(e) => setFormData({ ...formData, description: e.target.value })} placeholder="Video hakkında kısa bilgi..." />
                        </div>
                    </div>
                    {creationError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{creationError}</p>}
                    {(assignmentsError || statusError || topicsError) && <Button type="button" variant="outline" size="sm" disabled={submitting || assignmentsLoading} onClick={() => { beginOptionsRefresh(); setReloadCount(value => value + 1); }}>Seçenekleri yeniden yükle</Button>}
                    <DialogFooter>
                        <Button variant="outline" disabled={submitting} onClick={() => { setIsDialogOpen(false); setUploadFile(null); setCreationError(''); }}>İptal</Button>
                        <Button onClick={handleCreate} disabled={submitting || assignmentsLoading || !selectedAssignment || !formData.title.trim() || (sourceMode === 'link' ? !formData.videoUrl.trim() : !validTopic || !uploadFile || !uploadLimits.uploadReady || statusLoading)}>
                            {submitting && <Loader2 className="h-4 w-4 animate-spin" />} {submitting && sourceMode === 'upload' ? 'Yükleniyor…' : 'Ekle'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Delete Dialog */}
            <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Video Sil</DialogTitle>
                        <DialogDescription>&quot;{deleteTarget?.title}&quot; videosu silinecektir. Emin misiniz?</DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setDeleteDialogOpen(false)}>İptal</Button>
                        <Button variant="destructive" onClick={handleDelete} disabled={submitting}>
                            {submitting && <Loader2 className="h-4 w-4 animate-spin" />} Sil
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Edit Dialog */}
            <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Video Düzenle</DialogTitle>
                        <DialogDescription>Video bilgilerini güncelleyin.</DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                        <div className="grid gap-2">
                            <Label>Video Başlığı</Label>
                            <Input value={editFormData.title} onChange={(e) => setEditFormData({ ...editFormData, title: e.target.value })} />
                        </div>
                        {editTarget?.source !== 'upload' && <div className="grid gap-2">
                            <Label>Video URL</Label>
                            <Input value={editFormData.videoUrl} onChange={(e) => setEditFormData({ ...editFormData, videoUrl: e.target.value })} />
                        </div>}
                        <div className="grid gap-2">
                            <Label>Açıklama</Label>
                            <Input value={editFormData.description} onChange={(e) => setEditFormData({ ...editFormData, description: e.target.value })} />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setEditDialogOpen(false)}>İptal</Button>
                        <Button onClick={handleEdit} disabled={submitting || !editFormData.title.trim() || (editTarget?.source !== 'upload' && !editFormData.videoUrl.trim())}>
                            {submitting && <Loader2 className="h-4 w-4 animate-spin" />} Güncelle
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            <Dialog open={!!activeVideo} onOpenChange={open => !open && setActiveVideo(null)}><DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>{activeVideo?.title}</DialogTitle><DialogDescription>Yüklenen ders kaydı ve müfredatla doğrulanan AtlasAI özeti.</DialogDescription></DialogHeader>{activeVideo && <LessonVideoPlayer videoId={activeVideo._id} title={activeVideo.title} />}</DialogContent></Dialog>
        </div>
    );
}
