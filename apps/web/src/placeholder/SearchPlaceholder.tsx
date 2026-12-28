import { useSearchParams } from 'react-router-dom';

/** 占位页：搜索结果（/search?q=）。T06 由 left-nav 接入内存索引。 */
export function SearchPlaceholder() {
  const [params] = useSearchParams();
  const q = params.get('q') ?? '';
  return (
    <section className="placeholder" aria-labelledby="search-title">
      <h1 id="search-title">搜索（占位）</h1>
      <p>当前查询：{q ? `「${q}」` : '（空）'}</p>
      <p>关键词 + 近义词 + 搜索记录由 left-nav 在 T06 接入。</p>
    </section>
  );
}
