/*
 * Ten blue and white tiles made in the Netherlands, about 1800 to 1900, from the V&A:
 * C.34-2003 to C.43-2003, https://collections.vam.ac.uk/item/O88885/ and following.
 * The photographs are © Victoria and Albert Museum, London, and are used under its terms
 * for non-commercial websites: https://www.vam.ac.uk/info/va-websites-terms-conditions.
 * They have been straightened, evened in brightness, and cleared of their museum numbers.
 */

/** The picture holds the broad landscapes in its top row and the cottages below them. */
export const SHEET = { columns: 5, rows: 2 };

/**
 * Which tile of the sheet goes in a place in the surround. Landscapes and cottages take
 * turns, and each row starts further along, so no tile is beside or above its double.
 */
export function tileAt(column: number, row: number): { column: number; row: number } {
  return { column: (Math.floor(column / 2) + row * 2) % SHEET.columns, row: (column + row) % 2 };
}
