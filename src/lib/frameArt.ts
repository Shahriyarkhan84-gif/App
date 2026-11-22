/**
 * Picture frames (owner's own artwork, 22 Nov 2026): a transparent picture drawn around the photo.
 * `cx`, `cy` are the centre of the photo hole and `r` its radius, as fractions of the picture's width
 * and height (r of the width); `aspect` is height / width. frame_catalog.style.image names the key.
 */
export const FRAME_ART: Record<string, { src: number; cx: number; cy: number; r: number; aspect: number }> = {
  vip_rose: { src: require('../../assets/frames/vip_rose.webp'), cx: 0.52, cy: 0.543, r: 0.322, aspect: 588 / 456 },
  butterfly: { src: require('../../assets/frames/butterfly.webp'), cx: 0.486, cy: 0.497, r: 0.316, aspect: 588 / 420 },
  wings_vip: { src: require('../../assets/frames/wings_vip.webp'), cx: 0.492, cy: 0.499, r: 0.261, aspect: 588 / 468 },
  hearts: { src: require('../../assets/frames/hearts.webp'), cx: 0.495, cy: 0.49, r: 0.309, aspect: 588 / 436 },
  headphones: { src: require('../../assets/frames/headphones.webp'), cx: 0.437, cy: 0.466, r: 0.299, aspect: 588 / 440 },
  // Second sheet (22 Nov): VIP / SVIP frames.
  vip_gold_wings: { src: require('../../assets/frames/vip_gold_wings.webp'), cx: 0.525, cy: 0.479, r: 0.21, aspect: 476 / 446 },
  vip_violet: { src: require('../../assets/frames/vip_violet.webp'), cx: 0.477, cy: 0.489, r: 0.215, aspect: 476 / 434 },
  svip_gold_wings: { src: require('../../assets/frames/svip_gold_wings.webp'), cx: 0.489, cy: 0.492, r: 0.207, aspect: 476 / 438 },
  svip_roses: { src: require('../../assets/frames/svip_roses.webp'), cx: 0.495, cy: 0.492, r: 0.241, aspect: 476 / 434 },
  vip_fire_wings: { src: require('../../assets/frames/vip_fire_wings.webp'), cx: 0.491, cy: 0.479, r: 0.199, aspect: 476 / 434 },
  svip_headphones: { src: require('../../assets/frames/svip_headphones.webp'), cx: 0.498, cy: 0.519, r: 0.19, aspect: 476 / 442 },
  zynalive_gold: { src: require('../../assets/frames/zynalive_gold.webp'), cx: 0.489, cy: 0.494, r: 0.207, aspect: 476 / 444 },
};
