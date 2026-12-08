/*
sync-map-play.mjs - part of @map-audio/mapuzu
This program is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU Affero General Public License for more details. You should have received a copy of the GNU Affero General Public License along with this program. If not, see <https://www.gnu.org/licenses/>.
*/

// Copies the play interface's client, the @map-audio/play package's one-file build, into
// src/pam/map-play.mjs, with its licence at the top. mapuzu speaks the play interface through it
// and keeps no protocol or pairing code of its own. A page loads mapuzu by path, so the client is a
// file here, copied from the dev dependency that package.json pins, and not imported by name.
//
//   node scripts/sync-map-play.mjs [folder of @map-audio/play]
//
// The folder is the package as it is installed or unpacked: package.json, esm/index.mjs and
// LICENSE-MIT. Without one it is the installed copy in node_modules. After raising the pin, run
// `npm install` and then this. The package is dual-licensed MIT OR Apache-2.0, and this copy takes it under MIT.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const MAP_PLAY_COPY = 'src/pam/map-play.mjs';
const NAME = '@map-audio/play';
export const MAP_PLAY_INSTALLED = join(ROOT, 'node_modules', ...NAME.split('/'));

/**
 * The copy's text, from the package's folder.
 * @param {string} folder
 * @returns {string}
 */
export function mapPlayCopy(folder) {
  const pkg = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
  if (pkg.name !== NAME) throw new Error(`${folder} holds ${pkg.name}, not ${NAME}`);
  if (!/\bMIT\b/.test(String(pkg.license))) throw new Error(`${NAME} ${pkg.version} is licensed ${pkg.license}, and this copy takes it under MIT`);
  const licence = readFileSync(join(folder, 'LICENSE-MIT'), 'utf8').trim();
  const code = readFileSync(join(folder, 'esm', 'index.mjs'), 'utf8');
  return `/*\n${NAME} ${pkg.version}, the play interface's client, copied by scripts/sync-map-play.mjs.\nSPDX-License-Identifier: MIT\n\n${licence}\n*/\n${code}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const folder = process.argv[2] ?? MAP_PLAY_INSTALLED;
  writeFileSync(join(ROOT, MAP_PLAY_COPY), mapPlayCopy(folder));
  console.log(`${MAP_PLAY_COPY}: ${NAME} from ${folder}`);
}
