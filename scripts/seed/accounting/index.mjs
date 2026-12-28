// scripts/seed/accounting/index.mjs
// 会计学种子入口：聚合各章。新增章节时在此处 import 并加入 chapters 数组。
import ch01 from './ch01-overview.mjs';
import ch02 from './ch02-inventory.mjs';
import ch03 from './ch03-fixed-assets.mjs';
import ch04 from './ch04-intangible.mjs';
import ch05 from './ch05-investment-property.mjs';
import ch06 from './ch06-financial-assets.mjs';
import ch07 from './ch07-long-term-equity.mjs';
import ch08 from './ch08-asset-impairment.mjs';
import ch09 from './ch09-liabilities.mjs';
import ch10 from './ch10-revenue.mjs';
import ch11 from './ch11-income-tax.mjs';
import ch12 from './ch12-leases-debt.mjs';
import ch13 from './ch13-financial-statements.mjs';
import ch14 from './ch14-other.mjs';

export default {
  id: 'accounting',
  chapters: [ch01, ch02, ch03, ch04, ch05, ch06, ch07, ch08, ch09, ch10, ch11, ch12, ch13, ch14],
};
