export function textureDimensions(width, height, limit) {
  if (![width, height, limit].every((value) => Number.isInteger(value) && value > 0)) {
    throw new RangeError('Invalid texture dimensions');
  }
  const scale = Math.min(1, limit / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function latestTask() {
  let revision = 0;
  return async (load, commit, report) => {
    const current = ++revision;
    try {
      const value = await load();
      if (revision === current) commit(value);
    } catch (error) {
      if (revision === current) report(error);
    }
  };
}

function formatOf(bytes) {
  const matches = (offset, signature) =>
    signature.every((value, index) => bytes[offset + index] === value);
  if (matches(0, [255, 216, 255])) return 'image/jpeg';
  if (matches(0, [137, 80, 78, 71, 13, 10, 26, 10])) return 'image/png';
  if (matches(0, [82, 73, 70, 70]) && matches(8, [87, 69, 66, 80])) return 'image/webp';
  throw new Error('请选择 PNG、JPEG 或 WebP 图片。');
}

export function imageCanvas(image, limit) {
  const dimensions = textureDimensions(image.width, image.height, limit);
  const canvas = document.createElement('canvas');
  canvas.width = dimensions.width;
  canvas.height = dimensions.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('当前设备无法读取图片。');
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export async function decodeUpload(file, limit) {
  if (file.size > 32 * 1024 * 1024) throw new Error('请选择 32 MB 以内的图片。');
  const type = formatOf(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  const blob = file.slice(0, file.size, type);
  let image;
  try {
    image = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('无法解码这张图片，请换一张有效的图片。');
  }
  try {
    return imageCanvas(image, limit);
  } finally {
    image.close();
  }
}
