import { Drop, type PickedFile, toPickedFile } from '@ismou-workspace/ui';
import { type ReactNode, useState } from 'react';

/** A zone inside a dialog that takes dropped files; its button, given as children, picks them. */
export function FileZone({
  where,
  onFiles,
  children,
}: {
  where: string;
  onFiles: (files: PickedFile[]) => void;
  children: ReactNode;
}) {
  const [aimed, setAimed] = useState(false);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the button inside does the same.
    <div
      onDragOver={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setAimed(true);
      }}
      onDragLeave={() => setAimed(false)}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setAimed(false);
        const files = [...event.dataTransfer.files];
        if (files.length > 0) onFiles(files.map(toPickedFile));
      }}
    >
      <Drop where={where} aimed={aimed}>
        {children}
      </Drop>
    </div>
  );
}
