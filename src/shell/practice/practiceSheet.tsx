import type { ComponentChild } from 'preact';
import PracticeButton, { type PracticeOffer } from './PracticeButton.tsx';

/** BasePdfTool's `empty` on a page that offers a practice document: a picture, the heading, and the two ways in. */
export function practiceSheet(offer: PracticeOffer, band: ComponentChild, session: { ownPicks: { readonly current: number }; openPractice: (files: File[]) => void }) {
  return {
    band,
    message: offer.drop,
    body: offer.dropNote,
    action: <PracticeButton offer={offer} ownPicks={session.ownPicks} onOpen={session.openPractice} />,
  };
}
