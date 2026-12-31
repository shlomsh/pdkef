import { useEffect, useState } from 'preact/hooks';
import type { RedactAction, RedactState } from '../state/redactState.ts';
import useReadAhead from './useReadAhead.ts';
import useRedactArming from './useRedactArming.ts';
import useRedactEditing from './useRedactEditing.ts';
import useRedactFind from './useRedactFind.ts';
import usePlaces, { useOfferPlaces, useReadForPlaces } from './usePlaces.ts';
import usePlacesLeft, { usePlaceLookup } from './usePlacesLeft.ts';
import { pictureTypeOf } from '../lib/pictureType.ts';
import type { SearchablePage } from '../lib/find/findMatches.ts';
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
  /** PDK-281: told how much text the document has, once its pages were read: for the note under a mark, for Find, or ahead of the save of a long file. */
  onRead: (file: File | null, words: WordsBand) => void;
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
  const findKit = useRedactFind({ state, setAnnouncement, commands: editing.commands, readText: useReadForPlaces(state) });
  const { file } = state.document;
  const tellRead = (read: SearchablePage[]) => onRead(file, wordsBand(read, pictureTypeOf(file) !== null));
  useReadAhead(state, tellRead);
  const { pages: read } = findKit.find;
  useEffect(() => {
    if (read) tellRead(read);
  }, [read]);
  const lookup = usePlaceLookup(findKit);
  useOfferPlaces({ drawnId, state, dispatch, lookup });
  const places = usePlaces({ state, dispatch, setAnnouncement, fileBytes, editing, findKit, lookup });
  const placesLeft = usePlacesLeft({ state, dispatch, editing, findKit, lookup });

  const resetForNewFile = () => {
    editing.deleteTool.clearLifts();
    findKit.find.setOpen(false);
    findKit.find.setTerm('');
    findKit.find.setPreset(null);
  };

  return { arming, editing, findKit, places, placesLeft, resetForNewFile };
}

export type RedactEditor = ReturnType<typeof useRedactEditor>;
