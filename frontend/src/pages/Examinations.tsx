import { useCallback, useEffect, useState } from 'react'
import { PageHeader } from '../components/PageHeader'
import { Alert } from '../components/Alert'
import { Badge, EmptyState, LoadingBlock } from '../components/States'
import { api, type AcademicYear, type Level, type SchoolClassSetup, type StudentListItem } from '../lib/api'
import { apiFetch, friendlyApiError } from '../lib/api'
import { examinations, type ExamSeries, type Examination, type ExamSubject, type ResultsAnalysis, type StudentResult, type KJSEAAnalysis } from '../lib/examinations'

type Tab = 'setup' | 'marks' | 'results' | 'kjsea'
type Option = [number, string]

export default function ExaminationsPage() {
  const [series, setSeries] = useState<ExamSeries[]>([])
  const [exams, setExams] = useState<Examination[]>([])
  const [selected, setSelected] = useState<Examination | null>(null)
  const [tab, setTab] = useState<Tab>(() => new URLSearchParams(window.location.search).get('tab') === 'kjsea' ? 'kjsea' : 'setup')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const [nextSeries, nextExams] = await Promise.all([examinations.listSeries(), examinations.list()])
      setSeries(nextSeries); setExams(nextExams)
      setSelected(current => current ? nextExams.find(exam => exam.id === current.id) ?? current : null)
    } catch (err) { setError(friendlyApiError(err, 'load examinations')) }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { void load() }, [load])

  return <div>
    <PageHeader title="Examinations" description="Configure examinations, assign subjects to canonical school classes, enter marks, and review results." />
    {error && <Alert tone="error">{error}</Alert>}
    <div className="card" style={{ padding: 'var(--space-2)', marginBottom: 'var(--space-4)', display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
      {(['setup', 'marks', 'results', 'kjsea'] as Tab[]).map(item => <button key={item} className={`button button--sm ${tab === item ? 'button--primary' : 'button--secondary'}`} onClick={() => setTab(item)}>{item === 'setup' ? 'Examination Setup' : item === 'marks' ? 'Mark Entry' : item === 'results' ? 'Results & Report Cards' : 'KJSEA Analysis'}</button>)}
    </div>
    {loading ? <LoadingBlock label="Loading examinations" rows={5} /> : tab === 'setup' ? <SetupTab series={series} exams={exams} onRefresh={load} onSelect={setSelected} /> : tab === 'kjsea' ? <KJSEAAnalysisTab /> : !selected ? <EmptyState title="Select an examination" description="Choose an examination from Setup first, then open Mark Entry or Results." /> : tab === 'marks' ? <MarkEntryTab exam={selected} /> : <ResultsTab exam={selected} />}
  </div>
}

function SetupTab({ series, exams, onRefresh, onSelect }: { series: ExamSeries[]; exams: Examination[]; onRefresh: () => void; onSelect: (exam: Examination) => void }) {
  const [showSeries, setShowSeries] = useState(false)
  const [showExam, setShowExam] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  async function changeStatus(exam: Examination, status: 'draft' | 'active' | 'published' | 'locked') {
    try { const updated = await examinations.setStatus(exam.id, status); setMessage(`${updated.name} is now ${updated.status}.`); onRefresh() }
    catch (err) { setMessage(friendlyApiError(err, 'change examination status')) }
  }

  return <>
    {message && <Alert tone="info">{message}</Alert>}
    <section className="section"><div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><h2 className="section__title">Exam Series</h2><button className="button button--secondary button--sm" onClick={() => setShowSeries(v => !v)}>+ Series</button></div>{showSeries && <NewSeriesForm onCreated={() => { setShowSeries(false); onRefresh() }} onCancel={() => setShowSeries(false)} />}{!series.length ? <EmptyState title="No exam series" description="Create a series before adding examinations." /> : <div style={{ display: 'grid', gap: 'var(--space-2)' }}>{series.map(item => <div className="card" key={item.id} style={{ padding: 'var(--space-3)', display: 'flex', justifyContent: 'space-between' }}><strong>{item.name}</strong><Badge tone={item.status === 'active' ? 'success' : 'warning'}>{item.status}</Badge></div>)}</div>}</section>
    <section className="section"><div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><h2 className="section__title">Examinations</h2><button className="button button--primary button--sm" disabled={!series.length} onClick={() => setShowExam(v => !v)}>+ Examination</button></div>{showExam && <NewExamForm series={series} onCreated={() => { setShowExam(false); onRefresh() }} onCancel={() => setShowExam(false)} />}{!exams.length ? <EmptyState title="No examinations" description="Create an examination to begin configuration." /> : <div style={{ display: 'grid', gap: 'var(--space-2)' }}>{exams.map(exam => <div className="card" key={exam.id} style={{ padding: 'var(--space-3)' }}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--space-3)', flexWrap: 'wrap' }}><div><strong>{exam.name}</strong><div style={{ color: 'var(--color-ink-muted)', fontSize: '.85rem' }}>{exam.exam_date || 'No date'} · {exam.total_marks} marks · Pass {exam.passing_marks}</div></div><Badge tone={exam.status === 'published' ? 'success' : exam.status === 'locked' ? 'info' : 'warning'}>{exam.status}</Badge></div><div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', marginTop: 'var(--space-3)' }}><button className="button button--secondary button--sm" onClick={() => onSelect(exam)}>Select</button>{exam.status === 'draft' && <button className="button button--secondary button--sm" onClick={() => changeStatus(exam, 'active')}>Open for marks</button>}{exam.status === 'published' && <button className="button button--secondary button--sm" onClick={() => changeStatus(exam, 'locked')}>Lock</button>}<WorkflowActions exam={exam} onUpdated={onRefresh} /></div></div>)}</div>}</section>
    {exams.map(exam => <ConfigurationPanel key={exam.id} exam={exam} onUpdated={onRefresh} />)}
  </>
}


