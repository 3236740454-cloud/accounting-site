// scripts/seed/comprehensive/index.mjs
import ch01 from './ch01-exam.mjs';
import ch02 from './ch02-accounting.mjs';
import ch03 from './ch03-audit.mjs';
import ch04 from './ch04-tax.mjs';
import ch05 from './ch05-finance.mjs';
import ch06 from './ch06-strategy.mjs';
import ch07 from './ch07-law.mjs';
import ch08 from './ch08-ethics.mjs';

export default {
  id: 'comprehensive',
  chapters: [ch01, ch02, ch03, ch04, ch05, ch06, ch07, ch08],
};
