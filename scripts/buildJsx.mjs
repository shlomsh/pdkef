// The build compiles JSX with Vite's own compiler (oxc) instead of Babel. @astrojs/preact always turns
// @preact/preset-vite's Babel pass on, and that pass parsed every source file twice per build, a third of
// `astro build` (2026-12-25: 27s with it, 17s without, every shipped file the same bytes). Dev keeps Babel,
// which names hooks for the devtools there.
export const buildJsx = {
  name: 'pdkef:build-jsx',
  apply: 'build',
  enforce: 'pre',
  config: () => ({ oxc: { jsx: { runtime: 'automatic', importSource: 'preact', development: false } } }),
  configResolved(config) {
    const babel = config.plugins.find((plugin) => plugin.name === 'vite:preact-jsx');
    if (babel) delete babel.transform; // resolved once per environment, so it may already be gone
  },
};
