import { render } from 'preact';
import { act } from 'preact/test-utils';
import { describe, expect, it } from 'vitest';
import { useOutputNameOverride } from './useOutputNameOverride.ts';

type Api = ReturnType<typeof useOutputNameOverride>;

function mount(initial: File | null, extension?: string) {
  const container = document.createElement('div');
  let api!: Api;
  const Probe = ({ file }: { file: File | null }) => {
    api = useOutputNameOverride(file, { prefix: 'signed_', ...(extension ? { extension } : {}) });
    return null;
  };
  const show = (file: File | null) => act(() => render(<Probe file={file} />, container));
  show(initial);
  return { get: () => api, show };
}

const pdf = (name: string) => new File(['x'], name, { type: 'application/pdf' });

describe('useOutputNameOverride', () => {
  it('saves as .pdf unless given another extension, and hands that extension to the identity row', () => {
    expect(mount(pdf('Lease.pdf')).get().identityRename.extension).toBe('.pdf');
    const h = mount(pdf('Lease.png'), '.png');
    expect(h.get().parts.fileName).toBe('signed_Lease.png');
    expect(h.get().identityRename.extension).toBe('.png');
    act(() => h.get().rename('Final'));
    expect(h.get().parts.fileName).toBe('Final.png');
    expect(mount(pdf('a.jpg'), '.jpg').get().parts.fileName).toBe('signed_a.jpg');
  });

  it('starts as prefix plus the source name, all of it editable', () => {
    const h = mount(pdf('Lease.pdf'));
    expect(h.get().identityRename.name).toBe('signed_Lease');
    expect(h.get().parts.fileName).toBe('signed_Lease.pdf');
  });

  it('a typed name replaces the whole name, prefix included; empty or the automatic name goes back', () => {
    const h = mount(pdf('Lease.pdf'));
    act(() => h.get().rename('Final'));
    expect(h.get().parts.fileName).toBe('Final.pdf');
    act(() => h.get().rename(''));
    expect(h.get().parts.fileName).toBe('signed_Lease.pdf');
    act(() => h.get().rename('Final'));
    act(() => h.get().rename('signed_Lease'));
    expect(h.get().customised).toBe(false);
  });

  it('opening a different file drops the typed name', () => {
    const h = mount(pdf('Lease.pdf'));
    act(() => h.get().rename('Final'));
    h.show(pdf('Other.pdf'));
    expect(h.get().parts.fileName).toBe('signed_Other.pdf');
  });

  it('a different File with the same name drops the typed name too', () => {
    const h = mount(pdf('Lease.pdf'));
    act(() => h.get().rename('Final'));
    h.show(pdf('Lease.pdf'));
    expect(h.get().parts.fileName).toBe('signed_Lease.pdf');
  });
});
