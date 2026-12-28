import { Link } from 'react-router-dom';

/** 占位页：404。T06 替换为 EmptyState。 */
export function NotFoundPlaceholder() {
  return (
    <section className="placeholder" aria-labelledby="notfound-title">
      <h1 id="notfound-title">页面不存在（占位）</h1>
      <p>
        <Link to="/">回到今日</Link>
      </p>
    </section>
  );
}
