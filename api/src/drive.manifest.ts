import type { AppManifestDeclaration } from '@ismou-workspace/contracts';
import { driveItemType } from '@ismou-workspace/drive-contracts';

export const driveManifest: AppManifestDeclaration = {
  id: 'drive',
  name: 'Drive',
  description: 'Store, organize and share your files.',
  // The account (its menu), the directory (whom to share with), and every item permission:
  // the web client reaches items, the drive's own included, through the core.
  tint: 'butter',
  goKey: 'd',
  settings: { scopes: ['account'], place: 'apps' },
  search: '/search',
  commands: [
    { id: 'new-folder', icon: 'folder-plus', path: '/my-drive?new=folder' },
    { id: 'upload', icon: 'upload-simple', path: '/my-drive?new=upload' },
    { id: 'new-document', icon: 'file-text', path: '/my-drive?new=document' },
    { id: 'new-spreadsheet', icon: 'table', path: '/my-drive?new=spreadsheet' },
  ],
  messages: {
    en: {
      commands: {
        'new-folder': { label: 'New folder', keywords: ['create', 'directory'] },
        upload: { label: 'Upload files', keywords: ['add', 'import', 'photos'] },
        'new-document': { label: 'New document', keywords: ['text', 'write'] },
        'new-spreadsheet': { label: 'New spreadsheet', keywords: ['sheet', 'table'] },
      },
    },
    fr: {
      commands: {
        'new-folder': { label: 'Nouveau dossier', keywords: ['créer', 'répertoire'] },
        upload: { label: 'Importer des fichiers', keywords: ['ajouter', 'envoyer', 'photos'] },
        'new-document': { label: 'Nouveau document', keywords: ['texte', 'écrire'] },
        'new-spreadsheet': {
          label: 'Nouvelle feuille de calcul',
          keywords: ['tableur', 'tableau'],
        },
      },
    },
  },
  permissions: [
    'account:read',
    'directory:read',
    'drive.item:read',
    'drive.item:write',
    'drive.item:share',
  ],
  types: [driveItemType],
};
