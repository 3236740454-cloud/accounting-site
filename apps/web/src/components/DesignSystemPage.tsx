import { useState } from 'react';
import type { ReactNode } from 'react';
import type { ContentBlock } from '@accounting/contracts';
import { BlocksRenderer } from './Blocks';
import { Button } from './Button';
import { Card } from './Card';
import { Chip, Tag } from './Chip';
import { Icon } from './Icon';
import type { IconName } from './Icon';
import { Drawer, Modal, Sheet } from './Overlay';
import { QuestionDetail } from './QuestionDetail';
import { RingProgress } from './RingProgress';
import { SectionHeader } from './SectionHeader';
import { EmptyState, ErrorState, Skeleton } from './States';
import { Tabs } from './Tabs';
import { toast } from '../stores/toast';
import styles from './DesignSystemPage.module.css';

const BUTTON_VARIANTS = ['primary', 'secondary', 'ghost', 'danger'] as const;
const BUTTON_STATES = ['default', 'hover', 'active', 'focus-visible', 'disabled', 'loading', 'error'] as const;

const DEMO_BLOCKS: ContentBlock[] = [
  { kind: 'text', text: '资产减值损失一经确认，在以后会计期间不得转回（适用《企业会计准则第 8 号——资产减值》）。' },
  {
    kind: 'formula',
    latex: '\\text{摊余成本} = \\text{期初余额} + \\text{实际利息} - \\text{现金流入} - \\text{已偿还本金}',
    text: '摊余成本 = 期初余额 + 实际利息 − 现金流入 − 已偿还本金',
  },
  {
    kind: 'table',
    headers: ['项目', '账面价值', '计税基础', '暂时性差异'],
    rows: [
      ['固定资产', '1,200,000', '1,000,000', '应纳税 200,000'],
      ['预计负债', '80,000', '0', '可抵扣 80,000'],
    ],
  },
  { kind: 'callout', tone: 'tip', text: '先判断差异是否影响应纳税所得额，再区分应纳税暂时性差异与可抵扣暂时性差异。' },
  { kind: 'callout', tone: 'trap', text: '商誉减值损失不得转回；其他资产减值准则范围内的资产减值损失同样不得转回。' },
  { kind: 'callout', tone: 'warn', text: '注意：存货跌价准备、应收款项坏账准备适用不同准则，其转回规则与资产减值准则不同。' },
  { kind: 'case', title: '案例：固定资产折旧与暂时性差异', text: 'A 公司 20×1 年购入设备，原价 100 万元，会计折旧 5 年直线法，税法折旧 4 年。', anchor: '见《所得税》章 · 暂时性差异' },
];

const ICON_NAMES: IconName[] = [
  'logo', 'search', 'menu', 'close', 'chevron-down', 'chevron-right', 'settings', 'logout', 'user', 'book',
  'grid', 'target', 'alert', 'info', 'refresh', 'plus', 'check', 'clock', 'sidebar', 'panel', 'spark',
];

function DemoCell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.cell}>
      <span className={styles.cellLabel}>{label}</span>
      {children}
    </div>
  );
}

const SWATCHES: Array<[string, string]> = [
  ['--c-bg', 'var(--c-bg)'],
  ['--c-surface', 'var(--c-surface)'],
  ['--c-surface-2', 'var(--c-surface-2)'],
  ['--c-border', 'var(--c-border)'],
  ['--c-text', 'var(--c-text)'],
  ['--c-text-muted', 'var(--c-text-muted)'],
  ['--c-accent', 'var(--c-accent)'],
  ['--c-success', 'var(--c-success)'],
  ['--c-warn', 'var(--c-warn)'],
  ['--c-danger', 'var(--c-danger)'],
  ['--c-info', 'var(--c-info)'],
  ['--c-focus', 'var(--c-focus)'],
];

