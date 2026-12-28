/** 时间源统一出口：组件与算法不直接 new Date()，便于测试替换（03 §8）。 */
export function now(): Date {
  return new Date();
}

export function nowMs(): number {
  return Date.now();
}

export function isoNow(): string {
  return new Date().toISOString();
}
