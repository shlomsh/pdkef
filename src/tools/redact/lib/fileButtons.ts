/**
 * A test of two ways to leave a file in the toolbar (Shlomi, 2027-01-01): "Replace" and "Clear", or "Next file" and "Erase
 * file". It asks whether people who took their file also want it gone. Half the browsers get each, and a browser keeps its own:
 * the version is read from its anonymous id, so nothing new is stored, and it stays the same through a Clear, for as long as
 * the id does (browserTrail.ts). To end the test,
 * keep one version and delete this file.
 */
import { browserId } from '#lib/telemetry/browserTrail.ts';

export type FileButtons = 'replace_clear' | 'open_erase';

/** The id is a hash, so its first digit is even as often as odd. Pure. @testSeam */
export const buttonsOf = (browser: string): FileButtons => (parseInt(browser[0], 16) % 2 ? 'open_erase' : 'replace_clear');

/** `counted`: the person got it by chance, so they are part of the test. */
interface Given { version: FileButtons; counted: boolean }

/**
 * This browser's version. `?buttons=open_erase` or `?buttons=replace_clear` shows one on purpose, to try it, and is not counted.
 * Neither are automated browsers, nor one that cannot make the id: both keep today's buttons.
 */
export async function fileButtons(): Promise<Given> {
  const asked = new URLSearchParams(location.search).get('buttons');
  if (asked === 'open_erase' || asked === 'replace_clear') return { version: asked, counted: false };
  const todays: Given = { version: 'replace_clear', counted: false };
  // expected: plain http has no Web Crypto to make the id with
  return navigator.webdriver ? todays : browserId().then((id) => ({ version: buttonsOf(id), counted: true }), () => todays);
}
