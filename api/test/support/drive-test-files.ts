import { ZipFile } from 'yazl';

/** A real `.zip` of these entries. */
export async function zipOf(entries: Record<string, string | Buffer>): Promise<Buffer> {
  const zip = new ZipFile();
  for (const [path, content] of Object.entries(entries)) zip.addBuffer(Buffer.from(content), path);
  zip.end();
  const chunks: Buffer[] = [];
  for await (const chunk of zip.outputStream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

const OFFICE_PARTS = {
  docx: [
    'word/document.xml',
    (text: string) => `<w:document><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:document>`,
  ],
  pptx: [
    'ppt/slides/slide1.xml',
    (text: string) => `<p:sld><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:sld>`,
  ],
  xlsx: ['xl/sharedStrings.xml', (text: string) => `<sst><si><t>${text}</t></si></sst>`],
  odt: ['content.xml', (text: string) => `<office:body><text:p>${text}</text:p></office:body>`],
  ods: ['content.xml', (text: string) => `<office:body><text:p>${text}</text:p></office:body>`],
  odp: ['content.xml', (text: string) => `<office:body><text:p>${text}</text:p></office:body>`],
} as const;

export type OfficeExtension = keyof typeof OFFICE_PARTS;

export async function officeFile(extension: OfficeExtension, text: string, name = 'document') {
  const [path, xml] = OFFICE_PARTS[extension];
  const bytes = await zipOf({ [path]: xml(text) });
  return new File([new Uint8Array(bytes)], `${name}.${extension}`, {
    type: 'application/octet-stream',
  });
}

/** A one-page PDF saying `text`. */
export function pdfFile(name: string, text: string): File {
  const stream = `BT /F1 12 Tf 20 100 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = body.length;
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = body.length;
  const entries = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`);
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${entries.join('')}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new File([body], name, { type: 'application/pdf' });
}

/** A silent WAV lasting `seconds`. */
export function wavFile(name: string, seconds: number): File {
  const rate = 8000;
  const data = Buffer.alloc(rate * seconds);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate, 28);
  header.writeUInt16LE(1, 32);
  header.writeUInt16LE(8, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return new File([new Uint8Array(Buffer.concat([header, data]))], name, { type: 'audio/wav' });
}
