// scripts/seed/law/index.mjs
// 经济法种子入口：聚合各章。
import ch01 from './ch01-legalfoundation.mjs';
import ch02 from './ch02-property.mjs';
import ch03 from './ch03-contract.mjs';
import ch04 from './ch04-partnership.mjs';
import ch05 from './ch05-company.mjs';
import ch06 from './ch06-securities.mjs';
import ch07 from './ch07-bankruptcy.mjs';
import ch08 from './ch08-instruments.mjs';
import ch09 from './ch09-antitrust.mjs';
import ch10 from './ch10-foreign.mjs';

export default {
  id: 'law',
  chapters: [ch01, ch02, ch03, ch04, ch05, ch06, ch07, ch08, ch09, ch10],
};
