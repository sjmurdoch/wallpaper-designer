/*
 * Six blue and white bird tiles by Morris & Co., about 1860 to 1870, with designs attributed
 * to Philip Webb: V&A C.72-2005 to C.77-2005, https://collections.vam.ac.uk/item/O1139545/.
 * They came from a fireplace in Cambridge. The photographs are © Victoria and Albert Museum,
 * London, and are used under its terms for non-commercial websites:
 * https://www.vam.ac.uk/info/va-websites-terms-conditions. They have been straightened and
 * evened in brightness, and their lines are a little stronger.
 */

/** The picture holds the magpie, cock and duck, above the goose, heron and hen. */
export const SHEET = { columns: 3, rows: 2 };

/**
 * Which tile of the sheet goes in a place in the surround. The birds follow one another
 * along each row, starting two further on each time, so none touches its double.
 */
export function tileAt(column: number, row: number): { column: number; row: number } {
  const bird = (column + row * 2) % (SHEET.columns * SHEET.rows);
  return { column: bird % SHEET.columns, row: Math.floor(bird / SHEET.columns) };
}
