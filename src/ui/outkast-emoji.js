import manifest from "./outkast-emoji.json" with { type: "json" };
export const OUTKAST_EMOJI = Object.freeze(manifest.map((face) => ({
  ...face, url: "https://outkast.app" + face.path, previewUrl: face.path,
})));
export const outkastPack = () => ({ identifier: "outkast-faces", title: "OUTKAST faces", emojis: OUTKAST_EMOJI });
