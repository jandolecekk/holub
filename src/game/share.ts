/** Hands a line of text, a link and a picture to the device. Falls back to the clipboard. Nothing is sent by us. */
export type Shared = 'shared' | 'copied' | 'failed';

export async function share(text: string, url: string, picture: Blob | null = null): Promise<Shared> {
  const files = picture ? [new File([picture], 'vecerni-vrkot.png', { type: picture.type })] : [];
  try {
    if (files.length && navigator.canShare?.({ files })) { await navigator.share({ text: `${text} ${url}`, files }); return 'shared'; }
    if (navigator.share) { await navigator.share({ text, url }); return 'shared'; }
  } catch (error) {
    // Closing the sheet is an answer, not a failure.
    if ((error as DOMException).name === 'AbortError') return 'shared';
  }
  try { await navigator.clipboard.writeText(`${text} ${url}`); return 'copied'; } catch { return 'failed'; }
}

export function download(picture: Blob, name: string) {
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(picture), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
