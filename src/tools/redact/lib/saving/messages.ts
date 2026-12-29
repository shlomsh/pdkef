/** A running save (../saveLines.ts): what is being saved, and what it is on. */
export interface SavingMessages {
  title: string;
  /** The covered words were in the file's own details too, so the copy is made once more without them. */
  again: string;
  opening: string;
  deleting: string;
  covering: string;
  drawing: string;
  writing: string;
  checkingPage: string;
  checking: string;
}

export const englishSavingMessages: SavingMessages = {
  title: 'Saving {name}',
  again: 'Saving {name} again, without those file details',
  opening: 'Opening the file',
  deleting: 'Deleting on page {page}',
  covering: 'Covering box {box} of {boxes}, on page {page}',
  drawing: 'Drawing page {page} of {pages}',
  writing: 'Writing the new file',
  checkingPage: 'Checking page {page} of {pages} for anything left behind',
  checking: 'Checking for anything left behind',
};
