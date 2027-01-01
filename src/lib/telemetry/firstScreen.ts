/** Which of the two first screens the page shows while they are compared (src/site-lib/firstScreenTest.ts), as a field to spread; nothing on any other page. */
export const firstScreen = (root = document.documentElement): { first_screen?: string } => {
  const shown = root.getAttribute('data-first-screen');
  return shown ? { first_screen: shown } : {};
};
