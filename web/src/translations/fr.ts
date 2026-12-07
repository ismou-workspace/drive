import type { Translation } from '@ismou-workspace/translations';
import type { DriveMessages, ItemsSubject } from './en';

const quoted = (name: string) => `« ${name} »`;
// French counts 0 and 1 in the singular.
const items = (count: number) => (count < 2 ? `${count} élément` : `${count} éléments`);
const files = (count: number) => (count < 2 ? `${count} fichier` : `${count} fichiers`);
const folders = (count: number) => (count < 2 ? `${count} dossier` : `${count} dossiers`);
const subject = ({ count, name }: ItemsSubject) => (count === 1 ? quoted(name) : items(count));
/** Agrees a past participle with its subject: « placé », « placés ». */
const agreed = ({ count }: ItemsSubject, participle: string) =>
  count === 1 ? participle : `${participle}s`;

export const fr: Translation<DriveMessages> = {
  drive: {
    appName: 'Drive',
    myDrive: 'Mon Drive',
    shared: 'Partagés avec moi',
    trash: 'Corbeille',
    folderPath: 'Chemin du dossier',
    backToMyDrive: 'Retour à Mon Drive',
  },
  navigation: {
    label: 'Drive',
    readOnly: 'Accès en lecture seule',
    unavailable: 'Injoignable pour l’instant',
    showFolders: (folder) => `Afficher les dossiers de ${folder}`,
    hideFolders: (folder) => `Masquer les dossiers de ${folder}`,
    showShared: 'Afficher les dossiers partagés avec vous',
    hideShared: 'Masquer les dossiers partagés avec vous',
    dropToUpload: (folder) => `Déposez pour importer dans ${folder}`,
  },
  pages: {
    addHint:
      'Déposez des fichiers ou des dossiers n’importe où dans cette fenêtre, ou utilisez Nouveau pour en ajouter.',
    nothingYet: 'Rien pour l’instant.',
    home: {
      emptyTitle: 'Aucun Drive pour l’instant',
      emptyDescription: 'Aucune application ne stocke encore de fichiers pour vous.',
    },
    myDrive: {
      emptyTitle: 'Votre Drive est vide',
    },
    folder: {
      emptyTitle: 'Ce dossier est vide',
      goneTitle: 'Ce dossier n’est plus là',
      goneDescription: 'Il a peut-être été supprimé, ou déplacé hors de votre portée.',
    },
    shared: {
      emptyTitle: 'Rien n’a encore été partagé avec vous',
      emptyDescription:
        'Les fichiers et dossiers que d’autres partagent avec vous apparaissent ici.',
    },
    trash: {
      emptyTitle: 'La corbeille est vide',
      emptyDescription:
        'Ce que vous placez dans la corbeille y reste jusqu’à ce que vous le restauriez ou le supprimiez définitivement.',
    },
    search: {
      title: 'Résultats de recherche',
      description: (count, search) =>
        `${count < 2 ? `${count} résultat` : `${count} résultats`} pour ${quoted(search)}`,
      emptyTitle: 'Aucun résultat',
      emptyDescription: (search) =>
        `Aucun fichier ni dossier accessible ne correspond à ${quoted(search)}.`,
      clear: 'Effacer la recherche',
    },
  },
  browser: {
    layout: 'Affichage',
    list: 'Liste',
    cards: 'Grille',
    new: 'Nouveau',
    addTo: (place) => `Ajouter à ${place}`,
    loading: 'Chargement des éléments',
    folders: 'Dossiers',
    files: 'Fichiers',
    loadFailed: 'Impossible de charger ces éléments',
    selected: (count) => `${items(count)} ${count < 2 ? 'sélectionné' : 'sélectionnés'}`,
    selectionActions: 'Actions sur les éléments sélectionnés',
    select: (name) => `Sélectionner ${name}`,
    actionsFor: (selection) =>
      selection.count === 1
        ? `Actions pour ${selection.name}`
        : `Actions pour ${items(selection.count)}`,
    newFolder: 'Nouveau dossier',
    folder: 'Dossier',
    kindByApp: (kind, app) => `${kind} (${app})`,
    uploadFiles: 'Importer des fichiers',
    uploadFolder: 'Importer un dossier',
    paste: 'Coller',
  },
  labels: {
    types: {
      folder: 'Dossier',
      image: 'Image',
      video: 'Vidéo',
      audio: 'Audio',
      pdf: 'Document PDF',
      archive: 'Archive',
      spreadsheet: 'Feuille de calcul',
      presentation: 'Présentation',
      document: 'Document',
      code: 'Code',
      text: 'Texte',
      other: 'Fichier',
    },
    itemCount: items,
    sizes: {
      bytes: (count, value) => `${value} ${count < 2 ? 'octet' : 'octets'}`,
      kilobytes: (value) => `${value} Ko`,
      megabytes: (value) => `${value} Mo`,
      gigabytes: (value) => `${value} Go`,
    },
  },
  actions: {
    preview: 'Aperçu',
    openInTab: 'Ouvrir dans un nouvel onglet',
    openFolder: 'Ouvrir le dossier',
    cut: 'Couper',
    pasteInto: 'Coller dans ce dossier',
    whoHasAccess: 'Qui a accès',
    moveTo: 'Déplacer vers',
    moveToTrash: 'Placer dans la corbeille',
    restore: 'Restaurer',
    deleteForever: 'Supprimer définitivement',
    emptyTrash: 'Vider la corbeille',
    restoreMany: (count) => `Restaurer ${items(count)}`,
    deleteManyForever: (count) => `Supprimer définitivement ${items(count)}`,
    downloadFiles: (count) => `Télécharger ${files(count)}`,
    moveManyTo: (count) => `Déplacer ${items(count)} vers`,
    moveManyToTrash: (count) => `Placer ${items(count)} dans la corbeille`,
    restored: (selection) => `${subject(selection)} ${agreed(selection, 'restauré')}`,
    restoreFailed: (selection) => `Impossible de restaurer ${subject(selection)}`,
    trashed: (selection) => `${subject(selection)} ${agreed(selection, 'placé')} dans la corbeille`,
    trashFailed: (selection) => `Impossible de placer ${subject(selection)} dans la corbeille`,
    moved: (selection, folder) =>
      `${subject(selection)} ${agreed(selection, 'déplacé')} vers ${folder}`,
    moveFailed: (selection) => `Impossible de déplacer ${subject(selection)}`,
    copied: (selection) => `${subject(selection)} ${agreed(selection, 'copié')}`,
    copiedHint: 'Collez-les dans un dossier, avec Ctrl+V ou un clic droit.',
    copiedTo: (selection, folder) =>
      `${subject(selection)} ${agreed(selection, 'copié')} dans ${folder}`,
    copyFailed: (selection) => `Impossible de copier ${subject(selection)}`,
    copyTooLarge: (count) =>
      `Une copie vers un autre Drive est limitée à ${count} éléments : copiez ses dossiers un par un.`,
  },
  folderName: {
    newTitle: 'Nouveau dossier',
    newDescription:
      'Regroupez des fichiers dans un dossier, puis partagez tout le dossier en une fois.',
    renameFileTitle: 'Renommer le fichier',
    renameFolderTitle: 'Renommer le dossier',
    renameDescription: 'Toutes les personnes avec qui il est partagé voient le nouveau nom.',
    name: 'Nom',
    invalidName: 'Saisissez un nom de 255 caractères au plus, sans barre oblique.',
    createFailed: 'Impossible de créer le dossier',
    renameFileFailed: 'Impossible de renommer le fichier',
    renameFolderFailed: 'Impossible de renommer le dossier',
    create: 'Créer le dossier',
    newFileTitle: 'Nouveau fichier',
    newFileDescription: (kind, app) => `${kind} : un fichier vierge proposé par ${app}, créé ici.`,
    templateFailed: 'Impossible d’obtenir le fichier vierge',
    createFileFailed: 'Impossible de créer le fichier',
    createFile: 'Créer le fichier',
  },
  move: {
    title: (selection) => `Déplacer ${subject(selection)}`,
    description:
      'Choisissez un dossier du même Drive. Les éléments déplacés gardent leur propriétaire.',
    loadFailed: 'Impossible de charger ce dossier',
    loading: 'Chargement des dossiers',
    empty: 'Aucun dossier ici',
    failed: 'Impossible de déplacer',
    confirm: 'Déplacer ici',
  },
  delete: {
    title: (selection) => `Supprimer définitivement ${subject(selection)} ?`,
    withFolders:
      'Les dossiers sont supprimés avec tout leur contenu. Les personnes avec qui ils sont partagés perdent l’accès. Cette action est irréversible.',
    withoutFolders:
      'Les personnes avec qui ils sont partagés perdent l’accès. Cette action est irréversible.',
    failed: 'Impossible de supprimer',
  },
  emptyTrash: {
    title: 'Vider la corbeille ?',
    description:
      'Tout son contenu est supprimé définitivement, y compris ce que contiennent les dossiers. Cette action est irréversible.',
    failed: 'Impossible de vider la corbeille',
  },
  share: {
    title: (name) => `Partager ${quoted(name)}`,
    folderDescription:
      'Les personnes que vous ajoutez accèdent à tout le contenu du dossier, au niveau que vous choisissez.',
    fileDescription:
      'Les personnes que vous ajoutez accèdent au fichier, au niveau que vous choisissez.',
    inheritedNote:
      'Les personnes ayant accès à un dossier parent y accèdent aussi : elles sont listées sur ce dossier.',
  },
  details: {
    close: 'Fermer les détails',
    sharedWithYou: (type, access) => `${type} · Partagé avec vous · ${access}`,
    type: 'Type',
    size: 'Taille',
    location: 'Emplacement',
    owner: 'Propriétaire',
    addedBy: 'Ajouté par',
    created: 'Créé le',
    modified: 'Modifié le',
    anotherAccount: 'Un autre compte',
    goneTitle: 'Cet élément n’est plus là',
    goneDescription: 'Il a peut-être été déplacé hors de votre portée, ou supprimé.',
  },
  selection: {
    contents: (folderCount, fileCount) =>
      [folderCount > 0 && folders(folderCount), fileCount > 0 && files(fileCount)]
        .filter(Boolean)
        .join(', '),
    description: (summary) =>
      `${summary}. Faites un clic droit, ou utilisez la barre sous la liste, pour agir sur tous à la fois.`,
  },
  uploads: {
    uploading: (count) => `Importation de ${files(count)}`,
    failedCount: (count) =>
      count < 2 ? `${count} importation a échoué` : `${count} importations ont échoué`,
    done: 'Importations terminées',
    clearFinished: 'Effacer les importations terminées',
    retryHint: 'Déposez à nouveau les fichiers en échec pour réessayer.',
    queued: (folder) => `En attente · vers ${folder}`,
    progress: (percent, size, folder) => `${percent} sur ${size} · vers ${folder}`,
    uploaded: (size, folder) => `${size} · dans ${folder}`,
    failed: 'L’importation a échoué.',
    tooLarge: (megabytes) => `Les fichiers sont limités à ${megabytes} Mo.`,
    uploadFailed: (name) => `Impossible d’importer ${quoted(name)}`,
    details: 'Détails',
    progressOf: (name) => `Importation de ${name}`,
  },
  search: {
    placeholder: 'Rechercher dans Drive',
    recent: 'Fichiers récents',
    kinds: {
      folders: 'Dossiers',
      documents: 'Documents',
      media: 'Photos et vidéos',
      other: 'Autres fichiers',
    },
  },
};
