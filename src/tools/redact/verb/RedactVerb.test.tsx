import { render } from 'preact';
import { act } from 'preact/test-utils';
import { describe, expect, it } from 'vitest';
import RedactVerb from './RedactVerb.tsx';

function mount() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => render(<RedactVerb />, host));
  return host;
}

describe('RedactVerb', () => {
  it('blurs two lines inside the frost box', () => {
    const host = mount();
    const frost = host.querySelector('[data-part="frost"]');
    expect(frost).not.toBeNull();
    expect(frost.querySelectorAll('[data-part="blurred-line"]').length).toBe(2);
  });

  it('paints over a curved line with the brush', () => {
    const host = mount();
    const crisp = host.querySelector('[data-part="curve"] path');
    const painted = host.querySelector('[data-part="brushed"] path');
    expect(painted?.getAttribute('d')).toBe(crisp?.getAttribute('d'));
  });

  it('has a watermark and a white-out box over the footer', () => {
    const host = mount();
    expect(host.querySelector('[data-part="watermark"]')).not.toBeNull();
    expect(host.querySelector('[data-part="whiteout"]')).not.toBeNull();
  });
});
