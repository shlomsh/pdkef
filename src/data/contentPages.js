// Non-tool SEO/content pages: long-tail landing pages and OS how-to guides.
// Kept separate from tools.js (which is islands + the tool grid) since these
// pages carry no Preact island and aren't part of the tool suite itself, but
// they still need one place to drive the sitemap, the guides' own cross-links
// to each other, and the hub links back from tool pages, so slugs can't
// silently drift out of sync.
//
// `hub` is the tool page this content page hangs off. It is what makes the
// cluster reachable at all: without it every one of these pages was an orphan,
// linked only from inside the cluster and from sitemap.xml, so a visitor had
// no path to them and a crawler had no internal signal that they mattered.
// RelatedGuides.astro reads it to render the inbound links, exactly the way
// ToolCrossLinks.astro fixed the same problem between tool pages - card grid
// with an icon, title and one-line description, not a bare pill list, since
// this sits directly above ToolCrossLinks' own card grid on the same page.
//
// `alsoHub` (optional array) adds secondary inbound links beyond the primary
// `hub`, for SEO-06: /redact/ and /compress/ are the only two pages with real
// accumulated authority (Search Console), and four of these pages had no path
// from either one - reachable only from /sign/ or /organize-pdf/, which barely
// rank. Rather than moving the primary hub (which would pull a card off the
// tool page it's most relevant to), a page can additionally render on another
// tool's RelatedGuides grid. Route link equity from where it has accumulated,
// not by restructuring where a page conceptually belongs.
//
// `blurb` is that one-line description, RelatedGuides' equivalent of
// tools.js's gridDescription. `label` stays the short form OtherGuides.astro
// uses for its OS-switcher pills, where the "Signing on a different device?"
// heading already supplies the context a bare "Windows" needs.
import {
  Monitor,
  Laptop,
  Smartphone,
  TabletSmartphone,
  UserX,
  Download,
  Code2,
  Trash2,
  WifiOff,
  Layers,
  ScanText,
  IdCard,
  Languages,
  BookOpen,
  HardDriveDownload,
  ShieldCheck,
  Compass,
} from 'lucide-preact';

const landingPages = [
  {
    href: '/sign-pdf-no-signup/',
    label: 'Signing without an account',
    blurb: 'No account, no email, no trial that runs out.',
    icon: UserX,
    hub: 'sign',
    alsoHub: ['compress'],
    sitemapPriority: '0.6',
    sitemapChangefreq: 'monthly',
  },
  {
    href: '/install-pdf-app/',
    label: 'Installing it as an app',
    blurb: 'Install it, and every tool you have opened keeps working with no connection at all.',
    icon: Download,
    hub: 'sign',
    alsoHub: ['compress'],
    sitemapPriority: '0.6',
    sitemapChangefreq: 'monthly',
  },
  {
    href: '/offline-pdf-form-filler/',
    label: 'Filling a form offline',
    blurb: 'No upload, and it works on scans and flat PDFs with no real fields at all.',
    icon: WifiOff,
    hub: 'sign',
    alsoHub: ['redact'],
    sitemapPriority: '0.6',
    sitemapChangefreq: 'monthly',
  },
  {
    href: '/open-source-pdf-editor/',
    label: 'Open source & how to verify it',
    blurb: 'MIT licensed, plus a one-minute test that proves nothing uploads.',
    icon: Code2,
    hub: 'organize-pdf',
    alsoHub: ['redact'],
    sitemapPriority: '0.6',
    sitemapChangefreq: 'monthly',
  },
  {
    href: '/pdf-tools-without-uploading/',
    label: 'Working without uploading',
    blurb: 'Which jobs never send your file anywhere, and a two-minute check for any site.',
    icon: ShieldCheck,
    hub: 'organize-pdf',
    alsoHub: ['redact'],
    sitemapPriority: '0.6',
    sitemapChangefreq: 'monthly',
  },
  {
    href: '/ilovepdf-smallpdf-alternative/',
    label: 'How PDkef compares',
    blurb: 'Where six PDF tools work on your file, and when another one suits you better.',
    icon: Compass,
    hub: 'organize-pdf',
    alsoHub: ['redact'],
    sitemapPriority: '0.6',
    sitemapChangefreq: 'monthly',
  },
  {
    href: '/blur-vs-blackout-vs-delete-pdf/',
    label: 'Blur, blackout, or delete?',
    blurb: 'A visual guide to each option, and what saving a page as a picture means.',
    icon: Layers,
    hub: 'redact',
    sitemapPriority: '0.6',
    sitemapChangefreq: 'monthly',
  },
  {
    href: '/permanently-delete-text-from-pdf/',
    label: 'Delete text and images from a PDF',
    blurb: 'Delete text or an image and keep the rest of the page selectable.',
    icon: Trash2,
    hub: 'redact',
    sitemapPriority: '0.6',
    sitemapChangefreq: 'monthly',
  },
  {
    href: '/remove-camscanner-watermark-from-pdf/',
    label: 'Remove the CamScanner watermark',
    blurb: 'Tap the "Scanned with CamScanner" line away, on your phone or computer.',
    icon: ScanText,
    hub: 'redact',
    sitemapPriority: '0.6',
    sitemapChangefreq: 'monthly',
  },
  {
    href: '/pdf-wont-compress-to-100kb/',
    label: "Why 100KB won't fit",
    blurb: 'Real measured examples: how many pages actually fit before text blurs.',
    icon: ScanText,
    hub: 'compress',
    sitemapPriority: '0.6',
    sitemapChangefreq: 'monthly',
  },
  {
    href: '/photo-and-signature-size-for-forms/',
    label: 'Photo and signature size limits',
    blurb: 'What decides whether a portal photo fits, and what this tool does not do.',
    icon: IdCard,
    hub: 'compress-image',
    alsoHub: ['compress'],
    sitemapPriority: '0.6',
    sitemapChangefreq: 'monthly',
  },
  {
    href: '/how-to-scan-a-document-to-pdf/',
    label: 'Scan a document to PDF',
    blurb: 'The built-in ways on iPhone, Android, Windows and Mac, and when a photo is easier.',
    icon: ScanText,
    hub: 'scan-to-pdf',
    sitemapPriority: '0.6',
    sitemapChangefreq: 'monthly',
  },
  {
    href: '/sign-pdf-in-your-language/',
    label: 'Signing in your own language',
    blurb: 'Which fonts draw which languages, generated from the real font files.',
    icon: Languages,
    hub: 'sign',
    sitemapPriority: '0.6',
    sitemapChangefreq: 'monthly',
  },  {
    href: '/academic-paper-reader/',
    label: 'Reading academic papers',
    blurb: 'Highlight a paper, comment beside a passage, and print it with your notes.',
    icon: BookOpen,
    hub: 'highlight-pdf',
    sitemapPriority: '0.6',
    sitemapChangefreq: 'monthly',
  },
  {
    href: '/how-to-open-a-pdf-from-google-drive/',
    label: 'Open a PDF from Google Drive',
    blurb: 'Drive\'s Open with menu, or your device\'s file picker. The file goes to your device and nowhere else.',
    icon: HardDriveDownload,
    hub: 'merge',
    alsoHub: ['sign', 'compress'],
    sitemapPriority: '0.6',
    sitemapChangefreq: 'monthly',
  },
];

