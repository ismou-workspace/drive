# Drive

The drive app provides `drive.item` (`@ismou-workspace/drive-contracts`): files and folders, a folder being the parent of its items (same type). It stores no share: what the account reaches beyond its own drive comes through the core like any entity. Its web client reaches every item, the drive's own included, through the relay; its own routes (`DRIVE_API_PATHS`) are preferences and archives.

## Data

- **Permissions**: `read`, `write` (every change: creating, renaming, moving, copying, trashing, restoring, deleting) and `share`, which builds on `write`: readers don't reshare, and a writer level stops short of sharing.
- **Ownership**: an item belongs to the owner of its root; uploading into a folder shared with you adds to the owner's drive (`createdBy` keeps the uploader). Items move only between folders of their owner (an update with `?parent=`; the body `{ "root": true }` moves to the top, the owner only).
- **Materialized paths**: each item keeps the ids from its root down to itself (`/<root>/<folder>/<id>/`). Checking that an item lies `within` a shared folder is a prefix test; subtrees (moving or deleting a folder) are a range of the path index (`path >= P and path < P'`, `P'` swapping the trailing `/` of `P` for `0`); moving rewrites the subtree's paths in one `UPDATE`. Its `ancestors` come from the path, one query.
- **Families**: `driveItemFamily` sorts files (folder, photo, video, audio, document, spreadsheet, presentation, pdf, archive, code, other), for the server, the bridges and the web client. Each item stores its own, so lists filter by it.
- **A folder** tells its `size` (everything below it), what lies directly in it (`contents`) and three files for its picture (`covers`, those with a picture first), in two queries for a whole list. A live folder counts what is live; one in the trash, what is in the trash.
- **Files** are private files of the core storage. A JSON `create` makes a folder (`ifExists: "reuse"` merges dropped folders); a multipart one uploads a file (the `file` part).
- **Pictures**: a private thumbnail (`normalizeImage`) for PNG, JPEG and WebP pictures, and for videos their first key frame, taken by ffmpeg (video containers only, scaled down, one video at a time; `drive-thumbnail.service.ts`; none when the core runs Drive: its sandbox runs no process). `thumbnailVersion` changes with each picture.
- **Indexing** (`modules/indexing/`): after an upload or new content, one worker reads files one at a time, the latest first: pixels once upright, durations (`music-metadata`), and the words of text, office documents and PDFs (200,000 characters at most), kept in an FTS5 table. The upload never waits. A file it can't read is marked read, and not tried again until its bytes change.

## Lists

`folder=<id>` (its children; not `parent`, which the core keeps for creations and moves), `files=true` (every live file in reach), `search`, `trashed=true`, or nothing: the top of what is reachable, the owner's top items, or the shared item itself `within` a share. A folder out of a call's reach lists nothing (a list goes to every share of the account). Through a share, the trash lists what the acting account trashed there.

`families` narrows `files` and `search`. `files` sorts by `updated` (latest first, `before` paging by instant; a page never ends between files changed at the same instant, so it may hold a few more than `limit`), `name` or `size`. A search answers the names starting with the words, then the names holding them, then the files whose text holds them.

## Operations

