// scripts/seed/tax/index.mjs
// 税法种子入口：聚合各章。
import ch01 from './ch01-taxoverview.mjs';
import ch02 from './ch02-vat.mjs';
import ch03 from './ch03-consumption-tax.mjs';
import ch04 from './ch04-eit.mjs';
import ch05 from './ch05-iit.mjs';
import ch06 from './ch06-small-taxes.mjs';
import ch07 from './ch07-customs.mjs';
import ch08 from './ch08-taxadmin.mjs';
import ch09 from './ch09-taxlegal.mjs';
import ch10 from './ch10-international.mjs';

export default {
  id: 'tax',
  chapters: [ch01, ch02, ch03, ch04, ch05, ch06, ch07, ch08, ch09, ch10],
};
