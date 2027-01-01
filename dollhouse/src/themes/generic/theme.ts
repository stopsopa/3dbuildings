/*
 * Neutral reference theme: plain, believable materials. What the editor shows and what every other theme starts from.
 */
import { defineTheme } from "../../theme-api/index.ts";

export default defineTheme({
  id: "generic",
  label: "Generic",
  apiVersion: 1,
  slots: {
    "wall.exterior.primary": { color: "#efdcb8", texture: "plaster", repeatMeters: 2, roughness: 0.95 },
    "wall.exterior.secondary": { color: "#ffffff", texture: "brick", repeatMeters: 1.8, roughness: 0.9 },
    "wall.exterior.accent": { color: "#8fa39b", texture: "plaster", repeatMeters: 2, roughness: 0.95 },
    "roof.covering.primary": { color: "#ffffff", texture: "tiles", repeatMeters: 2.4, roughness: 0.85 },
    "roof.covering.secondary": { color: "#ffffff", texture: "slate", repeatMeters: 2, roughness: 0.7 },
    "roof.flat": { color: "#84898d", roughness: 0.95 },
    "roof.fascia": { color: "#f3efe6", roughness: 0.6 },
    "roof.soffit": { color: "#ece7db", roughness: 0.9 },
    chimney: { color: "#ffffff", texture: "brick", repeatMeters: 1.8, roughness: 0.9 },
    "chimney.cap": { color: "#c9c2b6", roughness: 0.9 },
    pillar: { color: "#f1ece2", roughness: 0.7 },
    "conservatory.frame": { color: "#f7f7f5", roughness: 0.4 },
    "slab.edge": { color: "#c9c2b6", roughness: 0.95 },
    "railing.exterior": { color: "#3f454b", roughness: 0.45, metalness: 0.6 },
    "wall.cut": { color: "#b9ae9d", roughness: 1 },
    "frame.primary": { color: "#f7f7f5", roughness: 0.35 },
    "door.leaf.primary": { color: "#35505c", roughness: 0.5 },
    sill: { color: "#d4d0c8", roughness: 0.8 },
    // tint, clearness and shine of glass belong to the presentation, not to the theme
    glass: { color: "#ffffff", roughness: 0.03 },
    metal: { color: "#c3c6ca", roughness: 0.3, metalness: 1 },
  },
});
