/**
 * Where a person turns their own connection off. A page cannot do it for them, so pressing the
 * switch in the Redact story says where theirs is (RedactStory.astro), on a line of its own.
 */
export function offlineHint({ userAgent, maxTouchPoints }: { userAgent: string; maxTouchPoints: number }): string {
  return `This one's yours to flip.\n${place(userAgent, maxTouchPoints)}`;
}

function place(userAgent: string, maxTouchPoints: number): string {
  const mac = userAgent.includes('Macintosh');
  // An iPad calls itself a Mac, and only its touch screen tells them apart.
  if (/iPhone|iPad|iPod/.test(userAgent) || (mac && maxTouchPoints > 1)) return 'Airplane mode is in your Control Center.';
  if (userAgent.includes('Android')) return 'Swipe down from the top of your screen for airplane mode.';
  if (mac) return 'Your Wi-Fi is at the top right of your screen.';
  if (/Windows|CrOS/.test(userAgent)) return 'Your Wi-Fi is at the bottom right of your screen.';
  return 'Your Wi-Fi is in your system menu.';
}