/** /design-system：设计系统页，展示 05 §9 全部组件与八态（仅 dev 路由）。 */
export default function DesignSystemPage() {
  const [tab, setTab] = useState('overview');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [cardSelected, setCardSelected] = useState(false);
  const [chipActive, setChipActive] = useState('all');

  return (
    <div className={styles.page} data-testid="design-system-page">
      <SectionHeader
        as="h1"
        title="设计系统"
        subtitle="05 §9 组件库与八态展示（默认 / hover / focus-visible / active / disabled / loading / error / empty）。仅开发环境注册本路由。"
      />

      <section className={styles.section} aria-labelledby="ds-tokens">
        <SectionHeader as="h2" title="Token 色板" subtitle="中性占位 token（styles/tokens.css）；组件只消费变量，不写死 hex。" />
        <div className={styles.swatches}>
          {SWATCHES.map(([name, value]) => (
            <div key={name} className={styles.swatch}>
              <div className={styles.swatchColor} style={{ background: value }} />
              <span>{name}</span>
            </div>
          ))}
        </div>
      </section>

      <section className={styles.section} aria-labelledby="ds-button">
        <SectionHeader as="h2" title="Button" subtitle="4 variant × 8 状态；loading 自动禁用并 aria-busy；触控目标 ≥44px。" />
        {BUTTON_VARIANTS.map((variant) => (
          <div key={variant} className={styles.grid}>
            {BUTTON_STATES.map((state) => (
              <DemoCell key={state} label={`${variant} · ${state}`}>
                <Button
                  variant={variant}
                  demoState={state}
                  loading={state === 'loading'}
                  iconLeft={<Icon name={state === 'error' ? 'alert' : 'plus'} size={16} />}
                >
                  {state === 'error' ? '操作失败' : state === 'loading' ? '处理中' : '按钮'}
                </Button>
              </DemoCell>
            ))}
            <DemoCell label={`${variant} · empty`}>
              <Button variant={variant} disabled>
                空态不适用
              </Button>
            </DemoCell>
          </div>
        ))}
        <div className={styles.row}>
          <Button size="sm">小号</Button>
          <Button size="md">中号</Button>
          <Button size="lg">大号</Button>
          <Button block iconRight={<Icon name="chevron-right" size={16} />}>
            块级按钮
          </Button>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="ds-card">
        <SectionHeader as="h2" title="Card" subtitle="default / hover / selected / disabled / loading / error / empty。" />
        <div className={styles.grid}>
          <Card>
            <strong>default</strong>
            <p className={styles.hint}>默认卡片</p>
          </Card>
          <Card demoState="hover">
            <strong>hover</strong>
            <p className={styles.hint}>悬停态（静态演示）</p>
          </Card>
          <Card selected={cardSelected} onClick={() => setCardSelected((v) => !v)}>
            <strong>{cardSelected ? 'selected' : '可选中'}</strong>
            <p className={styles.hint}>点击切换 aria-pressed</p>
          </Card>
          <Card clickable disabled>
            <strong>disabled</strong>
            <p className={styles.hint}>禁用态</p>
          </Card>
          <Card>
            <Skeleton lines={3} height={14} />
          </Card>
          <Card>
            <ErrorState compact title="加载失败" message="卡片级错误态" onRetry={() => toast('已重试（演示）', 'info')} />
          </Card>
          <Card>
            <EmptyState compact title="暂无内容" description="卡片级空态" />
          </Card>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="ds-ring">
        <SectionHeader as="h2" title="RingProgress" subtitle="SVG 圆环，role=progressbar；value 夹紧 0..1。" />
        <div className={styles.row}>
          <RingProgress value={0} />
          <RingProgress value={0.25} size={52} />
          <RingProgress value={0.6} size={64} strokeWidth={6} />
          <RingProgress value={1} label="满" />
          <RingProgress value={1.5} ariaLabel="超界夹紧" />
        </div>
      </section>

      <section className={styles.section} aria-labelledby="ds-chip">
        <SectionHeader as="h2" title="Chip / Tag" subtitle="default / hover / active / disabled；Tag 六种语义色。" />
        <div className={styles.row}>
          <Chip active={chipActive === 'all'} onClick={() => setChipActive('all')}>
            全部
          </Chip>
          <Chip active={chipActive === 'kp'} onClick={() => setChipActive('kp')}>
            知识点
          </Chip>
          <Chip active={chipActive === 'q'} onClick={() => setChipActive('q')}>
            题目
          </Chip>
          <Chip disabled onClick={() => undefined}>
            禁用
          </Chip>
        </div>
        <div className={styles.row}>
          <Tag>neutral</Tag>
          <Tag tone="accent">accent</Tag>
          <Tag tone="success">success</Tag>
          <Tag tone="warn">warn</Tag>
          <Tag tone="danger">danger</Tag>
          <Tag tone="info">info</Tag>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="ds-tabs">
        <SectionHeader as="h2" title="Tabs" subtitle="键盘 ← → 切换并聚焦，Home / End 首尾；可横向滚动。" />
        <Tabs
          ariaLabel="设计系统标签示例"
          value={tab}
          onChange={setTab}
          items={[
            { id: 'overview', label: '总览' },
            { id: 'kp', label: '知识点', badge: 12 },
            { id: 'question', label: '题目', badge: 34 },
            { id: 'disabled', label: '禁用', disabled: true },
          ]}
        />
        <p className={styles.hint} role="tabpanel" id="panel-tab">
          当前选中：{tab}
        </p>
      </section>

      <section className={styles.section} aria-labelledby="ds-overlay">
        <SectionHeader as="h2" title="Drawer / Sheet / Modal" subtitle="焦点陷阱、Esc 关闭、遮罩点击关闭、关闭后还原焦点。" />
        <div className={styles.row}>
          <Button variant="secondary" onClick={() => setDrawerOpen(true)}>
            打开 Drawer
          </Button>
          <Button variant="secondary" onClick={() => setSheetOpen(true)}>
            打开 Sheet
          </Button>
          <Button variant="secondary" onClick={() => setModalOpen(true)}>
            打开 Modal
          </Button>
          <Button variant="secondary" onClick={() => setDetailOpen(true)}>
            打开题目详情
          </Button>
        </div>
        <Drawer open={drawerOpen} onClose={() => setDrawerOpen(false)} title="抽屉示例" side="left">
          <div className={styles.panelContent}>
            <p>抽屉内容：可用于学科章节树或设置。</p>
            <Button onClick={() => setDrawerOpen(false)}>关闭抽屉</Button>
          </div>
        </Drawer>
        <Sheet open={sheetOpen} onClose={() => setSheetOpen(false)} title="底部 Sheet 示例">
          <div className={styles.panelContent}>
            <p>底部 Sheet 内容。</p>
            <Button onClick={() => setSheetOpen(false)}>关闭 Sheet</Button>
          </div>
        </Sheet>
        <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="确认操作">
          <p>Modal 内容示例。</p>
          <div className={styles.row}>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              取消
            </Button>
            <Button onClick={() => setModalOpen(false)}>确定</Button>
          </div>
        </Modal>
        <QuestionDetail
          open={detailOpen}
          onClose={() => setDetailOpen(false)}
          question={{
            id: 'demo-q',
            subject: 'accounting',
            kpIds: ['accounting:demo'],
            type: 'single',
            stem: '下列关于资产减值损失转回的表述中，正确的是（ ）。',
            options: [
              { key: 'A', text: '资产减值损失一经确认，在以后会计期间不得转回' },
              { key: 'B', text: '所有资产减值损失都可以转回' },
            ],
            answer: ['A'],
            explanation: '适用《企业会计准则第 8 号——资产减值》的资产，减值损失一经确认不得转回。',
            difficulty: 2,
            expectedSeconds: 60,
            examWeight: 3,
            examRefs: [],
            sources: [],
            confidence: { score: 0.9, dims: { sourceLevel: 0.9, examCorroboration: 0.9, timeliness: 0.9, crossSource: 0.9 }, level: 'verified', computedAt: '2026-12-28T00:00:00.000Z' },
            status: 'published',
            tags: ['资产减值'],
            createdAt: '2026-12-28T00:00:00.000Z',
            updatedAt: '2026-12-28T00:00:00.000Z',
          }}
          kpTitles={{ 'accounting:demo': '资产减值损失的转回' }}
        />
      </section>

      <section className={styles.section} aria-labelledby="ds-states">
        <SectionHeader as="h2" title="EmptyState / ErrorState / Skeleton" subtitle="空态、错误态必带说明；错误态带重试。" />
        <div className={styles.grid}>
          <EmptyState title="暂无数据" description="换个筛选条件试试" />
          <EmptyState compact title="暂无错题" icon="check" action={<Button size="sm">去刷题</Button>} />
          <ErrorState message="网络不可用，请检查后重试" onRetry={() => toast('已重试（演示）', 'info')} />
          <ErrorState compact title="加载失败" message="右侧面板不可用" onRetry={() => undefined} />
          <Card>
            <Skeleton lines={4} />
          </Card>
          <Card>
            <Skeleton width={120} height={20} />
            <div style={{ height: 8 }} />
            <Skeleton width="80%" height={14} />
          </Card>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="ds-toast">
        <SectionHeader as="h2" title="Toast" subtitle="info / success / error / warn，3 秒自动消失，aria-live=polite。" />
        <div className={styles.row}>
          <Button variant="secondary" onClick={() => toast('这是一条提示', 'info')}>
            info
          </Button>
          <Button variant="secondary" onClick={() => toast('保存成功', 'success')}>
            success
          </Button>
          <Button variant="secondary" onClick={() => toast('操作失败，请重试', 'error')}>
            error
          </Button>
          <Button variant="secondary" onClick={() => toast('注意：每日上限已调整', 'warn')}>
            warn
          </Button>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="ds-blocks">
        <SectionHeader as="h2" title="Blocks 五类" subtitle="text / formula（纯文本降级）/ table / callout / case。" />
        <Card>
          <BlocksRenderer blocks={DEMO_BLOCKS} />
        </Card>
        <Card>
          <EmptyState compact title="空 blocks" description={<BlocksRenderer blocks={[]} />} />
        </Card>
      </section>

      <section className={styles.section} aria-labelledby="ds-icons">
        <SectionHeader as="h2" title="Icon" subtitle="内联 SVG，aria-hidden（除显式 title）。" />
        <div className={styles.row}>
          {ICON_NAMES.map((name) => (
            <span key={name} className={styles.cell} style={{ alignItems: 'center' }}>
              <Icon name={name} size={22} />
              <span className={styles.cellLabel}>{name}</span>
            </span>
          ))}
        </div>
      </section>
    </div>
  );
}
