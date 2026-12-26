import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { heroLineOf, offerFor, practiceOffers } from './practiceOffers';
import { toolsBySlug } from '../data/tools.js';

const offers = Object.entries(practiceOffers);

describe('practiceOffers', () => {
  it('is keyed by tools that exist', () => {
    expect(offers.map(([slug]) => slug).filter((slug) => !toolsBySlug[slug])).toEqual([]);
  });

  it('says the first sentence of the subhead in the hero, and that the file stays', () => {
    expect(heroLineOf({ slug: 'merge', subhead: 'Combine PDFs. Reorder pages.' })).toBe('Combine PDFs. Your files stay on your device.');
    expect(heroLineOf({ slug: 'home', subhead: 'Tools.' })).toBeUndefined();
  });

  it('has the words of every edition of a tool, over the same files', () => {
    const root = 'src/content/localized-tools';
    const editions = fs.readdirSync(root).flatMap((locale) => fs.readdirSync(path.join(root, locale)).map((file) => [locale, path.basename(file, '.yaml')]));
    expect(editions.length).toBeGreaterThan(0);
    for (const [locale, slug] of editions) {
      const offer = offerFor(slug!, locale);
      expect(offer?.practice.files, `${locale}/${slug}`).toEqual(practiceOffers[slug!]!.practice.files);
      expect(Object.values({ ...offer!.practice, files: '', stays: offer!.stays }).filter((words) => Object.values(practiceOffers[slug!]!.practice).includes(words))).toEqual([]);
    }
    expect(offerFor('scan-to-pdf', 'he')).toBeUndefined();
  });

  it.each(offers)('%s offers files the site ships, named for what they are', (_slug, { practice }) => {
    for (const { href, fileName, type } of practice.files) {
      const bytes = fs.readFileSync(path.join('public', href));
      expect(bytes.subarray(0, 4).toString('latin1')).toBe(type === 'application/pdf' ? '%PDF' : '\xff\xd8\xff' + bytes.subarray(3, 4).toString('latin1'));
      expect(fileName.endsWith(type === 'application/pdf' ? '.pdf' : '.jpg')).toBe(true);
    }
  });
});
