/**
 * A test of two ways to leave a file in the toolbar (Shlomi, 2027-01-01): "Replace" and "Clear", or "Next file" and "Erase
 * file". It asks whether people who took their file also want it gone. Half the browsers get each, and a browser keeps its own:
 * the version is read from its anonymous id, so nothing new is stored, and it stays the same through a Clear, for as long as
 * the id does (browserTrail.ts). To end the test,
 * keep one version and delete this file.
 */
import { browserId } from '#lib/telemetry/browserTrail.ts';
import { isTestTraffic } from '#lib/telemetry/testTraffic.ts';

export type FileButtons = 'replace_clear' | 'open_erase';

/** The id is a hash, so its first digit is even as often as odd. Pure. @testSeam */
export const buttonsOf = (browser: string): FileButtons => (parseInt(browser[0], 16) % 2 ? 'open_erase' : 'replace_clear');

/** This browser's version. Our own tooling, which is never counted, gets today's buttons, or the new ones with `?buttons=open_erase`. */
export async function fileButtons(): Promise<FileButtons> {
  if (isTestTraffic()) return new URLSearchParams(location.search).get('buttons') === 'open_erase' ? 'open_erase' : 'replace_clear';
  // expected: a browser that cannot make the id is not counted either, and keeps today's buttons
  return browserId().then(buttonsOf, () => 'replace_clear' as const);
}
