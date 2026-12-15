import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DetailsFooter } from './DetailsFooter.tsx';
import { englishRedactMessages } from '../../messages.ts';

const DETAILS_REVIEW = englishRedactMessages.details.review;

let host: HTMLElement | null = null;
function mount(vnode: preact.VNode) {
  host = document.createElement('div');
  document.body.appendChild(host);
  act(() => { render(vnode, host!); });
  return host;
}
afterEach(() => { if (host) { render(null, host); host.remove(); host = null; } });

describe('DetailsFooter', () => {
  it('shows the summary in bdi and calls onReview', () => {
    const onReview = vi.fn();
    const el = mount(<DetailsFooter summary={['דנה לוי', 'Acme']} onReview={onReview} />);
    const footer = el.querySelector('[data-details-footer]')!;
    const pieces = [...footer.querySelectorAll('bdi')].map((b) => b.textContent);
    expect(pieces).toEqual(['דנה לוי', 'Acme']);
    expect(footer.querySelector('bdi')!.parentElement!.textContent).toContain('דנה לוי · Acme');
    const button = footer.querySelector('button')!;
    expect(button.textContent).toBe(DETAILS_REVIEW);
    act(() => { button.click(); });
    expect(onReview).toHaveBeenCalledTimes(1);
  });

  it('says it is not available for a file whose details cannot be read', () => {
    const el = mount(<DetailsFooter summary={[]} onReview={() => {}} unavailable />);
    expect(el.querySelector('[data-details-unavailable]')!.textContent).toBe('Not available for this file.');
    expect(el.querySelector('button')).toBeNull();
  });

  it('renders nothing for an empty summary', () => {
    const el = mount(<DetailsFooter summary={[]} onReview={() => {}} />);
    expect(el.innerHTML).toBe('');
  });

  it('holds the line while reading, hidden from assistive tech, and shows nothing once read empty', () => {
    const el = mount(<DetailsFooter summary={[]} onReview={() => {}} reading />);
    const hold = el.querySelector('[data-details-reading]')!;
    expect(hold.getAttribute('aria-hidden')).toBe('true');
    expect(el.querySelector('[data-details-footer]')).toBeNull();
    act(() => { render(<DetailsFooter summary={[]} onReview={() => {}} />, el); });
    expect(el.querySelector('[data-details-reading]')).toBeNull();
  });
});
