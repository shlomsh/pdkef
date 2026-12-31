import { useEffect, useState } from 'preact/hooks';
import type { RedactAction, RedactState } from '../state/redactState.ts';
import useReadAhead, { useReadyPages } from './useReadAhead.ts';
import useRedactArming from './useRedactArming.ts';
import useRedactEditing from './useRedactEditing.ts';
import useRedactFind from './useRedactFind.ts';
import usePlaces, { useOfferPlaces, useReadForPlaces } from './usePlaces.ts';
import usePlacesLeft, { usePlaceLookup, useQuietEdits } from './usePlacesLeft.ts';
import { isSaving } from '../lib/saveStep.ts';
import { pictureTypeOf } from '../lib/pictureType.ts';
import { wordsBand, type WordsBand } from '../lib/wordsBand.ts';
import type { RedactPages } from './useRedactPages.ts';

/**
 * The editing side of the island: what is armed, everything that changes the
 * boxes, and find. `resetForNewFile` clears what belongs to the file just
 * replaced. The page column (`pages`) and the file's bytes come in because the
 * file session needs the pages before the bytes exist.
 */
export default function useRedactEditor({ state, dispatch, setAnnouncement, fileBytes, pages, onRead }: {
  state: RedactState;
  dispatch: (action: RedactAction) => void;
  setAnnouncement: (message: string) => void;
  fileBytes: ArrayBuffer | null;
  pages: RedactPages;
  /** PDK-281: told how much text the document has, once the reading the note under a mark or Find asks for is done. */
  onRead: (words: WordsBand) => void;
}) {
  // activeStyle is null | 'delete' | 'blackout' | 'blur' | 'whiteout'. Null -
  // nothing armed - is the resting state, exactly as it is in the Sign tool: a
  // tool arms for one box and disarms itself once that box is committed, unless
  // it has been locked on. Before this the tool was permanently armed (it even
  // started on Delete), so there was no state in which a drag on the document
  // meant anything but "draw a box" - which on a phone meant the page could not
  // be scrolled.
  const arming = useRedactArming({ state, dispatch });
  const [drawnId, onDrawn] = useState<string | null>(null);
  const editing = useRedactEditing({
    state, dispatch, setAnnouncement, fileBytes, pageWrapperRefs: pages.pageWrapperRefs,
    samplePage: pages.samplePage, arming, onDrawn,
  });
  const readShort = useReadForPlaces(state);
  const readLong = useReadAhead(state);
  const findKit = useRedactFind({ state, setAnnouncement, commands: editing.commands, readText: readShort || readLong });
  const { pages: read } = findKit.find;
  useEffect(() => {
    if (read) onRead(wordsBand(read, pictureTypeOf(state.document.file) !== null));
  }, [read]);
  useReadyPages(read, isSaving(state.save));
  const lookup = usePlaceLookup(findKit);
  const quiet = useQuietEdits(state, editing);
  useOfferPlaces({ drawnId, state, dispatch, lookup });
  const places = usePlaces({ state, quiet, dispatch, setAnnouncement, fileBytes, editing, findKit, lookup });
  const placesLeft = usePlacesLeft({ state, dispatch, quiet, findKit, lookup });

  const resetForNewFile = () => {
    editing.deleteTool.clearLifts();
    findKit.find.setOpen(false);
    findKit.find.setTerm('');
    findKit.find.setPreset(null);
  };

  return { arming, editing, findKit, places, placesLeft, resetForNewFile };
}

export type RedactEditor = ReturnType<typeof useRedactEditor>;
