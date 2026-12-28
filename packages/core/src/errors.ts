/** 骨架占位错误：T02 实现后该异常应彻底消失。 */
export class NotImplementedError extends Error {
  constructor(public readonly symbol: string) {
    super(`not implemented: ${symbol}`);
    this.name = 'NotImplementedError';
  }
}
