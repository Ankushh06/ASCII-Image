/**
 * Pure JavaScript GIF87a / GIF89a animated frame decoder.
 * Decodes all frames, delays, transparency, and disposal methods into RGBA buffers.
 */

function readSubBlocks(bytes, offset) {
  const chunks = [];
  let total = 0;
  let pos = offset;
  while (pos < bytes.length) {
    const size = bytes[pos];
    pos += 1;
    if (size === 0) break;
    const end = Math.min(bytes.length, pos + size);
    chunks.push(bytes.subarray(pos, end));
    total += end - pos;
    pos = end;
  }
  const merged = new Uint8Array(total);
  let outOffset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, outOffset);
    outOffset += chunk.length;
  }
  return { data: merged, nextPos: pos };
}

function skipSubBlocks(bytes, offset) {
  let pos = offset;
  while (pos < bytes.length) {
    const size = bytes[pos];
    pos += 1;
    if (size === 0) break;
    pos += size;
  }
  return pos;
}

function lzwDecompress(minCodeSize, compressed, pixelCount) {
  const output = new Uint8Array(pixelCount);
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;

  const prefix = new Int16Array(4096);
  const suffix = new Uint8Array(4096);
  const firstByte = new Uint8Array(4096);
  const stack = new Uint8Array(4096);

  let codeSize = minCodeSize + 1;
  let codeMask = (1 << codeSize) - 1;
  let nextCode = eoiCode + 1;

  const resetTable = () => {
    codeSize = minCodeSize + 1;
    codeMask = (1 << codeSize) - 1;
    nextCode = eoiCode + 1;
    for (let i = 0; i < clearCode; i += 1) {
      prefix[i] = -1;
      suffix[i] = i;
      firstByte[i] = i;
    }
  };

  resetTable();

  let bitBuf = 0;
  let bitCount = 0;
  let bytePos = 0;
  let outPos = 0;
  let prevCode = -1;

  const readCode = () => {
    while (bitCount < codeSize) {
      if (bytePos >= compressed.length) return -1;
      bitBuf |= compressed[bytePos] << bitCount;
      bitCount += 8;
      bytePos += 1;
    }
    const code = bitBuf & codeMask;
    bitBuf >>= codeSize;
    bitCount -= codeSize;
    return code;
  };

  while (outPos < pixelCount) {
    const code = readCode();
    if (code === -1 || code === eoiCode) break;

    if (code === clearCode) {
      resetTable();
      prevCode = -1;
      continue;
    }

    let curCode;
    let stackLen = 0;

    if (code < nextCode) {
      curCode = code;
    } else if (code === nextCode && prevCode !== -1) {
      curCode = prevCode;
      stack[stackLen] = firstByte[prevCode];
      stackLen += 1;
    } else {
      break;
    }

    while (curCode >= clearCode && stackLen < 4096) {
      stack[stackLen] = suffix[curCode];
      stackLen += 1;
      curCode = prefix[curCode];
    }
    stack[stackLen] = firstByte[curCode];
    stackLen += 1;

    const first = stack[stackLen - 1];
    for (let i = stackLen - 1; i >= 0 && outPos < pixelCount; i -= 1) {
      output[outPos] = stack[i];
      outPos += 1;
    }

    if (prevCode !== -1 && nextCode < 4096) {
      prefix[nextCode] = prevCode;
      suffix[nextCode] = first;
      firstByte[nextCode] = firstByte[prevCode];
      nextCode += 1;

      if (nextCode === 1 << codeSize && codeSize < 12) {
        codeSize += 1;
        codeMask = (1 << codeSize) - 1;
      }
    }

    prevCode = code;
  }

  return output;
}

/**
 * Check whether bytes start with GIF87a or GIF89a magic signature.
 */
export function isGifBytes(bytes) {
  if (!bytes || bytes.length < 14) return false;
  return (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  );
}

/**
 * Decode an animated GIF Uint8Array/ArrayBuffer into { width, height, frames }.
 * Each frame has { rgba: Uint8ClampedArray, delayMs: number }.
 */
