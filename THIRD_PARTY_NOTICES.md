# Third-party software

SuperUploader includes these libraries in the `lib` folder. jSquash and Mediabunny are bundled into single files with esbuild, unchanged otherwise. Their license texts are in `lib/licenses`.

| Library | Version | Used for | License |
|---|---|---|---|
| [fflate](https://github.com/101arrowz/fflate) | 0.8.3 | Creating and reading zip files | MIT |
| [pdf-lib](https://github.com/Hopding/pdf-lib) | 1.17.1 | Reading and writing PDFs | MIT |
| [heic2any](https://github.com/alexcorvi/heic2any) | 0.0.4 | Converting HEIC photos to JPG | MIT |
| [jSquash @jsquash/jpeg](https://github.com/jamsinclair/jSquash) | 1.6.0 | Shrinking photos with the MozJPEG encoder (`lib/mozjpeg.js`, `lib/mozjpeg_enc.wasm`) | Apache-2.0 |
| [Mediabunny](https://github.com/Vanilagy/mediabunny) | 1.66.8 | Shrinking videos (`lib/mediabunny.js`) | MPL-2.0 |

heic2any includes a compiled copy of [libheif](https://github.com/strukturag/libheif), which is licensed under the GNU Lesser General Public License v3.0 (LGPL-3.0). Its source code is available at https://github.com/strukturag/libheif.

`lib/mozjpeg_enc.wasm` is a compiled copy of [MozJPEG](https://github.com/mozilla/mozjpeg), which is based on libjpeg-turbo and the Independent JPEG Group's libjpeg. It is licensed under the IJG License, the Modified (3-clause) BSD License and the zlib License. See `lib/licenses/mozjpeg-LICENSE.txt`. This software is based in part on the work of the Independent JPEG Group.

Mediabunny is licensed under the Mozilla Public License 2.0. Its source code is available at https://github.com/Vanilagy/mediabunny. SuperUploader's own code is not covered by the MPL.
