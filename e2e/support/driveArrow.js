/**
 * Puts a stand-in Drive arrow right after Download in the editor toolbar. Signing in to Drive is not possible in a
 * test, so this is a button with the real DriveSaveMenu class, found in the loaded sheets so that its own
 * `.arrow.arrow.arrow.arrow` rules take part in the cascade, and the hook the toolbar's styles use (`data-drive-arrow`).
 */
export async function addDriveArrow(page) {
  await page.evaluate(() => {
    const download = [...document.querySelector('[data-editor-toolbar]').children].find((el) => /(^| )_download_/.test(el.className));
    const arrowClass = [...document.styleSheets].flatMap((sheet) => { try { return [...sheet.cssRules]; } catch { return []; } })
      .map((rule) => rule.selectorText?.match(/^\.(_arrow_[\w-]+)\.\1\.\1\.\1$/)?.[1]).find(Boolean);
    if (!arrowClass) throw new Error('DriveSaveMenu arrow class not found in the page sheets');
    const arrow = document.createElement('button');
    arrow.type = 'button';
    arrow.className = arrowClass;
    arrow.setAttribute('data-drive-arrow', '');
    arrow.setAttribute('aria-label', 'Save to Google Drive');
    download.after(arrow);
  });
}
