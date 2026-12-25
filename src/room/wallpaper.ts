import {
  CanvasTexture, RepeatWrapping, SRGBColorSpace, type MeshStandardMaterial,
} from "three";
import { reflectance, tileMapping } from "./scale";
import { PAPER_CENTRE } from "./scene";

export interface Paper {
  tile: HTMLCanvasElement;
  /** Real size of the tile, in metres. */
  width: number;
  height: number;
}

/** How much light a design reflects on average, from 0 to 1. */
export function lightness(tile: HTMLCanvasElement): number {
  const size = 64;
  const small = document.createElement("canvas");
  small.width = small.height = size;
  const ctx = small.getContext("2d");
  if (!ctx) return 0.5;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(tile, 0, 0, size, size);
  return reflectance(ctx.getImageData(0, 0, size, size).data);
}

/** Hang a new design, freeing the texture of the old one. */
export function hang(material: MeshStandardMaterial, paper: Paper, anisotropy: number): void {
  const texture = new CanvasTexture(paper.tile);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = anisotropy;
  const { repeat, offset } = tileMapping(paper.width, paper.height, PAPER_CENTRE);
  texture.repeat.set(...repeat);
  texture.offset.set(...offset);
  // The first texture changes the shader. Later ones only swap the image.
  if (!material.map) material.needsUpdate = true;
  material.map?.dispose();
  material.map = texture;
}
