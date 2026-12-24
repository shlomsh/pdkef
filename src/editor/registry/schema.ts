export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function hasNumber(value: Record<string, unknown>, key: string) {
  return typeof value[key] === 'number' && Number.isFinite(value[key]);
}

export function hasString(value: Record<string, unknown>, key: string) {
  return typeof value[key] === 'string';
}

/** Absent, or two shares of the width that leave something between them. */
export function hasRoundEndsOrNone({ roundEnds }: Record<string, unknown>) {
  return roundEnds === undefined || (Array.isArray(roundEnds) && roundEnds.length === 2
    && roundEnds.every((end) => typeof end === 'number' && end >= 0 && end <= 0.5));
}

export function hasBoxGeometry(value: Record<string, unknown>) {
  return hasNumber(value, 'left') && hasNumber(value, 'top')
    && hasNumber(value, 'width') && hasNumber(value, 'height');
}
