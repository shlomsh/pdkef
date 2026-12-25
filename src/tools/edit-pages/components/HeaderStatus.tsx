import type { ComponentProps } from 'preact';
import HistoryButtons from '#shell/HistoryButtons.tsx';
import PhoneFinish from '#shell/pageWorkspace/PhoneFinish.tsx';
import { workspaceStyles } from '#shell/pageWorkspace/PageWorkspace.tsx';
import { englishEditPagesMessages as t } from '../messages.ts';

interface HeaderStatusProps {
  finish: Omit<ComponentProps<typeof PhoneFinish>, 'labels'>;
  history: Omit<ComponentProps<typeof HistoryButtons>, 'labels'>;
}

/** The header's end: Download below 1024px, Undo and Redo from there (a phone has them in its tool row). */
export default function HeaderStatus({ finish, history }: HeaderStatusProps) {
  return (
    <>
      <div class={workspaceStyles['phone-download']}>
        <PhoneFinish
          {...finish}
          labels={{ download: t.downloadShort, ready: t.readyAnnouncement, closeStrip: t.closeStrip, handoffFailed: t.handoffFailed, nothing: t.allSkipped }}
        />
      </div>
      <div class={workspaceStyles['header-history']}>
        <HistoryButtons {...history} labels={t} />
      </div>
    </>
  );
}
