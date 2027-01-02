import { useEffect, useId, useState } from 'react';
import { Button, DIALOG_PANEL_CLASS, DIALOG_TRANSITION_CLASS, DialogShell, cx } from '@/components/feedback';

export interface RevertCodeFilesDialogProps {
  open: boolean;
  files: string[];
  busy?: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (selectedFiles: string[]) => void;
}

export function RevertCodeFilesDialog({
  open,
  files,
  busy = false,
  onOpenChange,
  onConfirm,
}: RevertCodeFilesDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const [selected, setSelected] = useState<string[]>([]);

  useEffect(() => {
    if (open) setSelected([]);
  }, [open, files]);

  const toggleFile = (path: string) => {
    setSelected((current) => (current.includes(path) ? current.filter((entry) => entry !== path) : [...current, path]));
  };

  const close = () => {
    if (busy) return;
    onOpenChange(false);
  };

  return (
    <DialogShell
      open={open}
      onOpenChange={(next) => {
        if (busy && !next) return;
        onOpenChange(next);
      }}
      dialogLayer
      labelledBy={titleId}
      describedBy={descriptionId}
      className={cx(
        DIALOG_PANEL_CLASS,
        DIALOG_TRANSITION_CLASS,
        'fixed pixel-center z-dialog flex w-[440px] max-w-[calc(100vw-3rem)] flex-col p-5',
      )}
    >
      <div data-testid="revert-code-files-dialog">
        <h2 id={titleId} className="text-title-small font-semibold">
          Revert code changes
        </h2>
        <p id={descriptionId} className="mt-2 text-body-medium text-muted [overflow-wrap:anywhere]">
          Files changed by the conversation after this message can be reverted. Select the files to revert.
        </p>
        <ul data-testid="revert-code-files-list" className="mt-3 flex max-h-64 flex-col gap-1 overflow-y-auto">
          {files.map((path) => (
            <li key={path}>
              <label className="flex cursor-pointer items-center gap-2 rounded-medium px-1 py-1 text-body-ui leading-body-ui text-default hover:bg-control-transparent-hover">
                <input
                  type="checkbox"
                  data-testid="revert-code-file-checkbox"
                  value={path}
                  checked={selected.includes(path)}
                  disabled={busy}
                  onChange={() => toggleFile(path)}
                  className="size-4 shrink-0"
                />
                <span className="min-w-0 break-all">{path}</span>
              </label>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex flex-wrap justify-end gap-3">
          <Button
            variant="default"
            size="medium"
            data-testid="revert-code-files-cancel"
            disabled={busy}
            onClick={close}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            size="medium"
            data-testid="revert-code-files-confirm"
            disabled={busy || selected.length === 0}
            onClick={() => onConfirm(selected)}
          >
            Revert selected files
          </Button>
        </div>
      </div>
    </DialogShell>
  );
}

export default RevertCodeFilesDialog;
