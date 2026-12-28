import { useNavigate } from 'react-router-dom';
import { Button } from '../Button';
import { EmptyState } from '../States';

/** /assistant 占位页（05 §2）。 */
export function AssistantPage() {
  return (
    <div style={{ maxWidth: 560, margin: '0 auto' }}>
      <EmptyState
        title="学习助手（占位）"
        description="该功能尚未开放。当前可用：今日刷题、学科知识点、综合素质与搜索。"
        icon="spark"
      />
    </div>
  );
}

/** 404：未匹配路由的 EmptyState（05 §2）。 */
export function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <div style={{ maxWidth: 560, margin: '0 auto' }} data-testid="not-found-page">
      <EmptyState
        title="页面不存在"
        description="地址可能已变更或输入有误，回到今日继续刷题吧。"
        icon="alert"
        action={
          <Button variant="primary" onClick={() => navigate('/')}>
            返回今日
          </Button>
        }
      />
    </div>
  );
}
