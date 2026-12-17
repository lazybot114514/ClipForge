import React from 'react';
import {
  AIIntegrationModal,
  CommandPalette,
  ExportModal,
  PathModal,
  ProjectModal,
  ShortcutModal,
  StorageModal,
} from './Modals.jsx';

const DIALOGS = {
  export: ExportModal,
  storage: StorageModal,
  'ai-connect': AIIntegrationModal,
  command: CommandPalette,
  create: ProjectModal,
  shortcuts: ShortcutModal,
  link: PathModal,
};

export default function ModalSwitch({ activeModal, onClose }) {
  const Dialog = DIALOGS[activeModal];
  return Dialog ? <Dialog onClose={onClose} /> : null;
}
