import type { Mock } from 'vitest';

/**
 * Holds the next call of a spied async function in flight until released, then runs the real one. Merge's build
 * reads no file of its own (each file is read once, when it is added), so holding a file's read cannot hold a build:
 * a test holds the build itself.
 */
export function holdNextCall<Args extends unknown[], Result>(
  spy: Mock<(...args: Args) => Promise<Result>>,
  real: (...args: Args) => Promise<Result>,
) {
  const gate = Promise.withResolvers<void>();
  let started = false;
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a build that reads no file has nothing real a test can hold
  spy.mockImplementationOnce(async (...args: Args) => {
    started = true;
    await gate.promise;
    return real(...args);
  });
  return { started: () => started, release: () => gate.resolve() };
}
