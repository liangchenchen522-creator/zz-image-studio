/* Bounded, proportional working copies. Source files are never overwritten. */
window.ZZPhotoImages = (() => {
  const MAX_EDGE = 2560;
  const dimensions = (width, height) => {
    const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
  };
  async function headerSize(blob) {
    const view = new DataView(await blob.slice(0, 512 * 1024).arrayBuffer());
    if (view.byteLength < 24) return null;
    if (view.getUint32(0) === 0x89504e47) return { width: view.getUint32(16), height: view.getUint32(20) };
    if (view.getUint16(0) !== 0xffd8) return null;
    let offset = 2, orientation = 1, size;
    while (offset + 4 < view.byteLength) {
      if (view.getUint8(offset) !== 255) break;
      const marker = view.getUint8(offset + 1), length = view.getUint16(offset + 2);
      if (length < 2 || offset + 2 + length > view.byteLength) break;
      if (marker === 0xe1 && length > 16 && view.getUint32(offset + 4) === 0x45786966) {
        try {
          const tiff = offset + 10, little = view.getUint16(tiff) === 0x4949;
          const ifd = tiff + view.getUint32(tiff + 4, little), count = view.getUint16(ifd, little);
          for (let n = 0; n < count; n++) {
            const entry = ifd + 2 + n * 12;
            if (view.getUint16(entry, little) === 0x0112) orientation = view.getUint16(entry + 8, little);
          }
        } catch (_) { /* Ignore malformed optional EXIF. */ }
      }
      if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)) {
        size = { width: view.getUint16(offset + 7), height: view.getUint16(offset + 5) }; break;
      }
      offset += 2 + length;
    }
    if (size && orientation >= 5 && orientation <= 8) [size.width, size.height] = [size.height, size.width];
    return size || null;
  }
  function imageFromBlob(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob), image = new Image();
      const timer = setTimeout(() => finish(new Error('照片解码超时，请换用 JPG 或较小的照片。')), 20000);
      function finish(error) { clearTimeout(timer); image.onload = image.onerror = null; URL.revokeObjectURL(url); if (error) { image.src = ''; reject(error); } else resolve(image); }
      image.onload = () => finish(); image.onerror = () => finish(new Error('照片格式无法读取，请另存为 JPG 或 PNG 后再试。')); image.src = url;
    });
  }
  async function prepare(blob, name = 'photo.jpg') {
    if (!blob?.size) throw new Error('照片文件为空，请重新选择。');
    if (blob.size > 100 * 1024 * 1024) throw new Error('照片超过100MB，请先另存为较小的 JPG。');
    const size = await headerSize(blob).catch(() => null);
    let decoded;
    if (typeof createImageBitmap === 'function') {
      try {
        const target = size ? dimensions(size.width, size.height) : null;
        decoded = await createImageBitmap(blob, target ? { resizeWidth: target.width, resizeHeight: target.height, resizeQuality: 'high', imageOrientation: 'from-image' } : { imageOrientation: 'from-image' });
      } catch (_) { /* Safari/HEIC fallback. */ }
    }
    decoded ||= await imageFromBlob(blob);
    const sourceWidth = size?.width || decoded.naturalWidth || decoded.width;
    const sourceHeight = size?.height || decoded.naturalHeight || decoded.height;
    const target = dimensions(sourceWidth, sourceHeight);
    const resized = target.width !== sourceWidth || target.height !== sourceHeight;
    const layer = document.createElement('canvas'); layer.width = target.width; layer.height = target.height;
    try {
      const ctx = layer.getContext('2d'); if (!ctx) throw new Error('可用内存不足，请关闭其他网页后再试。');
      ctx.drawImage(decoded, 0, 0, target.width, target.height);
      // PNG keeps transparency; camera photos use a compact JPEG working copy.
      const type = blob.type === 'image/png' ? 'image/png' : 'image/jpeg';
      const output = await new Promise(resolve => layer.toBlob(resolve, type, .92));
      if (!output) throw new Error('照片缩小失败，请换一张照片重试。');
      const filename = name.replace(/\.[^.]+$/, '') + (type === 'image/png' ? '.png' : '.jpg');
      const file = new File([output], filename, { type });
      return { image: await imageFromBlob(file), file, sourceWidth, sourceHeight, width: target.width, height: target.height, resized };
    } finally { if (decoded.close) decoded.close(); else decoded.src = ''; layer.width = layer.height = 1; }
  }
  return { prepare, dimensions, maxEdge: MAX_EDGE };
})();
