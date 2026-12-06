const ACCEPTED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_SOURCE_BYTES = 5 * 1024 * 1024;
const MAX_DATA_URL_LENGTH = 900_000;

export type SchoolImageKind = 'logo' | 'campus';

export async function compressSchoolImage(file: File, kind: SchoolImageKind): Promise<string> {
  if (!ACCEPTED_IMAGE_TYPES.has(file.type)) {
    throw new Error('Choose a PNG, JPEG, or WebP image.');
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new Error('Image files must be 5 MB or smaller.');
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('The selected file could not be decoded as an image.');
  }

  const maxWidth = kind === 'logo' ? 256 : 1280;
  const maxHeight = kind === 'logo' ? 256 : 720;
  const scale = Math.min(1, maxWidth / bitmap.width, maxHeight / bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));

  try {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image processing is unavailable in this browser.');
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }

  let blob = await canvasToBlob(canvas, 'image/webp');
  if (blob.type !== 'image/webp') {
    blob = await canvasToBlob(canvas, 'image/jpeg');
  }
  if (blob.type !== 'image/webp' && blob.type !== 'image/jpeg') {
    throw new Error('This browser could not encode the image as WebP or JPEG.');
  }

  const dataUrl = await readAsDataUrl(blob);
  if (dataUrl.length > MAX_DATA_URL_LENGTH) {
    throw new Error('The compressed image is still too large. Choose a smaller image.');
  }
  return dataUrl;
}

function canvasToBlob(canvas: HTMLCanvasElement, type: 'image/webp' | 'image/jpeg'): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => blob ? resolve(blob) : reject(new Error('Image compression failed.')),
      type,
      0.82
    );
  });
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('The compressed image could not be read.'));
    };
    reader.onerror = () => reject(new Error('The compressed image could not be read.'));
    reader.readAsDataURL(blob);
  });
}
