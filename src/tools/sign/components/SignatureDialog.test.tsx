// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SignatureDialog from './SignatureDialog.tsx';
import * as errorReport from '#lib/telemetry/errorReport.ts';
import { waitUntil } from '../../../test/support/waitUntil.ts';

vi.mock('#lib/telemetry/errorReport.ts', { spy: true });

const host = document.createElement('div');
afterEach(() => {
  act(() => render(null, host));
  vi.unstubAllGlobals();
});

describe('SignatureDialog upload', () => {
  it('goes back to the picker and names a picture that will not decode', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom loads no images, so neither load nor error ever fires
    vi.stubGlobal('Image', class { onerror?: () => void; set src(_: string) { setTimeout(() => this.onerror?.()); } });
    const report = vi.spyOn(errorReport, 'reportError');
    document.body.appendChild(host);
    act(() => render(<SignatureDialog isOpen={false} onClose={() => {}} onSaveSignature={() => {}} />, host));
    act(() => { host.querySelector<HTMLButtonElement>('[data-editor-dialog-tab="upload"]')!.click(); });
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File([new Uint8Array([1, 2, 3])], 'photo.heic', { type: 'image/heic' });
    Object.defineProperty(file, 'arrayBuffer', { value: async () => new Uint8Array([1, 2, 3]).buffer });
    Object.defineProperty(input, 'files', { value: [file] });
    act(() => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    await waitUntil(() => report.mock.calls.length > 0 && !!host.querySelector('[data-editor-upload-dropzone]'));
    expect(report.mock.calls[0][1]).toMatchObject({ name: 'SignPictureUndecodable', facts: { mime: 'heic' } });
    // PDK-253
    expect(host.querySelector('[role="status"]')!.textContent).toBe('This picture didn’t open. It may be damaged, or a type this browser can’t show. Try a PNG or JPG.');
  });
});