function WorkflowActions({ exam, onUpdated }: { exam: Examination; onUpdated: () => void }) {
  const [message, setMessage] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [audit, setAudit] = useState<{ id: number; actor_email: string | null; action: string; from_status: string | null; to_status: string | null; details: string | null; created_at: string }[]>([])
  const [showAudit, setShowAudit] = useState(false)
  async function run(action: 'submit' | 'verify' | 'return' | 'approve') {
    try {
      const payload = note.trim()
      if (action === 'submit') await examinations.submitResults(exam.id, payload)
      if (action === 'verify') await examinations.verifyResults(exam.id, payload)
      if (action === 'return') await examinations.returnResults(exam.id, payload)
      if (action === 'approve') await examinations.approveResults(exam.id, payload)
      setMessage('Workflow action completed.')
      setNote('')
      onUpdated()
    } catch (err) { setMessage(friendlyApiError(err, 'update examination workflow')) }
  }
  async function toggleAudit() {
    if (!showAudit) {
      try { setAudit(await examinations.auditTrail(exam.id)) }
      catch (err) { setMessage(friendlyApiError(err, 'load audit trail')) }
    }
    setShowAudit(v => !v)
  }
  return <div style={{ marginTop: 'var(--space-3)', paddingTop: 'var(--space-3)', borderTop: '1px solid var(--color-border)' }}>
    <strong>Results workflow</strong>
    <p style={{ color: 'var(--color-ink-muted)', fontSize: '.85rem' }}>Current stage: {exam.status.replaceAll('_', ' ')}</p>
    {message && <Alert tone="info">{message}</Alert>}
    <input className="input" style={{ maxWidth: '24rem', marginRight: 'var(--space-2)' }} placeholder="Decision note / correction reason" value={note} onChange={e => setNote(e.target.value)} />
    <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', marginTop: 'var(--space-2)' }}>
      {exam.status === 'active' && <button className="button button--secondary button--sm" onClick={() => void run('submit')}>Submit for verification</button>}
      {exam.status === 'submitted_for_verification' && <><button className="button button--secondary button--sm" onClick={() => void run('verify')}>Verify results</button><button className="button button--secondary button--sm" disabled={!note.trim()} onClick={() => void run('return')}>Return for correction</button></>}
      {exam.status === 'verified' && <><button className="button button--primary button--sm" onClick={() => void run('approve')}>Approve & officially release</button><button className="button button--secondary button--sm" disabled={!note.trim()} onClick={() => void run('return')}>Return for correction</button></>}
      {exam.status === 'published' && <Badge tone="success">Approved and officially released by Examination Officer</Badge>}
      <button className="button button--ghost button--sm" onClick={() => void toggleAudit()}>{showAudit ? 'Hide audit trail' : 'View audit trail'}</button>
    </div>
    {showAudit && <div style={{ marginTop: 'var(--space-2)', overflowX: 'auto' }}><table style={{ width: '100%' }}><thead><tr><th>Date</th><th>Actor</th><th>Action</th><th>Transition</th><th>Note</th></tr></thead><tbody>{audit.map(row => <tr key={row.id}><td>{new Date(row.created_at).toLocaleString()}</td><td>{row.actor_email ?? 'User'}</td><td>{row.action.replaceAll('_', ' ')}</td><td>{row.from_status ?? '—'} → {row.to_status ?? '—'}</td><td>{row.details ?? '—'}</td></tr>)}</tbody></table></div>}
  </div>
}

function ConfigurationPanel({ exam, onUpdated }: { exam: Examination; onUpdated: () => void }) {
  const [open, setOpen] = useState(false); const [subjects, setSubjects] = useState<ExamSubject[]>([]); const [years, setYears] = useState<AcademicYear[]>([]); const [levels, setLevels] = useState<Level[]>([]); const [classes, setClasses] = useState<SchoolClassSetup[]>([]); const [message, setMessage] = useState<string | null>(null)
  const [form, setForm] = useState({ subject_id: '', academic_year_id: '', level_id: '', school_class_id: '', teacher_id: '', total_marks: '100' })

  useEffect(() => { if (!open) return; void Promise.all([examinations.listSubjects(exam.id), api.academicYears(), api.levels(), api.schoolClasses()]).then(([rows, y, l, c]) => { setSubjects(rows); setYears(y); setLevels(l); setClasses(c) }).catch(err => setMessage(friendlyApiError(err, 'load examination configuration'))) }, [open, exam.id])

  const classOptions = classes.filter(item => (!form.academic_year_id || item.academic_year_id === Number(form.academic_year_id)) && (!form.level_id || item.level_id === Number(form.level_id))).map(item => [item.id, `${item.name} · ${item.code}`] as Option)

  async function assign() {
    if (!form.subject_id || !form.academic_year_id || !form.level_id || !form.school_class_id) return
    try { await examinations.assignSubject(exam.id, { subject_id: Number(form.subject_id), academic_year_id: Number(form.academic_year_id), level_id: Number(form.level_id), school_class_id: Number(form.school_class_id), teacher_id: form.teacher_id ? Number(form.teacher_id) : null, total_marks: Number(form.total_marks) }); setMessage('Subject assigned to the selected school class.'); setSubjects(await examinations.listSubjects(exam.id)); onUpdated() }
    catch (err) { setMessage(friendlyApiError(err, 'assign subject')) }
  }

  return <div className="card section" style={{ marginTop: 'var(--space-3)' }}><button className="button button--ghost button--sm" onClick={() => setOpen(v => !v)}>{open ? 'Hide' : 'Configure'} {exam.name}</button>{open && <div style={{ marginTop: 'var(--space-3)' }}>{message && <Alert tone="info">{message}</Alert>}<h3>Subject assignments</h3><p style={{ color: 'var(--color-ink-muted)', fontSize: '.85rem' }}>Assignments now use the canonical school class bridge. Grade and stream IDs are not sent to the examination API.</p><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(12rem,1fr))', gap: 'var(--space-2)' }}><NumberField label="Subject ID" value={form.subject_id} onChange={v => setForm({ ...form, subject_id: v })} /><NumberField label="Teacher ID (optional)" value={form.teacher_id} onChange={v => setForm({ ...form, teacher_id: v })} /><NumberField label="Maximum marks" value={form.total_marks} onChange={v => setForm({ ...form, total_marks: v })} /><Select label="Academic year" value={form.academic_year_id} options={years.map(item => [item.id, item.name] as Option)} onChange={v => setForm({ ...form, academic_year_id: v, school_class_id: '' })} /><Select label="Level" value={form.level_id} options={levels.map(item => [item.id, item.name] as Option)} onChange={v => setForm({ ...form, level_id: v, school_class_id: '' })} /><Select label="School class" value={form.school_class_id} options={classOptions} onChange={v => setForm({ ...form, school_class_id: v })} /></div><button className="button button--primary button--sm" disabled={!form.subject_id || !form.academic_year_id || !form.level_id || !form.school_class_id} onClick={assign}>Assign subject</button><div style={{ marginTop: 'var(--space-3)', overflowX: 'auto' }}><table style={{ width: '100%' }}><thead><tr><th>Subject ID</th><th>School class</th><th>Teacher</th><th>Marks</th></tr></thead><tbody>{subjects.map(subject => <tr key={subject.id}><td>{subject.subject_id}</td><td>{subject.grade}{subject.stream ? ` · ${subject.stream}` : ''} · Class #{subject.school_class_id}</td><td>{subject.teacher_id ?? '—'}</td><td>{subject.total_marks}</td></tr>)}</tbody></table></div></div>}</div>
}

