import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { ada, createDriveTest, namesOf, textFile } from './support/drive-test-app';
import { officeFile, pdfFile, wavFile } from './support/drive-test-files';

const found = async (test: ReturnType<typeof createDriveTest>, search: string) =>
  namesOf(await test.list(ada, { search }));

describe('searching the text of files', () => {
  it.each(['docx', 'pptx', 'xlsx', 'odt', 'ods', 'odp'] as const)('reads a .%s', async (kind) => {
    const test = createDriveTest();
    await test.uploadFile(ada, await officeFile(kind, 'The quarterly&amp;budget, résumé'));
    await test.indexed();

    expect(await found(test, 'budg resume')).toEqual([`document.${kind}`]);
    expect(await found(test, 'absent')).toEqual([]);
  });

  it('reads a PDF and a plain text', async () => {
    const test = createDriveTest();
    await test.uploadFile(ada, pdfFile('scan.pdf', 'Invoice for the roof'));
    await test.uploadFile(ada, textFile('list.txt', 'bring the invoice'));
    await test.indexed();

    expect(await found(test, 'invoice')).toEqual(['list.txt', 'scan.pdf']);
    expect(await found(test, 'roof')).toEqual(['scan.pdf']);
  });

  it('lists a name before a text, and follows a rename, new content and a deletion', async () => {
    const test = createDriveTest();
    const report = await test.uploadFile(ada, textFile('a.txt', 'the garden'));
    await test.uploadFile(ada, textFile('garden.txt'));
    await test.indexed();
    expect(await found(test, 'garden')).toEqual(['garden.txt', 'a.txt']);

    await test.rename(ada, report.id, 'plan.txt');
    expect(await found(test, 'plan garden')).toEqual(['plan.txt']);

    await test.replaceContent(ada, report.id, textFile('plan.txt', 'the kitchen'));
    await test.indexed();
    expect(await found(test, 'garden')).toEqual(['garden.txt']);
    expect(await found(test, 'kitchen')).toEqual(['plan.txt']);

    await test.remove(ada, report.id);
    expect(await found(test, 'kitchen')).toEqual([]);
  });

  it('takes a broken document and one swelling as it unzips as files without text', async () => {
    const test = createDriveTest();
    await test.uploadFile(ada, new File(['not a zip'], 'broken.docx'));
    await test.uploadFile(ada, await officeFile('docx', 'word '.repeat(5 * 1024 * 1024), 'bomb'));
    await test.uploadFile(ada, textFile('after.txt', 'still read'));
    await test.indexed();

    expect(await found(test, 'still')).toEqual(['after.txt']);
    expect(await found(test, 'word')).toEqual([]);
  });

  it('says nothing of a trashed file', async () => {
    const test = createDriveTest();
    const file = await test.uploadFile(ada, textFile('a.txt', 'secret'));
    await test.indexed();
    await test.trash(ada, file.id);

    expect(await found(test, 'secret')).toEqual([]);
  });
});

describe('the sizes and durations of media', () => {
  it('turns a picture upright, and times a sound', async () => {
    const test = createDriveTest();
    const rotated = await sharp({
      create: { width: 40, height: 20, channels: 3, background: '#000' },
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const photo = await test.uploadFile(
      ada,
      new File([new Uint8Array(rotated)], 'p.jpg', { type: 'image/jpeg' }),
    );
    const sound = await test.uploadFile(ada, wavFile('s.wav', 3));
    await test.indexed();

    const data = async (id: string) =>
      (await test.json<{ data: unknown }>(test.read(ada, id))).data;
    expect(await data(photo.id)).toMatchObject({ width: 20, height: 40, durationMs: null });
    expect(await data(sound.id)).toMatchObject({ width: null, durationMs: 3000 });
  });
});