- `content`: the bytes, from the trash too, `?version=<n>` those of an earlier version. Pictures, videos, sounds and PDFs inline, anything else an attachment of no particular type; `Range` answered with `206`. The core relays it under `nosniff` and a sandboxing `Content-Security-Policy` (PDFs excepted: browsers refuse to run their viewer sandboxed).
- `thumbnail`, `ancestors` (breadcrumbs, stopping at the shared folder), `trash`, `restore`, `copy` (within the same owner's drive, at most `MAX_COPIED_ITEMS` items; current bytes only). Copying elsewhere is the client's: it creates the copy at the target, file by file.
- `replace-content` (`PUT` multipart `file` → `{ version }`), `versions`, `restore-version`.

## Versions

A new content keeps the bytes before it, the last `DRIVE_KEPT_VERSIONS` for `DRIVE_VERSION_DAYS` days. An editor saves often: when the current version was made less than an hour ago by the same account through the same app, a save takes its place; a save through Drive itself is always kept. Bringing a version back is a new version with the old bytes.

## Trash

The trash keeps what a folder held, for the owner's `trashDays` (30, or 7) from the day it got there; what was trashed before its folder keeps its own date. A daily job (`modules/trash/`) deletes what is past its date, with its files and versions, and the versions past theirs, and tells each account in its activity (`drive:trash-expired`). The core's "empty all trash" does the same at once. Going from 30 to 7 days is refused while entries are older than 7.

## Tools

`create_folder`, `gather`, `place`, `rename`, `copy`, `upload`, `trash`, `restore`, `delete` (`drive-item-tools.ts`), each answering what takes it back when something can. `gather` and `place` are one transaction: all the moves or none. A tool without a target of its own never runs through a share.

## Settings, usage, export

The settings page (scope `account`, `drive.settings.ts`): where new files are saved, how long the trash keeps, and what opens documents, spreadsheets and PDFs. The core lists the apps (field kind `app`); the drive asks it nothing. The web client reads them at `DRIVE_API_PATHS.preferences`, told of changes by the `preferences` topic. Usage counts files, versions and pictures, live and trashed apart; the export is the tree of the account's own files, current versions, names a file system takes.

## Archives

`POST DRIVE_API_PATHS.archives` reads the items through the core as the account, so any source and any share will do (at most `ARCHIVE_LIMITS`), and answers a ticket of five minutes; its `GET` streams one `.zip`, one file at a time. A file failing half-way breaks the download. A provider answering `415` to `content` has no file to give: it is named in `_missing.txt`. `archive-entries` lists what a `.zip` holds.

## Other apps

Apps handle files by kind (`driveItemKind`: document, spreadsheet, presentation, pdf, markdown, diagram, from the name's extension first, the content type otherwise; `form` is only created): they support kinds (`kinds` of their manifest: an icon, and maybe a blank template) and handle the type's actions (`open`, a page; `preview`, a server) for some of them; the drive knows none of them. Items carry no `url`.

**Previews**: after an upload or a `replace-content` of a file of a known kind (pictures the drive reads itself aside), the drive asks the core, as itself and in the background, to run `preview` on it. A picture answered becomes the file's thumbnail, unless the file got a newer version meanwhile; a 404 or a failure leaves the thumbnail it had (`drive-preview.service.ts`).

## Live updates

The provider routes report what the core writes. The drive reports the rest with `platform.changes`: a picture drawn or read in the background, a copy `created` where it lands, each item moved by a tool, and each item below a folder trashed, restored or deleted, for whoever holds a share on one of them alone. Preferences are the `preferences` topic (see the SDK's [Live updates](https://github.com/ismou-workspace/sdk/blob/main/docs/architecture/live-updates.md)).

## Web client

It assembles the platform's pages and components (`web/src/features/`), and reaches every item through the relay; only preferences and archives come from its own server.

### Places and addresses

`app.paths.ts`: Recent (`/`), My Drive, Shared, Trash, a folder (`/folders/<provider>/<owner>/<folder>`, `?via=` for a shared one) and the search (`/search?q=`). The query keeps what is shown: `family` (a facet of the search), `open` (the file in the viewer, its `entityKey`), `only`, `view`, `sort`, `source` and `new` (a command of the bar). The last view and order are also kept by the browser.

- **Recent** is every live file in reach, latest first and grouped by period; sorted by name or size it is one answer of `DRIVE_LIST_LIMIT`. Several sources are cut where the answer of one of them ends (`cutoffOf`), so nothing older shows above what was read.
- **My Drive** and a **folder** show folders first. Things of a source other than the drive carry its mark, once there are several sources. A source that doesn't answer is named above the page; the rest shows.

### Opening

Everything is a link: Ctrl and middle click open a new tab. A folder opens its page. Photos, videos and sounds open in the viewer. Documents, spreadsheets and PDFs follow the preference `openWith` (`features/views/use-opener.ts`); without one, the first app that handles the kind opens a document or a spreadsheet, the viewer a PDF. The handlers come from the core (`useEntityHandlers`).

The viewer (`features/viewer/`) is kept in the address, so Back closes it. It draws pictures, sounds, PDFs, the first megabyte of text and code, the list of a `.zip`, the first page of a document with "Open in" its app, and says when a file can't be previewed, opened or is gone.

### Choosing, menus, dragging, keys

A round check, `x` or Space, Shift for a range, Ctrl A, a marquee, a long press on a phone. The bar then becomes the selection's; an action shows when every chosen thing allows it (`features/items/use-abilities.ts`: the provider's operations, the account's permissions on the item, and the app's). A thing's menu keeps one order (`features/views/use-item-menu.tsx`). While one is carried (not on a phone), the bar holds the places it may go: My Drive, the folders above, the folders used last, the trash; folder cards, rows and the steps of the path take drops too. Files of the computer drop anywhere on a page that takes new things. `?` lists the keys.

### Changes

Every change is said with its Undo (`useUndoable`), except deleting for good, emptying the trash and leaving a share, which ask. Restoring from a folder still in the trash offers that folder first.

- **Uploads** go three at a time, `MAX_STORED_FILE_BYTES` each; a dropped folder is made again with its folders. A pill above the bar tells their progress; leaving the page asks while any goes up.
- **New things**: a folder, or a kind an app has a template of (`useEntityKinds`, `fetchKindTemplate`), named first; a taken name gets a number. It then opens.
- **Moving and copying** within one source and owner is the provider's (`update`, `copy`). Across, the client copies file by file (`copyAcrossSources`, 1,000 things at most); a move reads the copy back before putting the original in the trash, after saying what is lost. A short copy deletes nothing.
- **Downloading** one file is its `content`; several, or a folder, an archive.

### Artemis and the bar

Each page tells the bar what it shows and what is chosen (`usePageContext`). The page actions `open_folder`, `show_search` and `select_items` only change what is shown; changes go through the type's operations and tools. The manifest's commands arrive as `/my-drive?new=folder|upload|document|spreadsheet`.
