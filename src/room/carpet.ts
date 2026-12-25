import { SRGBColorSpace, Texture } from "three";
import url from "./images/holland-park-carpet.webp";

/*
 * William Morris's Holland Park carpet, from the Metropolitan Museum of Art, 27.139.3:
 * https://www.metmuseum.org/art/collection/search/222094. The photograph is in the public
 * domain. It has been straightened, trimmed of its fringe and turned on its side.
 */

/** Its size in metres. The original is half as large again, too big for this room. */
export const CARPET = { width: 3.4, depth: (3.4 * 156.25) / 203 };

let loading: Promise<HTMLImageElement | null> | null = null;

/** A texture of the carpet, or null if the picture could not be fetched. */
export async function loadCarpet(): Promise<Texture | null> {
  loading ??= (async () => {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  })().catch((error: unknown) => {
    console.warn("The carpet could not be loaded", error);
    // Another attempt may succeed.
    loading = null;
    return null;
  });
  const image = await loading;
  if (!image) return null;
  const texture = new Texture(image);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}
