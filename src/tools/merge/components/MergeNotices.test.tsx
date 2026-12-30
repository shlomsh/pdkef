import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MergeNotices from './MergeNotices.tsx';
import { toEntry, type FileEntry } from '../lib/mergeModel.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { isolateName } from '#lib/text/format.js';
import { englishMergeMessages, hebrewMergeMessages, type MergeMessages } from '../messages.ts';

type NoticesProps = Parameters<typeof MergeNotices>[0];

describe('MergeNotices', () => {
  let container: HTMLElement;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });
  afterEach(() => {
    act(() => render(null, container));
    container.remove();
  });

  const entryNamed = (name: string, error: FileEntry['error']): FileEntry => ({ ...toEntry(new File(['x'], name, { type: 'application/pdf' })), error });
  const mount = (props: Partial<NoticesProps>) => {
    act(() => render(
      <MergeNotices
        needsUnlock={null}
        probeSettled
        failedEntry={null}
        failedReason={null}
        shortage={null}
        otherError={false}
        unlockHref="/unlock/"
        onRemove={() => {}}
        onTryAgain={() => {}}
        t={englishMergeMessages}
        offlineNotReady="offline line"
        {...props}
      />,
      container,
    ));
  };
  const locked = (name: string) => ({ failedEntry: entryNamed(name, 'encrypted'), failedReason: 'encrypted' as const });
  const broken = (name: string) => ({ failedEntry: entryNamed(name, 'unreadable'), failedReason: 'unreadable' as const });

  it('names an encrypted file, links to Unlock, and removes it on the one offered action', () => {
    const onRemove = vi.fn();
    const failed = locked('locked.pdf');
    mount({ ...failed, onRemove });
    const notice = container.querySelector('[data-locked-notice]') as HTMLElement;
    expect(notice.textContent).toContain('"locked.pdf" is password-protected');
    expect(notice.querySelector('a')?.getAttribute('href')).toBe('/unlock/');
    expect(container.textContent).not.toContain("That didn't work");
    expect(container.querySelector('[role="alert"]')).toBeNull();
    act(() => (notice.querySelector('button') as HTMLButtonElement).click());
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledWith(failed.failedEntry.id);
  });

  it('keeps the inline notice and no locked-state panel when a protected file sits among several', () => {
    mount(locked('locked.pdf'));
    expect(container.querySelector('[data-needs-unlock]')).toBeNull();
    expect(container.querySelector('[data-locked-notice]')?.textContent).toContain('is password-protected');
  });

  it('reports an unreadable file by name as an error with no Unlock link', () => {
    const onRemove = vi.fn();
    const failed = broken('broken.pdf');
    mount({ ...failed, onRemove });
    const alert = container.querySelector('[role="alert"]') as HTMLElement;
    expect(alert.textContent).toContain('"broken.pdf" could not be read');
    expect(alert.querySelector('a')).toBeNull();
    act(() => (alert.querySelector('button') as HTMLButtonElement).click());
    expect(onRemove).toHaveBeenCalledWith(failed.failedEntry.id);
  });

  it('says a moved file is no longer where it was, in the unreadable notice\'s pattern, and removes it on the one offered action', () => {
    const onRemove = vi.fn();
    const failedEntry = entryNamed('moved.pdf', 'moved');
    mount({ failedEntry, failedReason: 'moved', onRemove });
    const alert = container.querySelector('[role="alert"]') as HTMLElement;
    expect(alert.textContent).toContain(formatMessage(englishMergeMessages.errorMoved, { name: isolateName('moved.pdf', 'ltr') }));
    expect(alert.textContent).not.toContain('damaged');
    expect(alert.querySelectorAll('button')).toHaveLength(1);
    expect(alert.querySelector('button')?.textContent).toBe(englishMergeMessages.removeAndMergeRest);
    expect(alert.querySelector('a, input')).toBeNull();
    act(() => (alert.querySelector('button') as HTMLButtonElement).click());
    expect(onRemove).toHaveBeenCalledWith(failedEntry.id);
  });

  it('shows no error while the lock probe has not settled', () => {
    mount({ ...locked('locked.pdf'), probeSettled: false });
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.querySelector('[data-locked-notice]')).toBeNull();
    mount({ ...broken('broken.pdf'), probeSettled: false });
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('shows the locked state alone, without any inline error, when a single file is protected', () => {
    mount({
      needsUnlock: { kind: 'needs-password', file: new File(['x'], 'locked.pdf'), bytes: new ArrayBuffer(0) },
      ...locked('locked.pdf'),
      otherError: true,
    });
    expect(container.querySelector('[data-needs-unlock="needs-password"]')).not.toBeNull();
    expect(container.querySelector('[data-locked-notice]')).toBeNull();
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('says the merge stopped for any other build error', () => {
    mount({ otherError: true });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(englishMergeMessages.errorNotMerged);
  });

  it('says memory ran out, with one more try, in place of the merge stopping (PDK-163)', () => {
    const onTryAgain = vi.fn();
    mount({ shortage: 'no memory', otherError: true, onTryAgain });
    const alerts = [...container.querySelectorAll('[role="alert"]')];
    expect(alerts).toHaveLength(1);
    expect(alerts[0].textContent).toContain('no memory');
    act(() => alerts[0].querySelector('button')!.click());
    expect(onTryAgain).toHaveBeenCalledTimes(1);
  });

  it('keeps the notice of a broken file beside it', () => {
    mount({ ...broken('bad.pdf'), shortage: 'no memory' });
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(2);
    expect(container.textContent).toContain('bad.pdf');
  });

  describe('in Hebrew', () => {
    const hebrew: MergeMessages = hebrewMergeMessages;

    it('shows the Hebrew locked-state copy', () => {
      mount({ needsUnlock: { kind: 'needs-password', file: new File(['x'], 'locked.pdf'), bytes: new ArrayBuffer(0) }, t: hebrew });
      expect(container.textContent).toContain(hebrew.protectedNeedsPasswordTitle);
      expect(container.textContent).toContain(hebrew.protectedUnlockIt);
    });

    it('isolates the file name in the encrypted notice', () => {
      mount({ ...locked('2025-locked.pdf'), t: hebrew });
      expect(container.querySelector('[data-locked-notice]')?.textContent).toContain('⁨2025-locked.pdf⁩');
    });

    it('isolates the file name in the unreadable error', () => {
      mount({ ...broken('2025-broken.pdf'), t: hebrew });
      expect(container.querySelector('[role="alert"]')?.textContent).toContain('⁨2025-broken.pdf⁩');
    });
  });
});
