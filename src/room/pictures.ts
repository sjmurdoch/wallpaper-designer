import { SRGBColorSpace, Texture } from "three";
import carpet from "./images/holland-park-carpet.webp";
import tiles from "./images/dutch-tiles.webp";

/** The photographs of real things in the room. Any that could not be fetched is null. */
export interface Pictures {
  carpet: Texture | null;
  tiles: Texture | null;
}

const loading = new Map<string, Promise<HTMLImageElement | null>>();

async function load(url: string): Promise<Texture | null> {
  let picture = loading.get(url);
  if (!picture) {
    picture = (async () => {
      const image = new Image();
      image.src = url;
      await image.decode();
      return image;
    })().catch((error: unknown) => {
      console.warn("A picture for the room could not be loaded", url, error);
      // Another attempt may succeed.
      loading.delete(url);
      return null;
    });
    loading.set(url, picture);
  }
  const image = await picture;
  if (!image) return null;
  const texture = new Texture(image);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

export async function loadPictures(): Promise<Pictures> {
  const [first, second] = await Promise.all([load(carpet), load(tiles)]);
  return { carpet: first, tiles: second };
}
