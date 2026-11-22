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
};
