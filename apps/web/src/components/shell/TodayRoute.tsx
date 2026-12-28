import { FeedPage } from '../../features/feed';
import { useProgressStore } from '../../stores/progress';

/**
 * 今日路由：把 feed-card 的 FeedPage 接入壳。
 * FeedPage 自身负责拉取今日队列与作答；这里只把「今日已答」同步到进度 store，供 TopBar 圆环显示。
 */
export function TodayRoute() {
  return (
    <FeedPage
      onAnswered={(answeredToday) => {
        useProgressStore.getState().setAnswered(answeredToday);
      }}
    />
  );
}
