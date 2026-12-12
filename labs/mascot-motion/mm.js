/*
 * The lab's whole API in one ES module — タヌ Studio, the episodes and the lab pages: `import * as MM from "./mm.js"`.
 *
 *   mm_core.js     the mascot core (GENERATED from web/src/engine/mascot: the same core the lessons draw with):
 *                  the cast, actions, motions as data, duets, lip sync — and its live registries DEFS / ACT / MOTIONS…
 *   world.js       ころころ村: the parallax village, the close-up, R / disc / mix / hash
 *   world2.js      タヌ劇場: the snowfield, the farmhouse, the stage
 *   world3.js      お月見: the engawa, the moon close-up, dango / sanbō / plate / susuki, the letter
 *   props.js       props with state: the hat being woven, the rod, the rope, the bobber, the fish, the pond, hearts
 *   motioncard.js  MotionCard / CharacterCard: a motion or a guest packed for another AI to read and send back
 *   lesson.js      Lesson: the studio's lesson tab helpers
 *   gif.js         encodeGif: the studio's GIF preview
 *
 * No global: every importer of one URL shares one instance (the registries included). A tool that needs one part
 * imports that module (motion_card.mjs: mm_core.js + motioncard.js; the web app: world*.js + props.js). Two modules
 * exporting one name would make it ambiguous here (and silently missing from the namespace): web/tests
 * mascot_golden.test.mjs checks that every export of every module above is in this one.
 */
export * from "./mm_core.js";
export * from "./world.js";
export * from "./world2.js";
export * from "./world3.js";
export * from "./props.js";
export * from "./motioncard.js";
export * from "./lesson.js";
export * from "./gif.js";
