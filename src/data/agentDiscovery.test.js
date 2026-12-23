import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { listedTools } from './tools.js';

const read = (p) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');
const skillPath = 'public/.well-known/agent-skills/pdf-tools/SKILL.md';
const skill = read(skillPath);

// The agent-skills index (Cloudflare discovery RFC v0.2.0) carries a sha256
// of the SKILL.md bytes that clients verify, so an edit to the skill without a
// new digest makes every client reject it. The message prints the new value.
describe('agent discovery files', () => {
  const index = JSON.parse(read('public/.well-known/agent-skills/index.json'));
  const entry = index.skills[0];

  it('index digest matches SKILL.md', () => {
    const digest = 'sha256:' + crypto.createHash('sha256').update(fs.readFileSync(skillPath)).digest('hex');
    expect(entry.digest, `SKILL.md changed; set digest to ${digest}`).toBe(digest);
    expect(entry.type).toBe('skill-md');
    expect(entry.url).toBe('/.well-known/agent-skills/pdf-tools/SKILL.md');
    expect(entry.description.length).toBeLessThanOrEqual(1024);
  });

  it('SKILL.md frontmatter agrees with the index entry', () => {
    expect(skill).toMatch(new RegExp(`^---\\nname: ${entry.name}\\ndescription: ${entry.description.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n---`));
  });

  it('SKILL.md names every real tool page and WebMCP slug', () => {
    for (const t of listedTools) {
      expect(skill).toContain(`https://pdkef.com${t.href}`);
      expect(skill).toContain(`\`${t.slug}\``);
    }
  });

  it('ard.json entries point at the skill and claim nothing we lack', () => {
    const ard = JSON.parse(read('public/.well-known/ard.json'));
    for (const e of ard.entries) {
      expect(e.identifier).toMatch(/^urn:air:pdkef\.com:[a-z0-9-]+:[a-z0-9-]+$/);
      expect(e.type).toBe('application/ai-skill+md');
      expect(Number(Boolean(e.url)) + Number(Boolean(e.data))).toBe(1);
      expect(e.representativeQueries.length).toBeGreaterThanOrEqual(2);
      expect(e.representativeQueries.length).toBeLessThanOrEqual(5);
    }
    expect(ard.entries[0].url).toBe('https://pdkef.com' + entry.url);
  });

  it('the catalog entry says where the skill is published from, and claims no more than that', () => {
    const ard = JSON.parse(read('public/.well-known/ard.json'));
    // ARD's schema is closed: `contributor` is required, and an unsigned manifest proves nothing, so
    // the one claim here is a source anyone can open.
    expect(ard.entries[0].trustManifests).toEqual([
      { contributor: 'https://pdkef.com', provenance: [{ relation: 'publishedFrom', sourceId: 'https://github.com/shlomsh/pdkef' }] },
    ]);
  });

  it('SKILL.md and agents.md say when to use PDkef and when not to', () => {
    for (const p of [skillPath, 'public/agents.md']) {
      expect(read(p)).toMatch(/## When to use this/);
      // Several files at once is fine (Compress Image takes a folder); what PDkef lacks is a way in without a browser.
      expect(read(p)).toMatch(/Not a fit: processing with no browser involved/);
    }
  });

  it('every agent file names the current WebMCP entry point', () => {
    for (const p of [skillPath, 'public/agents.md', 'public/llms.txt']) {
      expect(read(p)).toContain('`document.modelContext`');
      expect(read(p)).not.toContain('navigator.modelContext');
    }
  });

  it('the home page Link header names files that exist', () => {
    const { headers } = JSON.parse(read('vercel.json'));
    const link = headers.find((h) => h.source === '/')?.headers.find((h) => h.key === 'Link')?.value ?? '';
    const targets = [...link.matchAll(/<([^>]+)>; rel="([^"]+)"/g)].map(([, href, rel]) => [rel, href]);
    expect(targets).toEqual([
      ['sitemap', '/sitemap.xml'],
      ['describedby', '/llms.txt'],
      ['ard', '/.well-known/ard.json'],
      ['alternate', '/index.md'],
    ]);
    for (const p of ['public/llms.txt', 'public/.well-known/ard.json', 'src/pages/sitemap.xml.js', 'src/pages/index.md.ts']) {
      expect(fs.existsSync(p), p).toBe(true);
    }
  });

  it('agents.md names every listed tool by its address', () => {
    const missing = listedTools.map((t) => t.href).filter((href) => !read('public/agents.md').includes(href));
    expect(missing).toEqual([]);
  });

  it('writes no em dashes', () => {
    for (const p of [skillPath, 'public/agents.md', 'public/.well-known/ard.json']) expect(read(p)).not.toContain('—');
  });
});