export const guides = [
  {
    href: '/how-to-sign-a-pdf-on-windows/',
    label: 'Windows',
    blurb: 'Sign a PDF without printing and scanning it.',
    icon: Monitor,
    hub: 'sign',
    sitemapPriority: '0.5',
    sitemapChangefreq: 'monthly',
  },
  {
    href: '/how-to-sign-a-pdf-on-mac/',
    label: 'Mac',
    blurb: 'What Preview covers, and where it stops.',
    icon: Laptop,
    hub: 'sign',
    sitemapPriority: '0.5',
    sitemapChangefreq: 'monthly',
  },
  {
    href: '/how-to-sign-a-pdf-on-iphone/',
    label: 'iPhone',
    blurb: 'What Markup covers, and where it stops.',
    icon: Smartphone,
    hub: 'sign',
    sitemapPriority: '0.5',
    sitemapChangefreq: 'monthly',
  },
  {
    href: '/how-to-sign-a-pdf-on-android/',
    label: 'Android',
    blurb: 'Sign a PDF on Android with no app to install.',
    icon: TabletSmartphone,
    hub: 'sign',
    sitemapPriority: '0.5',
    sitemapChangefreq: 'monthly',
  },
];

export const contentPages = [...landingPages, ...guides];

/**
 * Every content page that hangs off a given tool page: primary `hub` matches
 * first, then `alsoHub` ones, each in registry order. The two-tier sort is the
 * whole behavioural difference between the fields, and it is load-bearing -
 * a flat filter returns registry order, which put the two secondary cards
 * ABOVE `/redact/`'s own two topical guides, so the first thing a redact
 * visitor saw under "Documentation" was a form-filling guide.
 *
 * Pages read it through guideShelf(); its tests use it as the full list.
 */
/** @testSeam */
export function contentPagesForTool(slug) {
  return [
    ...contentPages.filter((page) => page.hub === slug),
    ...contentPages.filter((page) => page.alsoHub?.includes(slug)),
  ];
}

// The guides a tool page leads with, in order, where the hub order is not the
// right one: on /compress/ the size guide ranks above the general ones it also
// links, and /sign/ has eight guides of its own.
const FEATURED_GUIDES = {
  compress: ['pdf-wont-compress-to-100kb', 'photo-and-signature-size-for-forms', 'install-pdf-app'],
  sign: ['sign-pdf-no-signup', 'sign-pdf-in-your-language', 'offline-pdf-form-filler'],
};

const guideId = (page) => page.href.replace(/\//g, '');

/**
 * A tool page's guide shelf: the guide that leads, the two picked to sit beside
 * it, and the rest, which stay linked on one quiet line. Null without guides.
 */
export function guideShelf(slug) {
  const pages = contentPagesForTool(slug);
  if (pages.length === 0) return null;
  const featured = FEATURED_GUIDES[slug] ?? [];
  const rank = (page) => {
    const at = featured.indexOf(guideId(page));
    return at === -1 ? featured.length : at;
  };
  const [lead, ...rest] = [...pages].sort((a, b) => rank(a) - rank(b));
  return { lead, picks: rest.slice(0, 2), also: rest.slice(2) };
}
