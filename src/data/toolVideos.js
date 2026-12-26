// A tool's short video, shown below the tool on its English page. A tool added here
// also gets the player's origin in its CSP, which test:csp allows only on `/` and /redact/.
// The English home page shows the Redact video after The O.
// `clip` is a silent ten-second cut of it, played on the seat screen of the Redact page's story.
// `length` and `offer` are the words that offer it to someone new, on the first screen and in the tool (VideoOffer).
/** @type {Record<string, { label: string; embed: string; poster: string; clip: string; length: string; offer: { start: string; short: string; tip: string; close: string } }>} */
export const toolVideos = {
  redact: {
    label: 'How to blur text in a PDF, a short video',
    embed: 'https://www.youtube-nocookie.com/embed/JqY4qt17P4o?autoplay=1&rel=0',
    poster: '/images/redaction-guide/how-to-blur-text-in-pdf-video.svg',
    clip: '/images/redaction-guide/how-to-blur-text-in-pdf-clip.mp4',
    length: '1:16',
    offer: { start: 'Watch the demo', short: 'Watch demo', tip: 'New here? Watch how', close: 'Close' },
  },
};
