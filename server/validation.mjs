import {
  mergeScene,
  normalizeScene,
  SceneValidationError,
} from "../public/engine/scene.js";
import { HttpError } from "./http-utils.mjs";

function translateValidation(action) {
  try {
    return action();
  } catch (error) {
    if (error instanceof SceneValidationError) {
      throw new HttpError(400, error.code || "INVALID_SCENE", error.message, {
        path: error.path,
      });
    }
    throw error;
  }
}

export function validateNewScene(input) {
  return translateValidation(() => normalizeScene(input));
}

export function validateScenePatch(existingDefinition, patch) {
  return translateValidation(() => mergeScene(existingDefinition, patch));
}

export function toSceneDefinition(record) {
  return {
    schemaVersion: record.schemaVersion,
    title: record.title,
    source: structuredClone(record.source),
    effect: structuredClone(record.effect),
    colors: structuredClone(record.colors),
    canvas: structuredClone(record.canvas),
    seed: record.seed,
  };
}
