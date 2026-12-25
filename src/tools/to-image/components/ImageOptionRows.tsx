import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { reportEdit } from '#lib/telemetry/productAnalytics.ts';
import OptionRow, { type Option } from '#shell/pageWorkspace/OptionRow.tsx';
import type { ImageFormat, ImageLayout, LoweredTallImage } from '../lib/toImageOutput.ts';
import type { ToImageMessages } from '../messages';
import { formatMessage } from '#lib/text/formatMessage.ts';
import pdfToolStyles from '#shell/PdfTool.module.css';

interface Settings {
  format: ImageFormat;
  scale: number;
  layout: ImageLayout;
  /** How many pages go into the images. */
  pages: number;
  /** What one tall image comes out at when it cannot keep the quality asked. */
  lowered: LoweredTallImage | null;
  setFormat: (value: ImageFormat) => void;
  setScale: (value: number) => void;
  setLayout: (value: ImageLayout) => void;
}

/** The three setting rows (format, quality, layout); a changed setting is recorded once. */
export function imageOptionRows(t: ToImageMessages, { format, scale, layout, pages, lowered, setFormat, setScale, setLayout }: Settings) {
  const changeSetting = <T,>(current: T, next: T, set: (value: T) => void) => {
    if (next === current) return;
    set(next);
    recordAction('change_setting');
    reportEdit('pdf-to-image');
  };
  const formatRow = (id: string, compact = false) => (
    <OptionRow
      id={id}
      label={t.formatLabel}
      showLabel={!compact}
      options={[
        { value: 'image/png', label: 'PNG', hint: t.formatPngHint },
        { value: 'image/jpeg', label: 'JPG', hint: t.formatJpgHint },
      ] as Option<ImageFormat>[]}
      value={format}
      onChange={(next) => changeSetting(format, next, setFormat)}
      dir={t.dir}
      compact={compact}
    />
  );
  const qualities = [
    { value: 1, label: t.qualityStandard, hint: t.qualityStandardHint },
    { value: 2, label: t.qualityHigh, hint: t.qualityHighHint },
    { value: 3, label: t.qualityMaximum, hint: t.qualityMaximumHint },
  ];
  const qualityRow = (id: string) => (
    <OptionRow
      id={id}
      label={t.qualityLabel}
      options={qualities}
      value={scale}
      onChange={(next) => changeSetting(scale, next, setScale)}
      dir={t.dir}
    />
  );
  const layoutRow = (id: string) => (
    <>
      <OptionRow
        id={id}
        label={t.layoutLabel}
        options={[
          { value: 'separate', label: t.layoutSeparate, hint: t.layoutSeparateHint },
          { value: 'concatenated', label: t.layoutCombined, hint: t.layoutCombinedHint },
        ] as Option<ImageLayout>[]}
        value={layout}
        onChange={(next) => changeSetting(layout, next, setLayout)}
        dir={t.dir}
      />
      {/* The region is there before its words, so a screen reader hears them arrive. */}
      <div role="status" class={pdfToolStyles['live-line']}>
        {lowered && (
          <p class={pdfToolStyles['hint-message']} data-tall-image-lowered>
            {formatMessage(t.tallImageLowered, { quality: qualities.find((q) => q.value === scale)?.label ?? '', count: pages, dpi: lowered.dpi })}
            {lowered.separateKeeps && ` ${t.separateKeepsQuality}`}
          </p>
        )}
      </div>
    </>
  );
  return { formatRow, qualityRow, layoutRow };
}
