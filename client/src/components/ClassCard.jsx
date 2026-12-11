import { Link } from 'react-router-dom';
import { useI18n } from '../lib/i18n.jsx';

export default function ClassCard({ cls }) {
  const { t } = useI18n();
  return (
    <Link to={`/classes/${cls.id}`} className="card block p-4 transition hover:border-indigo-300 hover:shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">{cls.name}</h3>
          <p className="text-xs text-slate-500">{t('class.grade')} {cls.grade_level} · {cls.academic_year}</p>
        </div>
        <span className="shrink-0 rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-600">
          {t('classes.students_count', { n: cls.student_count })}
        </span>
      </div>
      <div className="mt-3 flex flex-wrap gap-1">
        {cls.subjects.length
          ? cls.subjects.map((s) => <span key={s.subject_id} className="chip">{s.name}</span>)
          : <span className="text-xs text-slate-400">{t('classes.no_subject')}</span>}
      </div>
    </Link>
  );
}
