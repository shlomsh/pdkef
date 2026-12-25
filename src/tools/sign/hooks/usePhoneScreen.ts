import useMediaMatch from '#editor-ui/hooks/useMediaMatch.ts';

/**
 * A touch screen with a phone's room: narrow, or a phone held sideways (short). An iPad is neither, unless its app is
 * sharing the screen in a narrow column. The narrowest iPad is 744px wide and 744px tall less the browser's own bars; the
 * widest phone is about 440px, and as tall as that when sideways.
 */
const PHONE_SCREEN_QUERY = '(pointer: coarse) and (max-width: 599px), (pointer: coarse) and (max-height: 499px)';

/**
 * Whether the screen is a phone's, for the editor pieces that only make sense there, such as the font bottom sheet (PDK-122).
 * Touch behaviour that has nothing to do with room (the soft keyboard, tap wording) asks `useCoarsePointer` instead.
 */
export default function usePhoneScreen(): boolean {
  return useMediaMatch(PHONE_SCREEN_QUERY);
}
