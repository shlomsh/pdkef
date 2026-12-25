/** The shape of Redact's strings about deleting: what was deleted, and what linked copies it touched. */
export interface DeletedMessages {
  summary: string;
  and: string;
  textAlone: string;
  textOne: string;
  textMany: string;
  imageAlone: string;
  imageOne: string;
  imageMany: string;
  markAlone: string;
  markOne: string;
  markMany: string;
  sharedImageOne: string;
  sharedImageMany: string;
  everyPageMessage: string;
  everyPageLabel: string;
}

export interface LinkedMessages {
  duplicated: string;
  duplicatedRepeat: string;
  unlinked: string;
  removedOtherOne: string;
  removedOtherMany: string;
  clearedOne: string;
  clearedMany: string;
  addedMoreOne: string;
  addedMoreMany: string;
}
