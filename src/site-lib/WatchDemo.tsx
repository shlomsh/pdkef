import { withIslandBoundary } from '#lib/telemetry/IslandErrorBoundary.tsx';
import VideoOffer, { type OfferedVideo } from '#shell/VideoOffer.tsx';

/** The first screen's demo button, a press away from the video (src/pages/redact.astro). */
export default withIslandBoundary(function WatchDemo({ video }: { video: OfferedVideo }) {
  return <VideoOffer video={video} place="start" tool="redact" />;
}, 'WatchDemo');
