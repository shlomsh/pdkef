import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, expect, it } from 'vitest';
import type { EditorElement } from '#editor/model/editorModel.ts';
import { englishSignMessages } from '#editor/registry/signMessages.ts';
import type { SignToolAction } from '../components/SignToolContext.tsx';
import { NOOP_FIELD_NAVIGATION } from '../components/toolbar/toolbarStatus.ts';
import { useSignKeyboard } from './useSignKeyboard.ts';

const root = document.createElement('div');
afterEach(() => { act(() => render(null, root)); document.body.replaceChildren(); });

it('Delete takes the selected mark away, except while a window is open over it (PDK-299)', () => {
  const actions: SignToolAction[] = [];
  const elements = [{ id: 'a', type: 'check', pageIndex: 0 }] as unknown as EditorElement[];
  function Host() {
    useSignKeyboard({
      dispatch: (action) => { actions.push(action); }, elements, activeElementId: 'a', editingElementId: null,
      fieldNavigation: NOOP_FIELD_NAVIGATION, enabled: false, logAction: () => {}, setAnnouncement: () => {}, messages: englishSignMessages,
    });
    return <dialog open><button type="button">Send</button></dialog>;
  }
  document.body.append(root);
  act(() => render(<Host />, root));
  const press = (on: Element) => on.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
  press(root.querySelector('button')!);
  expect(actions).toEqual([]);
  press(document.body);
  expect(actions).toContainEqual({ type: 'DELETE_ELEMENT', payload: 'a' });
});
