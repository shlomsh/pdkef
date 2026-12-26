/**
 * Where a person turns their own connection off. A page cannot do it for them, so pressing the
 * switch in the Redact story says where theirs is (RedactStory.astro), on a line of its own.
 * `mouse` is the page's own test for which switch it draws: Wi-Fi for a mouse, airplane mode for a finger.
 */
export function offlineHint({ userAgent, maxTouchPoints }: { userAgent: string; maxTouchPoints: number }, mouse: boolean): string {
  return `This one's yours to flip.\n${place(userAgent, maxTouchPoints, mouse ? 'Your Wi-Fi' : 'Airplane mode')}`;
}

function place(userAgent: string, maxTouchPoints: number, name: string): string {
  const mac = userAgent.includes('Macintosh');
  // An iPad calls itself a Mac, and only its touch screen tells them apart.
  if (/iPhone|iPad|iPod/.test(userAgent) || (mac && maxTouchPoints > 1)) return `${name} is in your Control Center.`;
  if (userAgent.includes('Android')) return 'Swipe down from the top of your screen.';
  if (mac) return `${name} is at the top right of your screen.`;
  if (/Windows|CrOS/.test(userAgent)) return `${name} is at the bottom right of your screen.`;
  return `${name} is in your system menu.`;
}
