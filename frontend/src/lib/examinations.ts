import { apiFetch } from './api'

const BASE = '/api/v1'

export interface ExamSeries { id: number; school_id: number; name: string; level_id: number | null; academic_year_id: number | null; term_id: number | null; status: string; created_at: string | null }
export interface SeriesCreate { name: string; level_id: number; academic_year_id?: number | null; term_id?: number | null }
export interface SeriesUpdate { name?: string; level_id?: number; academic_year_id?: number | null; term_id?: number | null }
export interface Examination { id: number; school_id: number; series_id: number; name: string; description: string | null; exam_date: string | null; total_marks: number; passing_marks: number; status: string; created_at: string | null }
export interface ExaminationCreate { series_id: number; name: string; description?: string | null; exam_date?: string | null; total_marks?: number; passing_marks?: number }
export interface ExaminationUpdate { name?: string; description?: string | null; exam_date?: string | null; total_marks?: number; passing_marks?: number }
export interface ExamSubject { id: number; exam_id: number; subject_id: number; academic_year_id: number; level_id: number; school_class_id: number; grade: string; stream: string | null; teacher_id: number | null; total_marks: number; exam_date?: string | null }
export interface ExamSubjectCreate { subject_id: number; academic_year_id: number; level_id: number; school_class_id: number; teacher_id?: number | null; total_marks?: number; exam_date?: string | null }
export interface ExamEntry { id: number; exam_id: number; student_id: number; subject_id: number; score: number | null; grade: string | null; position: number | null; remarks: string | null; percentage: number | null }
export interface ScoreEntry { student_id: number; subject_id: number; score: number; grade?: string | null; position?: number | null; remarks?: string | null }
export interface SubjectScore { subject_id: number; score: number; grade?: string; percentage?: number; band?: string; band_label?: string }
export interface StudentResult { student_id: number; student_name: string; admission_number: string; subject_scores: SubjectScore[]; total_score: number; average: number; position?: number; grade?: string; education_level?: 'primary' | 'junior' | 'senior' | null; percentage?: number; band?: string; band_label?: string; deviation?: number; progress?: number }
export interface ResultsAnalysis { exam_id: number; exam_name: string; cohort_size: number; education_levels: Record<string, number>; cohort_mean?: number; band_distribution: Record<string, number>; subject_analysis: { subject_id: number; entries: number; mean_percentage?: number; band_distribution: Record<string, number> }[]; progress_summary: Record<string, number> }

export interface KJSEAAnalysis {
  assessment_year: number
  cohort_size: number
  overall_highest_points: number | null
  overall_lowest_points: number | null
  gender_analysis: { group: string; learners: number; total_points: number; average_points: number | null; highest_points: number | null; lowest_points: number | null }[]
  stream_analysis: { group: string; learners: number; total_points: number; average_points: number | null; highest_points: number | null; lowest_points: number | null }[]
  leaderboard: { rank: number; assessment_number: string; learner_name: string; gender: string; stream: string; position: number | null; total_points: number; learning_area_levels: Record<string, number>; placement_school: string | null; placement_category: string | null }[]
}

export interface GradeScale { id: number; school_id: number; grade: string; min_score: number; max_score: number; points: number | null; description: string | null; education_level: 'primary' | 'junior' | 'senior' | null }
export interface GradeScaleCreate { grade: string; min_score: number; max_score: number; points?: number | null; description?: string | null; education_level?: 'primary' | 'junior' | 'senior' | null }

type AcademicContext = { academic_year_id?: number; level_id?: number; grade_id?: number; stream_id?: number }
const get = <T,>(path: string) => apiFetch<T>(path)
const send = <T,>(path: string, method: string, body?: unknown) => apiFetch<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) })
const contextQuery = (context: AcademicContext) => { const q = new URLSearchParams(); Object.entries(context).forEach(([k, v]) => { if (v != null) q.set(k, String(v)) }); return q.toString() }

