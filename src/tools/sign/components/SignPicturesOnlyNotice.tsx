import PicturesOnlyNotice from '#editor-ui/PicturesOnlyNotice.tsx';
import type { SignMessages } from '#editor/registry/messages.ts';

/** Sign's words for the shared notice shown when a PDF can only be used as pictures. */
export default function SignPicturesOnlyNotice({ open, onContinue, t }: { open: boolean; onContinue: () => void; t: SignMessages }) {
  return (
    <PicturesOnlyNotice
      open={open}
      titleId="sign-pictures-only-title"
      title={t.picturesOnlyTitle}
      body={t.picturesOnlyBody}
      continueLabel={t.picturesOnlyContinue}
      chooseLabel={t.picturesOnlyChoose}
      onContinue={onContinue}
    />
  );
}
