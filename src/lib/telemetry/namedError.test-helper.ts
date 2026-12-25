import { CodeError } from './diagnosedError.ts';

/** An error of ours under any name, for tests of the reporter. A `stack` given stands in for the real one. @testSeam */
export class TestBroke extends CodeError {
  constructor(name = 'TestBroke', message = 'boom', stack?: string) {
    super(name, message, { asset: 'test' });
    if (stack !== undefined) this.stack = stack;
  }
}

/** One whose stack is a single frame in our built output. @testSeam */
export const errorOfOurs = (frame: string, message = 'boom', name = 'TypeError') =>
  new TestBroke(name, message, `${name}: ${message}\n    at f (https://pdkef.com/_astro/${frame})`);
