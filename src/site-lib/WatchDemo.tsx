import { withIslandBoundary } from '#lib/telemetry/IslandErrorBoundary.tsx';
import VideoOffer, { type OfferedVideo } from '#shell/VideoOffer.tsx';

/** The first screen's last row: the demo, a press away (src/pages/redact.astro). */
export default withIslandBoundary(function WatchDemo({ video }: { video: OfferedVideo }) {
  return <VideoOffer video={video} place="start" tool="redact" />;
}, 'WatchDemo');
