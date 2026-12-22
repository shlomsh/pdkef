interface Span { start: number; end: number; formPath?: readonly string[] }

export const formPathKey = (item: Pick<Span, 'formPath'>): string => (item.formPath ?? []).join('>');

/** Which bytes of which stream on its page a deletion or an object is. */
export const spanKey = (item: Span): string => `${formPathKey(item)}:${item.start}:${item.end}`;
