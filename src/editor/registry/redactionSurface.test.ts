import { describe, expect, it } from 'vitest';
import {
  redactionDrawingPreviewStyle,
  renderRedactionDrawingPreviewContent,
  renderRedactionSurface,
} from './redactionSurface.ts';

describe('redactionDrawingPreviewStyle', () => {
  it('is a translucent black fill for blackout, distinct from the committed solid fill', () => {
    const preview = redactionDrawingPreviewStyle('blackout', '#ff0000');
    expect(preview.backgroundColor).toBe('rgba(0, 0, 0, 0.7)');
    expect(preview.border).toBe('2px dashed #ff4757');

    const committed = renderRedactionSurface('blackout', '#ff0000').props.style;
    expect(committed.backgroundColor).toBe('#ff0000');
  });

  it('uses the remembered whiteout color at full opacity when it is black', () => {
    const preview = redactionDrawingPreviewStyle('whiteout', '#000000');
    expect(preview.backgroundColor).toBe('#000000');
    expect(preview.opacity).toBe(1);
  });

  it('dims a non-black whiteout preview to read as a ghost, not the committed color', () => {
    const preview = redactionDrawingPreviewStyle('whiteout', '#ffffff');
    expect(preview.backgroundColor).toBe('#ffffff');
    expect(preview.opacity).toBe(0.7);
  });
});

describe('renderRedactionSurface', () => {
  it('gives a copy of a brush stroke round ends', () => {
    expect(renderRedactionSurface('whiteout', '#ffffff', [0, 0.5]).props.style.borderRadius).toBe('0% 50% 50% 0% / 50%');
  });

  it('is square for a box that was drawn', () => {
    expect(renderRedactionSurface('whiteout').props.style.borderRadius).toBeUndefined();
  });
});

describe('renderRedactionDrawingPreviewContent', () => {
  it.each([[0.18, 0.18], [undefined, 0.3]])('blurs the page under a blur being drawn at strength %s by %s of its height', (strength, fraction) => {
    expect(renderRedactionDrawingPreviewContent('blur', strength)?.props.style.backdropFilter).toBe(`blur(calc(${fraction} * 100cqh))`);
  });

  it('returns null for blackout and whiteout', () => {
    expect(renderRedactionDrawingPreviewContent('blackout')).toBeNull();
    expect(renderRedactionDrawingPreviewContent('whiteout')).toBeNull();
  });
});