function MarkEntryTab({ exam }: { exam: Examination }) {
  const [subjects, setSubjects] = useState<ExamSubject[]>([])
  const [students, setStudents] = useState<StudentListItem[]>([])
  const [subjectId, setSubjectId] = useState('')
  const [scores, setScores] = useState<Record<number, string>>({})
  const [remarks, setRemarks] = useState<Record<number, string>>({})
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [csvFile, setCsvFile] = useState<File | null>(null)

  useEffect(() => {
    void examinations.listSubjects(exam.id).then(rows => {
      setSubjects(rows)
      setSubjectId(current => current && rows.some(row => row.subject_id === Number(current)) ? current : '')
    }).catch(err => setMessage(friendlyApiError(err, 'load mark entry')))
  }, [exam.id])

  const subject = subjects.find(item => item.subject_id === Number(subjectId))
  const max = subject?.total_marks ?? exam.total_marks

  useEffect(() => {
    if (!subject) { setStudents([]); setScores({}); setRemarks({}); return }
    const query = new URLSearchParams({ page: '1', page_size: '100', academic_year_id: String(subject.academic_year_id), level_id: String(subject.level_id), class_id: String(subject.school_class_id) })
    void Promise.all([
      apiFetch<{ items: StudentListItem[]; total: number }>(`/api/v1/students?${query.toString()}`),
      examinations.listEntries(exam.id, subject.subject_id),
    ]).then(([response, rows]) => {
      setStudents(response.items)
      const nextScores: Record<number, string> = {}
      const nextRemarks: Record<number, string> = {}
      rows.forEach(row => {
        if (row.score != null) nextScores[row.student_id] = String(row.score)
        if (row.remarks) nextRemarks[row.student_id] = row.remarks
      })
      setScores(nextScores)
      setRemarks(nextRemarks)
    }).catch(err => setMessage(friendlyApiError(err, 'load marks')))
  }, [exam.id, subject])

  async function save() {
    if (!subject) return
    const entries = Object.entries(scores).filter(([, value]) => value !== '').map(([id, value]) => ({ student_id: Number(id), subject_id: subject.subject_id, score: Number(value), remarks: remarks[Number(id)] || null }))
    if (!entries.length) { setMessage('Enter at least one score before saving.'); return }
    if (entries.some(entry => !Number.isFinite(entry.score) || entry.score < 0 || entry.score > max)) { setMessage(`Scores must be between 0 and ${max}.`); return }
    setBusy(true)
    try {
      const result = await examinations.enterScores(exam.id, entries)
      setMessage(`Saved ${result.created + result.updated} marks.`)
    } catch (err) { setMessage(friendlyApiError(err, 'save marks')) }
    finally { setBusy(false) }
  }

  async function importCsv() {
    if (!csvFile) return
    if (!csvFile.name.toLowerCase().endsWith('.csv')) { setMessage('Choose a .csv file.'); return }
    setBusy(true)
    try {
      const result = await examinations.importScoresCsv(exam.id, csvFile)
      setMessage(`Imported marks: ${result.created} new, ${result.updated} updated.`)
      setCsvFile(null)
      if (subject) {
        const rows = await examinations.listEntries(exam.id, subject.subject_id)
        setScores(Object.fromEntries(rows.filter(row => row.score != null).map(row => [row.student_id, String(row.score)])))
        setRemarks(Object.fromEntries(rows.filter(row => row.remarks).map(row => [row.student_id, row.remarks as string])))
      }
    } catch (err) { setMessage(friendlyApiError(err, 'import examination marks')) }
    finally { setBusy(false) }
  }

  function downloadTemplate() {
    const content = 'admission_number,subject_id,score,remarks\\nPS-8001,1,88,Good work\\n'
    const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'phikila-exam-marks-template.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  return <section className="section">
    <h2 className="section__title">Mark Entry — {exam.name}</h2>
    {message && <Alert tone="info">{message}</Alert>}
    <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'end', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
      <Select label="Subject assignment" value={subjectId} options={subjects.map(item => [item.subject_id, `${item.grade}${item.stream ? ` · ${item.stream}` : ''} · Class #${item.school_class_id} · Subject ${item.subject_id}`] as Option)} onChange={setSubjectId} />
      <Badge tone={exam.status === 'active' ? 'success' : 'warning'}>{exam.status}</Badge>
    </div>
    {exam.status === 'active' && <div className="card" style={{ padding: 'var(--space-3)', marginBottom: 'var(--space-3)' }}>
      <strong>Import marks from CSV</strong>
      <p style={{ color: 'var(--color-ink-muted)', fontSize: '.875rem' }}>Required columns: admission_number, subject_id, score. Optional: remarks. Admission numbers are resolved within your school, and all rows are validated before any marks are saved.</p>
      <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" className="button button--secondary button--sm" onClick={downloadTemplate}>Download CSV template</button>
        <input type="file" accept=".csv,text/csv" onChange={event => setCsvFile(event.target.files?.[0] ?? null)} />
        <button type="button" className="button button--primary button--sm" disabled={!csvFile || busy} onClick={() => void importCsv()}>{busy ? 'Importing…' : 'Import marks'}</button>
      </div>
    </div>}
    {!subject ? <EmptyState title="Select a subject" description="Choose a configured subject to load students from its canonical school class." /> : <>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%' }}><thead><tr><th>Admission</th><th>Student</th><th>Score / {max}</th><th>Remarks</th></tr></thead>
          <tbody>{students.map(student => <tr key={student.id}><td>{student.admission_number}</td><td>{student.first_name} {student.last_name}</td><td><input className="input" style={{ maxWidth: '8rem' }} type="number" min="0" max={max} value={scores[student.id] ?? ''} onChange={event => setScores({ ...scores, [student.id]: event.target.value })} /></td><td><input className="input" value={remarks[student.id] ?? ''} onChange={event => setRemarks({ ...remarks, [student.id]: event.target.value })} /></td></tr>)}</tbody>
        </table>
      </div>
      <button className="button button--primary" disabled={busy || exam.status !== 'active' || !students.length} onClick={() => void save()}>{busy ? 'Saving…' : 'Save marks'}</button>
      {exam.status !== 'active' && <p style={{ color: 'var(--color-ink-muted)' }}>Mark entry is available only while the examination is active.</p>}
    </>}
  </section>
}

function ResultsTab({ exam }: { exam: Examination }) { const [results, setResults] = useState<StudentResult[]>([]); const [analysis, setAnalysis] = useState<ResultsAnalysis | null>(null); const [selected, setSelected] = useState<StudentResult | null>(null); const [message, setMessage] = useState<string | null>(null); useEffect(() => { void Promise.all([examinations.generateResults(exam.id), examinations.resultsAnalysis(exam.id)]).then(([rows, resultAnalysis]) => { setResults(rows); setAnalysis(resultAnalysis) }).catch(err => setMessage(friendlyApiError(err, 'generate results'))) }, [exam.id]); return <section className="section">{message && <Alert tone="error">{message}</Alert>}<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}><h2 className="section__title">Results — {exam.name}</h2><button className="button button--secondary button--sm" onClick={() => window.print()}>Print</button></div>{analysis && <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', marginBottom: 'var(--space-3)' }}><Badge tone="info">Students: {analysis.cohort_size}</Badge><Badge tone="info">Cohort mean: {analysis.cohort_mean ?? '—'}%</Badge>{Object.entries(analysis.band_distribution).map(([key, value]) => <Badge key={key}>{key}: {value}</Badge>)}</div>}<div style={{ overflowX: 'auto' }}><table style={{ width: '100%' }}><thead><tr><th>#</th><th>Admission</th><th>Name</th><th>Total</th><th>Average</th><th>%</th><th>Band</th><th /></tr></thead><tbody>{results.map(result => <tr key={result.student_id}><td>{result.position}</td><td>{result.admission_number}</td><td>{result.student_name}</td><td>{result.total_score}</td><td>{result.average}</td><td>{result.percentage ?? '—'}</td><td>{result.band ?? '—'}</td><td><button className="button button--ghost button--sm" onClick={() => setSelected(result)}>Report card</button></td></tr>)}</tbody></table></div>{selected && <ReportCard result={selected} exam={exam} onClose={() => setSelected(null)} />}</section> }

function KJSEAAnalysisTab() {
  const [year, setYear] = useState('2026')
  const [gender, setGender] = useState('All')
  const [stream, setStream] = useState('All')
  const [data, setData] = useState<KJSEAAnalysis | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [learnerSearch, setLearnerSearch] = useState('')
  const [analysisView, setAnalysisView] = useState('learners')
  const [expandedLearner, setExpandedLearner] = useState<string | null>(null)
  const [rankingGender, setRankingGender] = useState('All')
  const [rankingStream, setRankingStream] = useState('All')

  const load = useCallback(async () => {
    setBusy(true); setError(null)
    try { setData(await examinations.kjseaAnalysis(Number(year))) }
    catch (err) { setError(friendlyApiError(err, 'load KJSEA analysis')) }
    finally { setBusy(false) }
  }, [year])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    document.body.classList.add('kjsea-wide-mode')
    return () => document.body.classList.remove('kjsea-wide-mode')
  }, [])

  const streams = data?.stream_analysis.map(item => item.group) ?? []
  const rows = (data?.leaderboard ?? []).filter(item =>
    (gender === 'All' || item.gender === gender) &&
    (stream === 'All' || item.stream === stream)
  )
  const total = rows.reduce((sum, row) => sum + row.total_points, 0)
  const mean = rows.length ? (total / rows.length).toFixed(2) : '—'
  const highest = rows.length ? Math.max(...rows.map(row => row.total_points)) : null
  const lowest = rows.length ? Math.min(...rows.map(row => row.total_points)) : null
  const points = (value: number | null) => value == null ? '—' : value.toLocaleString()
  const sectionTitle: React.CSSProperties = { margin: '0 0 12px', color: '#173b83', fontSize: '1.2rem', fontWeight: 800 }
  const tableStyle: React.CSSProperties = { width: '100%', borderCollapse: 'separate', borderSpacing: 0, minWidth: '650px' }
  const headCell: React.CSSProperties = { background: '#2949a6', color: '#fff', padding: '12px 14px', textAlign: 'left', fontSize: '.82rem', whiteSpace: 'nowrap' }
  const cell: React.CSSProperties = { padding: '11px 14px', borderBottom: '1px solid #e4eaf5', color: '#263653', fontSize: '.88rem' }
  const learningAreas = [
    { code: 'ENG', label: 'English' },
    { code: 'KIS', label: 'Kiswahili' },
    { code: 'MAT', label: 'Mathematics' },
    { code: 'INS', label: 'Integrated Science' },
    { code: 'AGN', label: 'Agriculture & Nutrition' },
    { code: 'SST', label: 'Social Studies' },
    { code: 'CRE', label: 'CRE' },
    { code: 'CAS', label: 'Creative Arts & Sports' },
    { code: 'PTS', label: 'Pre-technical Studies' },
  ] as const

  const scoreFor = (item: typeof rows[number], code: string): number | null => {
    const value = item.learning_area_levels?.[code] ?? item.learning_area_levels?.[code.toLowerCase()]
    return typeof value === 'number' && Number.isFinite(value) ? value : null
  }
  const meanFor = (items: typeof rows, code: string) => {
    const values = items.map(item => scoreFor(item, code)).filter((value): value is number => value !== null)
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
  }
  const boys = rows.filter(item => /^m/i.test(item.gender))
  const girls = rows.filter(item => /^f/i.test(item.gender))
  const streamGroups = [...new Set(rows.map(item => item.stream).filter(Boolean))].sort((a,b) => a.localeCompare(b))
  const rankingRows = rows.filter(item =>
    (rankingGender === 'All' || (rankingGender === 'Boys' ? /^m/i.test(item.gender) : /^f/i.test(item.gender))) &&
    (rankingStream === 'All' || item.stream === rankingStream)
  ).slice().sort((a,b) => b.total_points - a.total_points || a.learner_name.localeCompare(b.learner_name))
  const rankingPosition = (index: number) => index === 0 || rankingRows[index].total_points !== rankingRows[index - 1].total_points
    ? index + 1 : rankingPosition(index - 1)

  const tableRows = rows.filter(item => {
    const q = learnerSearch.trim().toLowerCase()
    return !q || item.learner_name.toLowerCase().includes(q) || item.assessment_number.toLowerCase().includes(q) || item.stream.toLowerCase().includes(q)
  })

  return <section className="section kjsea-one-view" style={{ display: 'grid', gap: '10px' }}>
    <div style={{ borderRadius: '18px', padding: '24px clamp(16px,3vw,32px)', color: '#fff', background: 'linear-gradient(120deg,#192b79 0%,#2458b7 52%,#0099a8 100%)', boxShadow: '0 10px 28px rgba(31,65,145,.2)', position: 'relative', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', right: '-35px', top: '-70px', width: '210px', height: '210px', borderRadius: '50%', background: 'rgba(255,255,255,.09)' }} />
      <div style={{ position: 'absolute', right: '95px', bottom: '-100px', width: '180px', height: '180px', borderRadius: '50%', background: 'rgba(255,193,7,.16)' }} />
      <div style={{ position: 'relative', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '14px' }}>
        <div>
          <div style={{ fontSize: '.72rem', fontWeight: 800, letterSpacing: '.16em', color: '#ffe08a', marginBottom: '7px' }}>SCHOOL PERFORMANCE DASHBOARD</div>
          <h2 style={{ margin: 0, fontSize: 'clamp(1.45rem,3vw,2.15rem)', color: '#fff', fontWeight: 850 }}>KJSEA Performance Analysis</h2>
          <p style={{ margin: '8px 0 0', color: '#e1edff', fontSize: '.9rem' }}>Grade 9 · Assessment year {year} · Ordinal points, not percentages</p>
        </div>
        <button className="button button--secondary button--sm" onClick={() => window.print()} style={{ background: '#fff', color: '#1e438f', borderColor: '#fff', fontWeight: 800 }}>Print analysis</button>
      </div>
      <div style={{ height: '5px', borderRadius: '9px', background: 'linear-gradient(90deg,#ffd34e,#ff8a35,#42d6bd)', marginTop: '20px' }} />
    </div>

    {error && <Alert tone="error">{error}</Alert>}
    <div className="card kjsea-report-selector" style={{ padding: '12px 16px', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', border: '1px solid #cbdaf4', background: '#f5f8ff' }}>
      <label className="field" style={{ minWidth: '260px', flex: '1 1 260px' }}><span className="field__label" style={{ fontWeight: 800, color: '#2949a6' }}>SELECT ONE REPORT</span>
        <select className="input" value={analysisView} onChange={event => setAnalysisView(event.target.value)}>
          <option value="learners">All learners — nine learning areas</option>
          <option value="subject">Subject mean analysis</option>
          <option value="gender-subject">Boys versus girls — subject analysis</option>
          <option value="stream-subject">Streams — subject mean analysis</option>
          <option value="gender-summary">Gender-wise performance summary</option>
          <option value="stream-summary">Stream-wise performance summary</option>
          <option value="ranked">Ranked learner list</option>
        </select>
      </label>
      <span style={{ color: '#64748b', fontSize: '.82rem' }}>Only the selected report is displayed. All other report tables remain hidden.</span>
    </div>

    <div className="card kjsea-common-filters" style={{ padding: '10px 14px', border: '1px solid #d9e5fa', background: '#f5f8ff' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,minmax(0,1fr))', gap: '10px', alignItems: 'end' }}>
        <label className="field"><span className="field__label">Assessment year</span><input className="input" type="number" min="2000" max="2100" value={year} onChange={event => setYear(event.target.value)} /></label>
        <label className="field"><span className="field__label">Gender</span><select className="input" value={gender} onChange={event => setGender(event.target.value)}><option>All</option><option>Female</option><option>Male</option><option>Not recorded</option></select></label>
        <label className="field"><span className="field__label">Stream</span><select className="input" value={stream} onChange={event => setStream(event.target.value)}><option>All</option>{streams.map(item => <option key={item}>{item}</option>)}</select></label>
        {analysisView === 'learners' ? <label className="field"><span className="field__label">Search learner / assessment no.</span><input className="input" value={learnerSearch} onChange={event => setLearnerSearch(event.target.value)} placeholder="Search…" /></label> : <button className="button button--primary" onClick={() => void load()} disabled={busy}>{busy ? 'Refreshing…' : 'Refresh analysis'}</button>}
      </div>
    </div>
    {data && <div className="kjsea-summary-cards" style={{ display: 'grid', gridTemplateColumns: 'repeat(4,minmax(0,1fr))', gap: '10px', width: '100%' }}>
      {([
        { label: 'Learners', value: rows.length.toLocaleString(), bg: 'linear-gradient(135deg,#087fc4,#19b4d1)', hint: 'Matching filters' },
        { label: 'Average points', value: mean, bg: 'linear-gradient(135deg,#07866f,#22b99a)', hint: 'Mean total points' },
        { label: 'Highest points', value: points(highest), bg: 'linear-gradient(135deg,#df7917,#ffad36)', hint: 'Top score' },
        { label: 'Lowest points', value: points(lowest), bg: 'linear-gradient(135deg,#7140a8,#a16bd0)', hint: 'Lowest score' },
      ]).map(item => <div key={item.label} style={{ padding: '12px 14px', borderRadius: '13px', color: '#fff', background: item.bg, boxShadow: '0 5px 14px rgba(34,55,100,.12)' }}>
        <div style={{ fontSize: '.75rem', fontWeight: 700 }}>{item.label}</div><div style={{ fontSize: '1.8rem', lineHeight: 1.15, fontWeight: 900, margin: '4px 0' }}>{item.value}</div><div style={{ fontSize: '.7rem', opacity: .9 }}>{item.hint}</div>
      </div>)}
    </div>}

    {analysisView === 'learners' && <>
      {busy ? <div className="card" style={{ padding: '28px', textAlign: 'center' }}>Loading learner results…</div> : data && <div className="card kjsea-results-table-card" style={{ display: analysisView === 'learners' ? undefined : 'none', padding: '12px', border: '1px solid #dbe6f5' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', padding: '8px 6px 14px' }}>
          <div><h3 style={{ margin: 0, color: '#173b83' }}>KJSEA ALL LEARNERS RESULTS — {year}</h3><div style={{ color: '#64748b', fontSize: '.85rem', marginTop: '4px' }}>Showing {tableRows.length} of {rows.length} learners · nine learning areas</div></div>
          <button className="button button--secondary button--sm" onClick={() => { setLearnerSearch(''); setGender('All'); setStream('All') }}>Clear filters</button>
        </div>
        <div style={{ overflow: 'auto', maxHeight: '72vh', border: '1px solid #dbe4f0', borderRadius: '10px' }}>
          <table className="kjsea-learners-grid">
            <thead><tr>{['POS.','Assessment No.','Class','Learner Name','Gender','ENG','KIS','MAT','INS','AGN','SST','CRE','CAS','PTS','TOTAL'].map(label => <th key={label}>{label}</th>)}</tr></thead>
            <tbody>{tableRows.map(item => {
              const areas = item.learning_area_levels ?? {}
              const areaValue = (code: string) => areas[code] ?? areas[code.toLowerCase()] ?? '—'
              const genderLabel = item.gender.toLowerCase().startsWith('f') ? 'F' : item.gender.toLowerCase().startsWith('m') ? 'M' : item.gender
              return <tr key={item.assessment_number}>
                <td className="kjsea-pos">{item.rank}</td>
                <td>{item.assessment_number}</td>
                <td>{item.stream || '—'}</td>
                <td className="kjsea-learner-name">{item.learner_name}</td>
                <td>{genderLabel}</td>
                {['ENG','KIS','MAT','INS','AGN','SST','CRE','CAS','PTS'].map(code => <td className="kjsea-score" key={code}>{areaValue(code)}</td>)}
                <td className="kjsea-total">{item.total_points}</td>
              </tr>
            })}</tbody>
          </table>
          {!tableRows.length && <p style={{ padding: '22px', textAlign: 'center', color: '#64748b' }}>No learners match the selected filters.</p>}
        </div>
      </div>}
    </>}

    {analysisView !== 'learners' && <>
    {busy ? <div className="card" style={{ padding: '28px', textAlign: 'center', color: '#31559c' }}>Loading KJSEA analysis…</div> : data && <>
      <div className="card" style={{ display: analysisView === 'subject' ? undefined : 'none', padding: '16px', border: '1px solid #cfe2f7' }}>
        <h3 style={sectionTitle}>Subject mean analysis</h3>
        <p style={{ margin: '-4px 0 12px', color: '#64748b', fontSize: '.85rem' }}>Average learning-area points across {rows.length} learners in the current filters.</p>
        <div style={{ overflowX: 'auto' }}><table style={tableStyle}><thead><tr>{['Learning area','Learners with result','Mean points'].map(h => <th key={h} style={headCell}>{h}</th>)}</tr></thead>
          <tbody>{learningAreas.map((area,index) => {
            const count = rows.filter(item => scoreFor(item, area.code) !== null).length
            const average = meanFor(rows, area.code)
            return <tr key={area.code} style={{ background: index % 2 ? '#f0f7ff' : '#fff' }}>
              <td style={{ ...cell, fontWeight: 800 }}>{area.code} — {area.label}</td>
              <td style={cell}>{count}</td>
              <td style={{ ...cell, fontWeight: 900, color: '#087b69' }}>{average === null ? '—' : average.toFixed(2)}</td>
            </tr>
          })}</tbody></table></div>
      </div>

      <div className="card" style={{ display: analysisView === 'gender-subject' ? undefined : 'none', padding: '16px', border: '1px solid #f0d9e5' }}>
        <h3 style={{ ...sectionTitle, color: '#9b356b' }}>Boys versus girls — subject analysis</h3>
        <p style={{ margin: '-4px 0 12px', color: '#64748b', fontSize: '.85rem' }}>Compares mean learning-area points for boys and girls. Difference is boys' mean minus girls' mean.</p>
        <div style={{ overflowX: 'auto' }}><table style={tableStyle}><thead><tr>{['Learning area',`Boys mean (n=${boys.length})`,`Girls mean (n=${girls.length})`,'Difference'].map(h => <th key={h} style={{ ...headCell, background: '#923d78' }}>{h}</th>)}</tr></thead>
          <tbody>{learningAreas.map((area,index) => {
            const boyMean = meanFor(boys, area.code)
            const girlMean = meanFor(girls, area.code)
            const difference = boyMean !== null && girlMean !== null ? boyMean - girlMean : null
            return <tr key={area.code} style={{ background: index % 2 ? '#fff4fa' : '#fff' }}>
              <td style={{ ...cell, fontWeight: 800 }}>{area.code} — {area.label}</td>
              <td style={{ ...cell, color: '#2361a5', fontWeight: 800 }}>{boyMean === null ? '—' : boyMean.toFixed(2)}</td>
              <td style={{ ...cell, color: '#b04483', fontWeight: 800 }}>{girlMean === null ? '—' : girlMean.toFixed(2)}</td>
              <td style={{ ...cell, fontWeight: 900, color: difference === null ? '#64748b' : difference > 0 ? '#087b69' : difference < 0 ? '#bd5527' : '#263653' }}>{difference === null ? '—' : `${difference > 0 ? '+' : ''}${difference.toFixed(2)}`}</td>
            </tr>
          })}</tbody></table></div>
      </div>

      <div className="card" style={{ display: analysisView === 'stream-subject' ? undefined : 'none', padding: '16px', border: '1px solid #d5eee4' }}>
        <h3 style={{ ...sectionTitle, color: '#087b69' }}>Streams — subject mean analysis</h3>
        <p style={{ margin: '-4px 0 12px', color: '#64748b', fontSize: '.85rem' }}>Mean points in each learning area for every class/stream.</p>
        <div style={{ overflowX: 'auto' }}><table style={{ ...tableStyle, minWidth: '1050px' }}><thead><tr>{['Class / Stream', 'Learners', ...learningAreas.map(area => area.code)].map(h => <th key={h} style={{ ...headCell, background: '#087b69', textAlign: 'center' }}>{h}</th>)}</tr></thead>
          <tbody>{streamGroups.map((group,index) => {
            const members = rows.filter(item => item.stream === group)
            return <tr key={group} style={{ background: index % 2 ? '#effaf5' : '#fff' }}>
              <td style={{ ...cell, fontWeight: 900, textAlign: 'left' }}>{group}</td>
              <td style={{ ...cell, textAlign: 'center' }}>{members.length}</td>
              {learningAreas.map(area => {
                const average = meanFor(members, area.code)
                return <td key={area.code} style={{ ...cell, textAlign: 'center', fontWeight: 800, color: average === null ? '#64748b' : '#087b69' }}>{average === null ? '—' : average.toFixed(2)}</td>
              })}
            </tr>
          })}</tbody></table></div>
        {!streamGroups.length && <p style={{ color: '#64748b' }}>No stream data available.</p>}
      </div>

      <div className="card" style={{ display: analysisView === 'gender-summary' ? undefined : 'none', padding: '16px', border: '1px solid #dbe6f5' }}>
        <h3 style={sectionTitle}>Gender-wise analysis</h3>
        <div style={{ overflowX: 'auto', borderRadius: '12px' }}><table style={tableStyle}><thead><tr>{['Gender','Learners','Average points','Highest','Lowest'].map(h => <th key={h} style={headCell}>{h}</th>)}</tr></thead>
          <tbody>{data.gender_analysis.map((item,index) => <tr key={item.group} style={{ background: index % 2 ? '#fff5e9' : '#edf6ff' }}>
            {[item.group,item.learners,points(item.average_points),points(item.highest_points),points(item.lowest_points)].map((value,i) => <td key={i} style={{ ...cell, fontWeight: i === 0 ? 800 : 500 }}>{value}</td>)}
          </tr>)}</tbody></table></div>
      </div>

      <div className="card" style={{ display: analysisView === 'stream-summary' ? undefined : 'none', padding: '16px', border: '1px solid #d7eee8' }}>
        <h3 style={{ ...sectionTitle, color: '#087b69' }}>Stream-wise analysis</h3>
        <div style={{ overflowX: 'auto', borderRadius: '12px' }}><table style={tableStyle}><thead><tr>{['Stream','Learners','Average points','Highest','Lowest'].map(h => <th key={h} style={{ ...headCell, background: '#087b69' }}>{h}</th>)}</tr></thead>
          <tbody>{data.stream_analysis.map((item,index) => <tr key={item.group} style={{ background: ['#eaf7ff','#eaf9f0','#fff5e5','#f4edff'][index % 4] }}>
            {[item.group,item.learners,points(item.average_points),points(item.highest_points),points(item.lowest_points)].map((value,i) => <td key={i} style={{ ...cell, fontWeight: i === 0 ? 800 : 500 }}>{value}</td>)}
          </tr>)}</tbody></table></div>
      </div>

      <div className="card" style={{ display: analysisView === 'ranked' ? undefined : 'none', padding: '16px', border: '1px solid #f2dfd1' }}>
        <h3 style={{ ...sectionTitle, color: '#b44e20' }}>Ranking & subject performance</h3>
        <p style={{ margin: '-4px 0 12px', color: '#64748b', fontSize: '.85rem' }}>Choose boys, girls, a stream, or combine both. Ranks are recalculated within the selected group; tied totals share the same rank.</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: '10px', marginBottom: '14px' }}>
          <label className="field"><span className="field__label">Rank by gender</span><select className="input" value={rankingGender} onChange={event => setRankingGender(event.target.value)}><option value="All">Boys and girls</option><option value="Boys">Boys only</option><option value="Girls">Girls only</option></select></label>
          <label className="field"><span className="field__label">Rank by stream</span><select className="input" value={rankingStream} onChange={event => setRankingStream(event.target.value)}><option value="All">All streams</option>{streams.map(item => <option key={item}>{item}</option>)}</select></label>
          <div style={{ alignSelf: 'end', color: '#526681', fontSize: '.85rem', padding: '10px 0' }}>Showing {rankingRows.length} learners</div>
          <button className="button button--secondary" style={{ alignSelf: 'end' }} onClick={() => window.print()}>Print selected ranking</button>
        </div>
        <div style={{ overflowX: 'auto', borderRadius: '12px' }}><table style={{ ...tableStyle, minWidth: '1180px' }}><thead><tr>{['Rank','Assessment no.','Class','Learner','Gender',...learningAreas.map(area => area.code),'Total'].map(h => <th key={h} style={{ ...headCell, background: '#bd5527', textAlign: 'center' }}>{h}</th>)}</tr></thead>
          <tbody>{rankingRows.map((item,index) => <tr key={item.assessment_number} style={{ background: index % 2 ? '#fff8ed' : '#fff' }}>
            <td style={{ ...cell, textAlign: 'center', fontWeight: 900 }}>{rankingPosition(index)}</td>
            <td style={{ ...cell, whiteSpace: 'nowrap' }}>{item.assessment_number}</td><td style={{ ...cell, textAlign: 'center' }}>{item.stream || '—'}</td><td style={{ ...cell, fontWeight: 750, whiteSpace: 'nowrap' }}>{item.learner_name}</td><td style={{ ...cell, textAlign: 'center' }}>{/^m/i.test(item.gender) ? 'M' : /^f/i.test(item.gender) ? 'F' : item.gender}</td>
            {learningAreas.map(area => <td key={area.code} style={{ ...cell, textAlign: 'center', fontWeight: 700 }}>{scoreFor(item,area.code) ?? '—'}</td>)}
            <td style={{ ...cell, textAlign: 'center', fontWeight: 900, color: '#087b69' }}>{item.total_points}</td>
          </tr>)}</tbody></table></div>
        {!rankingRows.length && <p style={{ padding: '18px', textAlign: 'center', color: '#64748b' }}>No learners match this gender and stream selection.</p>}
        <h4 style={{ margin: '18px 0 8px', color: '#173b83' }}>Subject means for selected group</h4>
        <div style={{ overflowX: 'auto' }}><table style={tableStyle}><thead><tr>{['Learning area','Learners with result','Mean points'].map(h => <th key={h} style={headCell}>{h}</th>)}</tr></thead><tbody>
          {learningAreas.map((area,index) => { const count=rankingRows.filter(item => scoreFor(item,area.code)!==null).length; const average=meanFor(rankingRows,area.code); return <tr key={area.code} style={{background:index%2?'#fff8ed':'#fff'}}><td style={{...cell,fontWeight:800}}>{area.code} — {area.label}</td><td style={cell}>{count}</td><td style={{...cell,fontWeight:900,color:'#087b69'}}>{average===null?'—':average.toFixed(2)}</td></tr>})}
        </tbody></table></div>
      </div>
    </>}
    </>}
  </section>
}

function ReportCard({ result, exam, onClose }: { result: StudentResult; exam: Examination; onClose: () => void }) { return <div className="card section" style={{ marginTop: 'var(--space-4)' }}><div style={{ display: 'flex', justifyContent: 'space-between' }}><h3>Report Card</h3><button className="button button--ghost button--sm" onClick={onClose}>Close</button></div><p><strong>{result.student_name}</strong> · {result.admission_number}</p><p>{exam.name} · Position {result.position ?? '—'} · Average {result.average}% · Band {result.band ?? '—'}</p><table style={{ width: '100%' }}><thead><tr><th>Subject</th><th>Score</th><th>%</th><th>Grade/Band</th></tr></thead><tbody>{result.subject_scores.map(subject => <tr key={subject.subject_id}><td>{subject.subject_id}</td><td>{subject.score}</td><td>{subject.percentage ?? '—'}</td><td>{subject.grade ?? subject.band ?? '—'}</td></tr>)}</tbody></table><button className="button button--primary button--sm" onClick={() => window.print()}>Print report card</button></div> }
function NewSeriesForm({ onCreated, onCancel }: { onCreated: () => void; onCancel: () => void }) {
  const [name, setName] = useState('')
  const [yearId, setYearId] = useState('')
  const [levelId, setLevelId] = useState('')
  const [termId, setTermId] = useState('')
  const [years, setYears] = useState<AcademicYear[]>([])
  const [levels, setLevels] = useState<Level[]>([])
  const [terms, setTerms] = useState<{ id: number; name: string; academic_year_id: number }[]>([])
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void Promise.all([api.academicYears(), api.levels(), api.terms()])
      .then(([yearRows, levelRows, termRows]) => {
        setYears(yearRows); setLevels(levelRows); setTerms(termRows)
        const current = yearRows.find(row => row.is_current) ?? yearRows[0]
        if (current) setYearId(String(current.id))
      })
      .catch(err => setError(friendlyApiError(err, 'load series options')))
  }, [])
  const availableTerms = terms.filter(term => !yearId || term.academic_year_id === Number(yearId))
  async function save() {
    if (!name.trim() || !levelId || !yearId || !termId) return
    try {
      await examinations.createSeries({ name: name.trim(), level_id: Number(levelId), academic_year_id: Number(yearId), term_id: Number(termId) })
      onCreated()
    } catch (err) { setError(friendlyApiError(err, 'create exam series')) }
  }
  return <div className="card section">
    {error && <Alert tone="error">{error}</Alert>}
    <div className="form form--grid">
      <label className="field"><span className="field__label">Series name</span><input className="input" value={name} onChange={e => setName(e.target.value)} /></label>
      <Select label="Education level" value={levelId} options={levels.map(item => [item.id, item.name] as Option)} onChange={setLevelId} />
      <Select label="Academic year" value={yearId} options={years.map(item => [item.id, item.name] as Option)} onChange={v => { setYearId(v); setTermId('') }} />
      <Select label="Term" value={termId} options={availableTerms.map(item => [item.id, item.name] as Option)} onChange={setTermId} />
    </div>
    <button className="button button--primary button--sm" disabled={!name.trim() || !levelId || !yearId || !termId} onClick={save}>Create series</button>
    <button className="button button--ghost button--sm" onClick={onCancel}>Cancel</button>
  </div>
}
function NewExamForm({ series, onCreated, onCancel }: { series: ExamSeries[]; onCreated: () => void; onCancel: () => void }) { const [seriesId, setSeriesId] = useState(String(series[0]?.id ?? '')); const [name, setName] = useState(''); const [date, setDate] = useState(''); const [total, setTotal] = useState('100'); const [passing, setPassing] = useState('50'); const [error, setError] = useState<string | null>(null); async function save() { try { await examinations.create({ series_id: Number(seriesId), name, exam_date: date || null, total_marks: Number(total), passing_marks: Number(passing) }); onCreated() } catch (err) { setError(friendlyApiError(err, 'create examination')) } } return <div className="card section">{error && <Alert tone="error">{error}</Alert>}<div className="form form--grid"><Select label="Series" value={seriesId} options={series.map(item => [item.id, item.name] as Option)} onChange={setSeriesId} /><label className="field"><span className="field__label">Examination name</span><input className="input" value={name} onChange={e => setName(e.target.value)} /></label><label className="field"><span className="field__label">Exam date</span><input className="input" type="date" value={date} onChange={e => setDate(e.target.value)} /></label><NumberField label="Total marks" value={total} onChange={setTotal} /><NumberField label="Passing marks" value={passing} onChange={setPassing} /></div><button className="button button--primary button--sm" disabled={!name.trim() || !seriesId} onClick={save}>Create examination</button> <button className="button button--ghost button--sm" onClick={onCancel}>Cancel</button></div> }
function NumberField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) { return <label className="field"><span className="field__label">{label}</span><input className="input" type="number" min="0" value={value} onChange={e => onChange(e.target.value)} /></label> }
function Select({ label, value, options, onChange }: { label: string; value: string; options: Array<[number | string, string]>; onChange: (value: string) => void }) { return <label className="field"><span className="field__label">{label}</span><select className="input" value={value} onChange={e => onChange(e.target.value)}><option value="">Select {label.toLowerCase()}</option>{options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label> }
