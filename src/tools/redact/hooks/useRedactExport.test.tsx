import { render } from 'preact';
import { useReducer } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import useRedactExport from './useRedactExport.ts';
import { redactImage } from '../lib/redactImage.ts';
import { applyPageEdits } from '../lib/applyPageEdits.js';
import { sendHandoff } from '#lib/handoff/sendHandoff.ts';
import { redactReducer, type RedactAction } from '../state/redactState.ts';
import { initialRedactStateFromPreferences } from '../lib/initialRedactState.ts';
import { englishRedactMessages as t } from '../messages.ts';

vi.mock('../lib/redactImage.ts', { spy: true });
vi.mock('../lib/applyPageEdits.js', { spy: true });
vi.mock('#lib/handoff/sendHandoff.ts', { spy: true });

const box = { id: 'b1', type: 'blackout' as const, pageIndex: 0, left: 10, top: 10, width: 20, height: 20 };

describe('useRedactExport output name', () => {
  let container = document.createElement('div');
  let outputFileName = '';
  let picture: string | null = null;
  let dispatchAction: (action: RedactAction) => void = () => {};

  function Probe() {
    const [state, dispatch] = useReducer(redactReducer, undefined, initialRedactStateFromPreferences);
    dispatchAction = dispatch;
    ({ outputFileName, picture } = useRedactExport({
      state,
      dispatch,
      setAnnouncement: () => {},
      setNeedsUnlock: () => {},
      getFileBytes: () => null,
    }));
    return null;
  }

  afterEach(() => {
    act(() => render(null, container));
    container.remove();
    container = document.createElement('div');
  });

  function open(name: string, type = 'application/pdf') {
    document.body.appendChild(container);
    act(() => render(<Probe />, container));
    act(() => dispatchAction({
      type: 'FILE_INITIALIZED',
      file: new File(['x'], name, { type }),
      restored: false,
      elements: [],
      past: [],
      carried: undefined,
      brush: { mode: 'box', size: 12 },
      activeColor: '#ffffff',
      activeBlurStrength: 0.3,
    }));
  }

  it('names the output redacted_ plus the file name before any box exists', () => {
    open('secret.pdf');
    expect(outputFileName).toBe('redacted_secret.pdf');
  });

  it('does not chain the prefix onto a name that already carries it', () => {
    open('redacted_secret.pdf');
    expect(outputFileName).toBe('redacted_secret.pdf');
  });

  it.each([
    ['a PNG', 'photo.png', 'image/png', 'redacted_photo.png'],
    ['a JPG', 'photo.jpg', 'image/jpeg', 'redacted_photo.jpg'],
  ])('keeps %s a picture in its name', (_label, name, type, expected) => {
    open(name, type);
    expect(outputFileName).toBe(expected);
    expect(picture).toBe(type);
  });
});

describe('useRedactExport of a picture', () => {
  let container = document.createElement('div');
  let api: ReturnType<typeof useRedactExport>;
  let dispatchAction: (action: RedactAction) => void = () => {};
  const pictureBytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3]).buffer;

  const said: string[] = [];
  function Probe({ bytes }: { bytes: ArrayBuffer | null }) {
    const [state, dispatch] = useReducer(redactReducer, undefined, initialRedactStateFromPreferences);
    dispatchAction = dispatch;
    api = useRedactExport({ state, dispatch, setAnnouncement: (message) => said.push(message), setNeedsUnlock: () => {}, getFileBytes: () => bytes });
    return null;
  }

  afterEach(() => {
    act(() => render(null, container));
    container.remove();
    container = document.createElement('div');
    vi.mocked(redactImage).mockClear();
    vi.mocked(applyPageEdits).mockClear();
    vi.mocked(sendHandoff).mockClear();
    said.length = 0;
  });

  async function openPicture(elements: typeof box[] = [box]) {
    document.body.appendChild(container);
    act(() => render(<Probe bytes={pictureBytes} />, container));
    act(() => dispatchAction({
      type: 'FILE_INITIALIZED',
      file: new File(['x'], 'photo.png', { type: 'image/png' }),
      restored: false,
      elements,
      past: [],
      carried: undefined,
      brush: { mode: 'box', size: 12 },
      activeColor: '#ffffff',
      activeBlurStrength: 0.3,
    }));
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom cannot decode a picture; redactImage itself is browser-tested
    vi.mocked(redactImage).mockImplementation(async () => new Blob(['painted'], { type: 'image/png' }));
  }

  it('builds the export with redactImage on the source bytes, never applyPageEdits', async () => {
    await openPicture();
    await act(async () => { await api.requestHandoff('compress'); });
    expect(redactImage).toHaveBeenCalledTimes(1);
    const [source, elements] = vi.mocked(redactImage).mock.calls[0]!;
    expect(source.type).toBe('image/png');
    expect(Array.from(new Uint8Array(source.bytes)), 'the source picture\'s bytes').toEqual(Array.from(new Uint8Array(pictureBytes)));
    expect(elements).toEqual([box]);
    expect(applyPageEdits).not.toHaveBeenCalled();
  });

  it('hands the export on, not the source: its bytes, image/png, and Compress lands on /compress-image/', async () => {
    await openPicture();
    await act(async () => { await api.requestHandoff('compress'); });
    expect(sendHandoff).toHaveBeenCalledTimes(1);
    const [target, payload, options] = vi.mocked(sendHandoff).mock.calls[0]!;
    expect(target).toBe('compress');
    const sent = payload as { fileName: string; fileType: string; fileBytes: ArrayBuffer };
    expect(sent.fileName).toBe('redacted_photo.png');
    expect(sent.fileType).toBe('image/png');
    expect(new TextDecoder().decode(sent.fileBytes)).toBe('painted');
    expect(options?.href).toBe('/compress-image/');
  });

  it('says picture, not PDF, when there is nothing to save yet', async () => {
    await openPicture([]);
    await act(async () => { await api.handleSavePdf('download'); });
    expect(said).toEqual([t.picture.drawFirst]);
    expect(t.picture.drawFirst).not.toBe(t.drawFirst);
  });
});
