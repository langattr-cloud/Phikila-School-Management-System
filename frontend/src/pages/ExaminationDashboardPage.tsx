import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { PageHeader } from '../components/PageHeader'
import { Alert } from '../components/Alert'
import { Badge, LoadingBlock } from '../components/States'
import { CheckIcon, ClipboardCheckIcon, LayersIcon, PrintIcon, SparkIcon, UserIcon } from '../components/icons'
import { Link } from '../lib/router'
import { examinations, type ExamSeries, type Examination } from '../lib/examinations'
import { friendlyApiError } from '../lib/api'

function statusTone(status: Examination['status']) {
  if (status === 'published') return 'success' as const
  if (status === 'locked') return 'info' as const
  return 'warning' as const
}

function levelLabel(name: string) {
  const value = name.toLowerCase()
  if (value.includes('pre')) return 'Pre-School'
  if (value.includes('junior')) return 'Junior Secondary'
  if (value.includes('senior')) return 'Senior Secondary'
  if (value.includes('primary')) return 'Primary'
  return null
}

export default function ExaminationDashboardPage() {
  const [series, setSeries] = useState<ExamSeries[]>([])
  const [exams, setExams] = useState<Examination[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void Promise.all([examinations.listSeries(), examinations.list()])
      .then(([nextSeries, nextExams]) => {
        if (cancelled) return
        setSeries(nextSeries)
        setExams(nextExams)
      })
      .catch(err => { if (!cancelled) setError(friendlyApiError(err, 'load examination dashboard')) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  const metrics = useMemo(() => ({
    total: exams.length,
    active: exams.filter(item => item.status === 'active').length,
    published: exams.filter(item => item.status === 'published').length,
    locked: exams.filter(item => item.status === 'locked').length,
    draft: exams.filter(item => item.status === 'draft').length,
  }), [exams])

  const levels = useMemo(() => {
    const found = new Set<string>()
    ;[...series.map(item => item.name), ...exams.map(item => item.name)].forEach(name => {
      const label = levelLabel(name)
      if (label) found.add(label)
    })
    return found
  }, [series, exams])

  return (
    <div>
      <PageHeader
        title="Examination"
        description="One workspace for examination setup, marks, results, report cards, and performance monitoring. Existing Teachers, Classes, Subjects, and Students remain the source of truth."
      />

      {error && <Alert tone="error">{error}</Alert>}

      {loading ? <LoadingBlock label="Loading examination dashboard" rows={4} /> : (
        <>
          <section className="section">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '10px', alignItems: 'stretch' }}>
              <Metric icon={<ClipboardCheckIcon />} iconTone="emerald" title="Examinations" value={metrics.total} detail={`${metrics.draft} draft`} />
              <Metric icon={<SparkIcon />} iconTone="gold" title="Active" value={metrics.active} detail="Open for marks" />
              <Metric icon={<CheckIcon />} iconTone="blue" title="Published" value={metrics.published} detail="Results released" />
              <Metric icon={<PrintIcon />} iconTone="purple" title="Locked" value={metrics.locked} detail="Finalised" />
            </div>
          </section>

          <section className="section">
            <div className="card" style={{ padding: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
                <div>
                  <h2 className="section__title" style={{ marginBottom: '.25rem' }}>Examination workspace</h2>
                  <p style={{ color: 'var(--color-ink-muted)', margin: 0 }}>All examination tasks are grouped here. The main sidebar stays uncluttered.</p>
                </div>
                <Link className="button button--primary" to="/examinations/setup">
                  <ClipboardCheckIcon aria-hidden="true" />
                  Create / Manage Examination
                </Link>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(10.5rem,1fr))', gap: '10px', marginTop: '12px' }}>
                <WorkspaceLink icon={<ClipboardCheckIcon />} iconTone="emerald" number="01" title="Examination Setup" description="Create examinations, dates, marks and pass requirements." to="/examinations/setup" />
                <WorkspaceLink icon={<LayersIcon />} iconTone="blue" number="02" title="Levels" description="Configure Pre-School, Primary and Secondary examination levels." to="/examinations/levels" />
                <WorkspaceLink icon={<UserIcon />} iconTone="gold" number="03" title="Teacher Assignments" description="Assign teachers and control marks-entry access." to="/examinations/marks-access" />
                <WorkspaceLink icon={<PrintIcon />} iconTone="purple" number="04" title="Results & Report Cards" description="Review results, analyse performance and generate report cards." to="/examinations/report-card" />
                <WorkspaceLink icon={<CheckIcon />} iconTone="emerald" number="05" title="Class Results" description="View class-level results and performance." to="/examinations/class-results" />
                <WorkspaceLink icon={<SparkIcon />} iconTone="purple" number="06" title="KJSEA Analysis" description="Open the uploaded KJSEA learner results, rankings and stream analysis." to="/examinations/legacy-setup?tab=kjsea" />
              </div>
            </div>
          </section>

          <section className="section">
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.7fr) minmax(15rem,1fr)', gap: '10px', alignItems: 'start' }}>
              <div className="card" style={{ padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: 'var(--space-3)' }}>
                  <h2 className="section__title" style={{ margin: 0 }}>Recent examinations</h2>
                  <Link className="button button--ghost button--sm" to="/examinations/setup">View all</Link>
                </div>
                {!exams.length ? <div style={{ color: 'var(--color-ink-muted)' }}>No examinations have been created yet.</div> : (
                  <div style={{ display: 'grid', gap: '8px' }}>
                    {exams.slice(0, 5).map(exam => (
                      <div key={exam.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--space-3)', padding: '10px 12px', border: '1px solid ' + (exam.status === 'published' ? '#8bcda8' : exam.status === 'locked' ? '#9db8dc' : exam.status === 'active' ? '#e8c66f' : '#c5afe8'), borderLeft: '4px solid ' + (exam.status === 'published' ? '#26965a' : exam.status === 'locked' ? '#477fbd' : exam.status === 'active' ? '#d39a19' : '#8964cf'), background: exam.status === 'published' ? 'linear-gradient(110deg,#effaf2,#e2f5e9)' : exam.status === 'locked' ? 'linear-gradient(110deg,#eff5fc,#e2edfa)' : exam.status === 'active' ? 'linear-gradient(110deg,#fff9e8,#fff0c9)' : 'linear-gradient(110deg,#f7f2ff,#ece3ff)', borderRadius: 'var(--radius-md)', flexWrap: 'wrap' }}>
                        <div>
                          <strong>{exam.name}</strong>
                          <div style={{ color: 'var(--color-ink-muted)', fontSize: '.85rem', marginTop: '.2rem' }}>{exam.exam_date || 'No date'} · {exam.total_marks} marks · Pass {exam.passing_marks}</div>
                        </div>
                        <Badge tone={statusTone(exam.status)}>{exam.status}</Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="card" style={{ padding: '12px' }}>
                <h2 className="section__title" style={{ marginBottom: '.25rem' }}>Connected modules</h2>
                <p style={{ color: 'var(--color-ink-muted)', fontSize: '.85rem', marginTop: 0 }}>Examination uses these existing records instead of duplicating them.</p>
                <div style={{ display: 'grid', gap: '8px', marginTop: '8px' }}>
                  <ExistingModule label="Students" to="/students" tone="blue" />
                  <ExistingModule label="Classes" to="/setup/academic-setup" tone="emerald" />
                  <ExistingModule label="Teachers" to="/setup/teachers" tone="gold" />
                  <ExistingModule label="Subjects" to="/setup/subjects" tone="purple" />
                </div>
              </div>
            </div>
          </section>

          <section className="section">
            <div className="card" style={{ padding: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <div>
                  <h2 className="section__title" style={{ marginBottom: '.25rem' }}>Examination levels</h2>
                  <p style={{ color: 'var(--color-ink-muted)', margin: 0 }}>Open level configuration for the school's four education stages.</p>
                </div>
                <Link className="button button--secondary button--sm" to="/examinations/levels">Manage levels</Link>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(12rem,1fr))', gap: 'var(--space-3)', marginTop: '8px' }}>
                {([
                  { label: 'Pre-School', short: 'PS', background: 'linear-gradient(135deg,#fff0e6,#ffdcc7)', border: '#ed986c', accent: '#a94f26' },
                  { label: 'Primary', short: 'P', background: 'linear-gradient(135deg,#e8f8ed,#ccefd7)', border: '#69bd85', accent: '#247344' },
                  { label: 'Junior Secondary', short: 'JS', background: 'linear-gradient(135deg,#eaf2ff,#d1e2ff)', border: '#79a7e8', accent: '#285b9e' },
                  { label: 'Senior Secondary', short: 'SS', background: 'linear-gradient(135deg,#f4edff,#e2d5ff)', border: '#a68add', accent: '#67449f' },
                ]).map(({ label, short, background, border, accent }) => (
                  <div key={label} style={{ padding: '11px 12px', border: '1px solid ' + border, borderLeft: '4px solid ' + accent, borderRadius: 'var(--radius-md)', background, boxShadow: 'var(--shadow-sm)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '.6rem' }}>
                      <span aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '2rem', height: '2rem', flex: '0 0 2rem', borderRadius: '.65rem', background: 'rgba(255,255,255,.72)', color: accent, fontWeight: 800, fontSize: '.78rem' }}>{short}</span>
                      <strong style={{ color: accent }}>{label}</strong>
                    </div>
                    <p style={{ color: '#465365', fontSize: '.85rem', margin: '.55rem 0 .65rem' }}>{levels.has(label) ? 'Available in current examination data.' : 'Ready for examination configuration.'}</p>
                    <Link className="button button--ghost button--sm" to="/examinations/levels" style={{ color: accent, borderColor: border }}>Configure →</Link>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  )
}

function Metric({ icon, iconTone, title, value, detail }: { icon: ReactNode; iconTone: 'emerald' | 'gold' | 'blue' | 'purple'; title: string; value: number; detail: string }) {
  const palette = {
    emerald: { background: 'linear-gradient(135deg,#e6fbf2,#c9f2df)', border: '#16a675', ink: '#087a5c' },
    gold: { background: 'linear-gradient(135deg,#fff8df,#ffedb5)', border: '#e6a21a', ink: '#946000' },
    blue: { background: 'linear-gradient(135deg,#eaf4ff,#cfe5ff)', border: '#3988d8', ink: '#205f9e' },
    purple: { background: 'linear-gradient(135deg,#f3edff,#e2d5ff)', border: '#8964cf', ink: '#6544a3' },
  } as const
  const color = palette[iconTone]
  return (
    <div className="card" style={{ padding: '.7rem .8rem', minHeight: '5.2rem', display: 'flex', alignItems: 'center', gap: '.8rem', borderRadius: 'var(--radius-lg)', boxShadow: 'var(--shadow-sm)', background: color.background, border: '1px solid ' + color.border, borderLeft: '4px solid ' + color.border }}>
      <IconBadge tone={iconTone}>{icon}</IconBadge>
      <div>
        <div style={{ color: 'var(--color-ink-muted)', fontSize: '.78rem', fontWeight: 600, letterSpacing: '.02em' }}>{title}</div>
        <div style={{ fontSize: '1.65rem', lineHeight: 1.05, fontWeight: 800, marginTop: '.3rem', color: color.ink }}>{value}</div>
        <div style={{ color: 'var(--color-ink-muted)', fontSize: '.75rem', marginTop: '.25rem' }}>{detail}</div>
      </div>
    </div>
  )
}

function IconBadge({ children, tone }: { children: ReactNode; tone: 'emerald' | 'gold' | 'blue' | 'purple' }) {
  const tones = {
    emerald: { background: '#e4f7ef', color: '#087a5c' },
    gold: { background: '#fff4d9', color: '#a36a00' },
    blue: { background: '#e6f0fb', color: '#225f9e' },
    purple: { background: '#eee8fb', color: '#6a49a5' },
  } as const
  return <span aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: '0 0 2.2rem', width: '2.2rem', height: '2.2rem', borderRadius: '.8rem', background: tones[tone].background, color: tones[tone].color }}>{children}</span>
}

function WorkspaceLink({ icon, iconTone, number, title, description, to }: { icon: ReactNode; iconTone: 'emerald' | 'gold' | 'blue' | 'purple'; number: string; title: string; description: string; to: string }) {
  const palette = {
    emerald: { background: '#effbf5', border: '#9cdec2', accent: '#087a5c' },
    gold: { background: '#fff9e8', border: '#f1d58b', accent: '#a36a00' },
    blue: { background: '#f0f7ff', border: '#b5d5f5', accent: '#225f9e' },
    purple: { background: '#f6f2ff', border: '#d2c1f3', accent: '#6a49a5' },
  } as const
  const color = palette[iconTone]
  return (
    <Link className="card" to={to} style={{ padding: '12px', textDecoration: 'none', color: 'inherit', display: 'block', background: color.background, border: '1px solid ' + color.border, borderTop: '3px solid ' + color.accent }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '.75rem' }}>
        <IconBadge tone={iconTone}>{icon}</IconBadge>
        <div style={{ color: color.accent, fontSize: '.75rem', fontWeight: 800, letterSpacing: '.05em' }}>{number}</div>
      </div>
      <strong style={{ display: 'block', marginTop: '.5rem' }}>{title}</strong>
      <p style={{ color: 'var(--color-ink-muted)', fontSize: '.85rem', margin: '.4rem 0 0', minHeight: '2.4rem' }}>{description}</p>
      <span className="button button--secondary button--sm" style={{ marginTop: '8px' }}>Open →</span>
    </Link>
  )
}

function ExistingModule({ label, to, tone }: { label: string; to: string; tone: 'blue' | 'emerald' | 'gold' | 'purple' }) {
  const palette = {
    blue: { background: '#edf5ff', border: '#a9c9ef', accent: '#285f9e' },
    emerald: { background: '#edfaf2', border: '#a3d9b9', accent: '#247344' },
    gold: { background: '#fff8e7', border: '#ecd28c', accent: '#946000' },
    purple: { background: '#f5f0ff', border: '#d1c0f0', accent: '#67449f' },
  } as const
  const color = palette[tone]
  return <Link className="button button--secondary" to={to} style={{ justifyContent: 'space-between', background: color.background, borderColor: color.border, color: color.accent }}>{label}<span aria-hidden="true">→</span></Link>
}