export const examinations = {
  listSeries: () => get<ExamSeries[]>(`${BASE}/examinations/series`),
  createSeries: (payload: SeriesCreate) => send<ExamSeries>(`${BASE}/examinations/series`, 'POST', payload),
  updateSeries: (id: number, payload: SeriesUpdate) => send<ExamSeries>(`${BASE}/examinations/series/${id}`, 'PATCH', payload),
  list: (seriesId?: number) => get<Examination[]>(`${BASE}/examinations${seriesId != null ? `?series_id=${seriesId}` : ''}`),
  get: (id: number) => get<Examination>(`${BASE}/examinations/${id}`),
  create: (payload: ExaminationCreate) => send<Examination>(`${BASE}/examinations`, 'POST', payload),
  update: (id: number, payload: ExaminationUpdate) => send<Examination>(`${BASE}/examinations/${id}`, 'PATCH', payload),
  delete: (id: number) => send<void>(`${BASE}/examinations/${id}`, 'DELETE'),
  submitResults: (id: number, note?: string) => send<Examination>(`${BASE}/examinations/${id}/submit`, "POST", { note }),
  verifyResults: (id: number, note?: string) => send<Examination>(`${BASE}/examinations/${id}/verify`, "POST", { note }),
  returnResults: (id: number, note: string) => send<Examination>(`${BASE}/examinations/${id}/return`, "POST", { note }),
  approveResults: (id: number, note?: string) => send<Examination>(`${BASE}/examinations/${id}/approve`, "POST", { note }),
  auditTrail: (id: number) => get<{ id: number; actor_user_id: string; actor_email: string | null; action: string; from_status: string | null; to_status: string | null; details: string | null; created_at: string }[]>(`${BASE}/examinations/${id}/audit`),
  setStatus: (id: number, status: 'draft' | 'active' | 'published' | 'locked') => send<Examination>(`${BASE}/examinations/${id}/status`, 'POST', { status }),
  listSubjects: (examId: number) => get<ExamSubject[]>(`${BASE}/examinations/${examId}/subjects`),
  assignSubject: (examId: number, payload: ExamSubjectCreate) => send<ExamSubject>(`${BASE}/examinations/${examId}/subjects`, 'POST', payload),
  updateSubject: (examId: number, assignmentId: number, payload: ExamSubjectCreate) => send<ExamSubject>(`${BASE}/examinations/${examId}/subjects/${assignmentId}`, 'PATCH', payload),
  enterScores: (examId: number, entries: ScoreEntry[]) => send<{ created: number; updated: number }>(`${BASE}/examinations/${examId}/entries`, 'POST', { entries }),
  importScoresCsv: (examId: number, file: File) => { const form = new FormData(); form.append('file', file); return apiFetch<{ created: number; updated: number }>(`${BASE}/examinations/${examId}/entries/import`, { method: 'POST', body: form }) },
  listEntries: (examId: number, subjectId?: number, studentId?: number) => { const q = new URLSearchParams(); if (subjectId != null) q.set('subject_id', String(subjectId)); if (studentId != null) q.set('student_id', String(studentId)); const s = q.toString(); return get<ExamEntry[]>(`${BASE}/examinations/${examId}/entries${s ? `?${s}` : ''}`) },
  generateResults: (examId: number, context: AcademicContext = {}) => { const q = contextQuery(context); return get<StudentResult[]>(`${BASE}/examinations/${examId}/results${q ? `?${q}` : ''}`) },
  resultsAnalysis: (examId: number) => get<ResultsAnalysis>(`${BASE}/examinations/${examId}/results/analysis`),
  kjseaAnalysis: (year = 2026) => get<KJSEAAnalysis>(`${BASE}/kjsea/analysis?assessment_year=${year}`),
  listGradeScale: () => get<GradeScale[]>(`${BASE}/examinations/grade-scale`),
  createGradeScale: (payload: GradeScaleCreate) => send<GradeScale>(`${BASE}/examinations/grade-scale`, 'POST', payload),
}
