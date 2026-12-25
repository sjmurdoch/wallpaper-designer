import {
  CanvasTexture, RepeatWrapping, SRGBColorSpace, type MeshStandardMaterial,
} from "three";
import { tileMapping } from "./scale";
import { PAPER_CENTRE } from "./scene";

export interface Paper {
  tile: HTMLCanvasElement;
  /** Real size of the tile, in metres. */
  width: number;
  height: number;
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
