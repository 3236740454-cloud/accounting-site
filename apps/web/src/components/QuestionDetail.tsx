import { useEffect, useMemo, useState } from 'react';
import type { QuestionDTO } from '@accounting/contracts';
import type { ApiClient } from '../lib/api';
import { toast } from '../stores/toast';
import { Button } from './Button';
import { Icon } from './Icon';
import { Modal } from './Overlay';
import { Tag } from './Chip';
import styles from './QuestionDetail.module.css';

const TYPE_LABEL: Record<string, string> = {
  single: '单选题',
  multiple: '多选题',
  judge: '判断题',
};

export interface QuestionDetailProps {
  question: QuestionDTO | null;
  open: boolean;
  onClose: () => void;
  /** 用于「加入今日」。 */
  client?: ApiClient;
  /** 知识点标题映射（kpId → title），可用时展示。 */
  kpTitles?: Record<string, string>;
  /** 加入成功后回调。 */
  onAdded?: (questionId: string) => void;
  /** 是否已加入（外部状态），可选。 */
  added?: boolean;
}

type AddState = 'idle' | 'loading' | 'done' | 'error';

/** 只读题详情弹层：题干、选项、答案解析（可折叠）、所属知识点、「加入今日」。 */
export function QuestionDetail({ question, open, onClose, client, kpTitles, onAdded, added }: QuestionDetailProps) {
  const [addState, setAddState] = useState<AddState>('idle');

  useEffect(() => {
    setAddState('idle');
  }, [question?.id, open]);

  const kpLine = useMemo(() => {
    if (!question || !kpTitles) return '';
    return question.kpIds
      .map((id) => kpTitles[id])
      .filter(Boolean)
      .join('、');
  }, [question, kpTitles]);

  if (!question) return null;

  const alreadyAdded = added || addState === 'done';

  const handleAdd = async () => {
    if (!client) {
      toast('当前无法加入队列：未配置 API 客户端', 'error');
      return;
    }
    setAddState('loading');
    try {
      await client.addToQueue({ questionId: question.id, origin: 'search' });
      setAddState('done');
      toast('已加入今日队列', 'success');
      onAdded?.(question.id);
    } catch (err) {
      setAddState('error');
      const message = err instanceof Error ? err.message : '加入失败';
      toast(message || '加入失败，请稍后重试', 'error');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="题目详情"
      data-testid="question-detail"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            关闭
          </Button>
          <Button
            variant="primary"
            onClick={handleAdd}
            loading={addState === 'loading'}
            disabled={alreadyAdded}
            iconLeft={alreadyAdded ? <Icon name="check" size={16} /> : <Icon name="plus" size={16} />}
            data-testid="question-detail-add"
          >
            {alreadyAdded ? '已加入今日' : addState === 'error' ? '重试加入今日' : '加入今日'}
          </Button>
        </>
      }
    >
      <div className={styles.detail}>
        <div className={styles.topRow}>
          <Tag tone="accent">{TYPE_LABEL[question.type] ?? question.type}</Tag>
          <span>难度 {question.difficulty}</span>
          {question.tags?.slice(0, 3).map((t) => (
            <Tag key={t}>{t}</Tag>
          ))}
        </div>
        <p className={styles.stem}>{question.stem}</p>
        {question.options && question.options.length > 0 ? (
          <ul className={styles.options}>
            {question.options.map((opt) => (
              <li key={opt.key} className={styles.option}>
                <span className={styles.optionKey}>{opt.key}.</span>
                <span className={styles.optionText}>{opt.text}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <details className={styles.answerBox}>
          <summary className={styles.answerSummary}>查看答案与解析</summary>
          <div className={styles.answerBody}>
            <p className={styles.answerLine}>
              参考答案：{question.answer && question.answer.length > 0 ? question.answer.join('、') : '—'}
            </p>
            {question.explanation ? <p className={styles.explanation}>{question.explanation}</p> : <p className={styles.kps}>暂无解析</p>}
          </div>
        </details>
        {kpLine ? <p className={styles.kps}>知识点：{kpLine}</p> : null}
      </div>
    </Modal>
  );
}
