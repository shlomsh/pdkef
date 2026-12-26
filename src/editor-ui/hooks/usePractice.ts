import { useRef } from 'preact/hooks';

/**
 * A practice document comes over the network, so a file of the person's own given meanwhile wins over it
 * (PracticeButton). `handleFilesAdded` is the tool's own, counting those files; the document opens uncounted.
 */
export function usePractice<Given extends unknown[], Result>(open: (...given: Given) => Result) {
  const ownPicks = useRef(0);
  const handleFilesAdded = (...given: Given): Result => {
    ownPicks.current += 1;
    return open(...given);
  };
  return { handleFilesAdded, openPractice: open, ownPicks };
}
