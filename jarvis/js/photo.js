// A photo that the owner takes or picks. It is made smaller and written anew, so where it was taken doesn't go along.

const LONGEST_SIDE = 1568;
const QUALITY = .82;
// The small one is for the screen, and is kept with the conversation.
const SMALL_SIDE = 360;
const SMALL_QUALITY = .7;

import readCode from "./jsqr.js";

export async function readPhoto(file) {
  // Returns {data, type, thumb, code}: what Claude gets, in base64, the address of a small one, and what a QR code in it says
  const picture = await decode(file);
  const large = drawn(picture, LONGEST_SIDE, QUALITY);
  const thumb = drawn(picture, SMALL_SIDE, SMALL_QUALITY);
  const code = codeIn(picture);
  picture.close?.();
  return {data: large.slice(large.indexOf(",") + 1), type: "image/jpeg", thumb, code};
}

function codeIn(picture) {
  // Two sizes, because a small code gets lost in one and a large photo is slow in the other
  for (const side of [900, 1800]) {
    const scale = Math.min(1, side / Math.max(picture.width, picture.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(picture.width * scale);
    canvas.height = Math.round(picture.height * scale);
    const brush = canvas.getContext("2d", {willReadFrequently: true});
    brush.fillStyle = "#fff";
    brush.fillRect(0, 0, canvas.width, canvas.height);
    brush.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const found = readCode(brush.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
    if (found?.data) return found.data.slice(0, 1500);
  }
  return "";
}

function drawn(picture, longestSide, quality) {
  const scale = Math.min(1, longestSide / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  const brush = canvas.getContext("2d");
  brush.fillStyle = "#fff";
  brush.fillRect(0, 0, canvas.width, canvas.height);
  brush.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", quality);
}

export const asBlock = photo => ({type: "image", source: {type: "base64", media_type: photo.type, data: photo.data}});

async function decode(file) {
  try {
    return await createImageBitmap(file, {imageOrientation: "from-image"});
  } catch {
    // Some browsers read more kinds of pictures in an <img>.
    const address = URL.createObjectURL(file);
    try {
      const picture = new Image();
      picture.src = address;
      await picture.decode();
      return picture;
    } finally {
      URL.revokeObjectURL(address);
    }
  }
}

export async function pagePhoto(file) {
  // One for a website: small enough to be kept, large enough to look good
  const picture = await decode(file);
  const address = drawn(picture, 1000, .8);
  picture.close?.();
  return address;
}
