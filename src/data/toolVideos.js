// A tool's short video, shown below the tool on its English page. A tool added here
// also gets the player's origin in its CSP, which test:csp allows only on `/` and /redact/.
// The English home page shows the Redact video after The O.
// `length` and `offer` are the words that offer it to someone new inside the tool (VideoOffer).
/** @type {Record<string, { label: string; embed: string; poster: string; length: string; offer: { long: string; short: string; tip: string; close: string } }>} */
export const toolVideos = {
  redact: {
    label: 'How to blur text in a PDF, a one-minute video',
    embed: 'https://www.youtube-nocookie.com/embed/6s03GAb_CoI?autoplay=1&rel=0',
    poster: '/images/redaction-guide/how-to-blur-text-in-pdf-video.webp',
    length: '1:00',
    offer: { long: 'New here? Watch how it works', short: 'Watch how it works', tip: 'New here? Watch how', close: 'Close' },
  },
};
