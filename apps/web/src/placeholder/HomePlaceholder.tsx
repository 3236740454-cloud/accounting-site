/** 占位页：今日推流。T07（feed-card）接管。 */
export function HomePlaceholder() {
  return (
    <section className="placeholder" aria-labelledby="home-title">
      <h1 id="home-title">今日推流（占位）</h1>
      <p>FeedCard 卡片流将由 feed-card 在 T07 接入；当前仅验证路由与构建。</p>
    </section>
  );
}
