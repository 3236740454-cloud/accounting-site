import type { SynonymsFile } from '@accounting/contracts';

/**
 * 内置 CPA 术语同义词表（docs/08 §5.5「synonyms 补 CPA 术语」）。
 * 作用：内容仓库 search/synonyms.json 未覆盖的口语/缩写/旧称，由本表在检索时补缺；
 * 内容仓库自带的同义词优先（见 mergeSynonyms）。
 * 说明：expandTerms 双向生效（键 ↔ 值任一方向），因此每对同义词只写一次。
 */
export const CPA_SYNONYMS: SynonymsFile = {
  version: 1,
  map: {
    // 会计基础
    借贷记账法: ['复式记账法', '复式记账', '借贷复式记账法'],
    会计等式: ['会计恒等式', '会计平衡公式'],
    权责发生制: ['应收应付制', '应计制'],
    收付实现制: ['现金收付制', '现金制'],
    所有者权益: ['股东权益', '净资产'],
    利润表: ['损益表'],
    现金流量表: ['现金流表'],
    财务报表: ['会计报表'],
    合并财务报表: ['合并报表'],
    资产负债表日后事项: ['期后事项'],
    债务重组: ['债务重整'],
    非货币性资产交换: ['非货币性交易'],
    递延所得税: ['递延税款'],
    // 税法
    增值税: ['销项税', '进项税', 'VAT'],
    销项税: ['销项税额'],
    进项税: ['进项税额'],
    企业所得税: ['所得税'],
    个人所得税: ['个税'],
    // 财管
    净现值: ['NPV'],
    内部收益率: ['IRR'],
    加权平均资本成本: ['WACC'],
    资本成本: ['资金成本'],
    营运资本: ['营运资金'],
    本量利分析: ['量本利分析', 'CVP分析'],
    // 审计
    内部控制: ['内控'],
    审计意见: ['审计报告意见'],
    重要性: ['重要性水平'],
    职业怀疑: ['职业怀疑态度'],
    重大错报风险: ['错报风险'],
    控制测试: ['符合性测试'],
    实质性程序: ['实质性测试'],
    // 经济法
    法律行为: ['民事法律行为'],
    企业破产法: ['破产法'],
    // 战略与风控
    平衡计分卡: ['BSC'],
    关键绩效指标: ['KPI'],
    目标管理: ['MBO'],
    波特五力模型: ['五力模型'],
    SWOT分析: ['态势分析法'],
  },
};

function pushUnique(target: string[], values: Iterable<string>): void {
  const seen = new Set(target);
  for (const raw of values) {
    const v = (raw ?? '').trim();
    if (!v || seen.has(v)) continue;
    seen.add(v);
    target.push(v);
  }
}

/**
 * 合并同义词表：先 content（内容仓库 search/synonyms.json），再用 builtin 补缺；
 * 同一个键出现在两边时数组合并去重（内容仓库的条目排前）。
 */
export function mergeSynonyms(
  content: SynonymsFile | null | undefined,
  builtin: SynonymsFile = CPA_SYNONYMS,
): SynonymsFile {
  const map: Record<string, string[]> = {};
  const addAll = (src: SynonymsFile | null | undefined) => {
    const raw = src?.map ?? {};
    for (const [key, values] of Object.entries(raw)) {
      const k = (key ?? '').trim();
      if (!k || !Array.isArray(values)) continue;
      const list = map[k] ?? [];
      pushUnique(list, values);
      if (list.length > 0) map[k] = list;
    }
  };
  addAll(content);
  addAll(builtin);
  return { version: 1, map };
}