export function decodeGif(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!isGifBytes(bytes)) {
    throw new Error("Invalid GIF file header.");
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint16(6, true);
  const height = view.getUint16(8, true);
  if (width === 0 || height === 0) {
    throw new Error("GIF has zero dimensions.");
  }

  const packedLsd = bytes[10];
  const hasGct = (packedLsd & 0x80) !== 0;
  const gctCount = 1 << ((packedLsd & 0x07) + 1);
  let pos = 13;

  let gct = null;
  if (hasGct) {
    const gctBytes = gctCount * 3;
    gct = bytes.subarray(pos, pos + gctBytes);
    pos += gctBytes;
  }

  const canvasRgba = new Uint8ClampedArray(width * height * 4);
  const frames = [];

  let disposal = 0;
  let hasTransparency = false;
  let transparentIdx = 0;
  let delayMs = 100;

  while (pos < bytes.length) {
    const blockId = bytes[pos];
    pos += 1;

    if (blockId === 0x3b) {
      break; // Trailer
    }

    if (blockId === 0x21) {
      const label = bytes[pos];
      pos += 1;
      if (label === 0xf9 && bytes[pos] === 4 && pos + 6 <= bytes.length) {
        const blockSize = bytes[pos];
        const gcePacked = bytes[pos + 1];
        const delayCs = view.getUint16(pos + 2, true);
        disposal = (gcePacked >> 2) & 0x07;
        hasTransparency = (gcePacked & 0x01) !== 0;
        transparentIdx = bytes[pos + 4];
        delayMs = delayCs === 0 ? 100 : Math.max(20, delayCs * 10);
        pos += 1 + blockSize;
        if (bytes[pos] === 0) pos += 1;
      } else {
        pos = skipSubBlocks(bytes, pos);
      }
      continue;
    }

    if (blockId === 0x2c) {
      const left = view.getUint16(pos, true);
      const top = view.getUint16(pos + 2, true);
      const imgW = view.getUint16(pos + 4, true);
      const imgH = view.getUint16(pos + 6, true);
      const packedImg = bytes[pos + 8];
      pos += 9;

      const hasLct = (packedImg & 0x80) !== 0;
      const interlaced = (packedImg & 0x40) !== 0;
      const lctCount = 1 << ((packedImg & 0x07) + 1);

      let palette = gct;
      if (hasLct) {
        const lctBytes = lctCount * 3;
        palette = bytes.subarray(pos, pos + lctBytes);
        pos += lctBytes;
      }

      const minCodeSize = bytes[pos];
      pos += 1;
      const { data: compressed, nextPos } = readSubBlocks(bytes, pos);
      pos = nextPos;

      if (!palette || imgW === 0 || imgH === 0) {
        disposal = 0;
        hasTransparency = false;
        delayMs = 100;
        continue;
      }

      const prevRgba = disposal === 3 ? canvasRgba.slice() : null;
      const indices = lzwDecompress(minCodeSize, compressed, imgW * imgH);

      const interlaceStarts = [0, 4, 2, 1];
      const interlaceSteps = [8, 8, 4, 2];

      let srcIdx = 0;
      const drawRow = (iy) => {
        const dstY = top + iy;
        if (dstY >= height) {
          srcIdx += imgW;
          return;
        }
        const rowBase = dstY * width;
        for (let ix = 0; ix < imgW; ix += 1) {
          const colorIdx = indices[srcIdx];
          srcIdx += 1;
          const dstX = left + ix;
          if (dstX >= width) continue;
          if (hasTransparency && colorIdx === transparentIdx) continue;

          const pIdx = colorIdx * 3;
          if (pIdx + 2 >= palette.length) continue;
          const outIdx = (rowBase + dstX) * 4;
          canvasRgba[outIdx] = palette[pIdx];
          canvasRgba[outIdx + 1] = palette[pIdx + 1];
          canvasRgba[outIdx + 2] = palette[pIdx + 2];
          canvasRgba[outIdx + 3] = 255;
        }
      };

      if (interlaced) {
        for (let pass = 0; pass < 4; pass += 1) {
          for (let iy = interlaceStarts[pass]; iy < imgH; iy += interlaceSteps[pass]) {
            drawRow(iy);
          }
        }
      } else {
        for (let iy = 0; iy < imgH; iy += 1) {
          drawRow(iy);
        }
      }

      frames.push({
        rgba: canvasRgba.slice(),
        delayMs,
      });

      if (disposal === 2) {
        for (let iy = 0; iy < imgH; iy += 1) {
          const dstY = top + iy;
          if (dstY >= height) break;
          for (let ix = 0; ix < imgW; ix += 1) {
            const dstX = left + ix;
            if (dstX >= width) break;
            const outIdx = (dstY * width + dstX) * 4;
            canvasRgba[outIdx] = 0;
            canvasRgba[outIdx + 1] = 0;
            canvasRgba[outIdx + 2] = 0;
            canvasRgba[outIdx + 3] = 0;
          }
        }
      } else if (disposal === 3 && prevRgba) {
        canvasRgba.set(prevRgba);
      }

      disposal = 0;
      hasTransparency = false;
      delayMs = 100;
      continue;
    }

    // Unknown extension/block: skip gently
    pos = skipSubBlocks(bytes, pos);
  }

  return { width, height, frames };
}
