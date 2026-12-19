// Lottie animation clips for gifts (owner, 19 Dec 2026: the full-screen gift burst and the combo
// toasts play a short looping animated clip instead of a static picture, for gifts that have one).
// Keys match gift_catalog.image, same as GIFT_IMAGES in ./giftImages. Empty until clips exist —
// add an entry here only once the matching file is actually committed under
// assets/gifts/animations/, e.g.:
//   g01: require('../../assets/gifts/animations/g01.json'),
// A gift with no entry here just keeps showing its static GIFT_IMAGES picture (GiftIcon falls
// back automatically) — nothing else needs to change when clips are added gift by gift.
export const GIFT_ANIMATIONS: Record<string, number> = {};
