import React from 'react';
import { SettingsModal } from './SettingsModal';
import { Book } from '../types/book';

interface ImportExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  books: Book[];
  onImportBooks: (imported: Book[], options?: { replaceAll?: boolean }) => void;
  showToast: (msg: string) => void;
}

export const ImportExportModal: React.FC<ImportExportModalProps> = ({
  isOpen,
  onClose,
  books,
  onImportBooks,
  showToast,
}) => {
  return (
    <SettingsModal
      isOpen={isOpen}
      onClose={onClose}
      books={books}
      onImportBooks={onImportBooks}
      theme="dark"
      onThemeChange={() => {}}
      showToast={showToast}
    />
  );
};
