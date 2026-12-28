import { Link, useParams } from 'react-router-dom';

/** 占位页：学科页（/subjects/:subjectId）。T06 由 left-nav 接入知识库。 */
export function SubjectPlaceholder() {
  const { subjectId = '' } = useParams();
  return (
    <section className="placeholder" aria-labelledby="subject-title">
      <h1 id="subject-title">学科页 · {subjectId || 'unknown'}（占位）</h1>
      <p>章节树与知识库渲染由 left-nav 在 T06 接入。</p>
      <p>
        <Link to="/subjects/accounting">会计学</Link> · <Link to="/subjects/tax">税法</Link> ·{' '}
        <Link to="/subjects/law">经济法</Link> · <Link to="/subjects/strategy-risk">战略与风控</Link>
      </p>
    </section>
  );
}
