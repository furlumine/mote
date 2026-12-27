import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

function makeId(prefix) {
  return `${prefix}_${randomBytes(6).toString("hex")}`;
}

async function readJsonFile(filePath, fallback) {
  try {
    const raw = await readFile(filePath, "utf8");
    const value = JSON.parse(raw);
    if (!Array.isArray(value)) {
      throw new Error(`${filePath} 的内容不是数组。`);
    }
    return value;
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw new Error(`无法读取数据文件 ${filePath}：${error.message}`);
  }
}

/**
 * Simple durable storage: an in-memory index plus JSON files, image files, and
 * uploaded font files.
 * Writes are serialised so concurrent requests cannot overwrite each other.
 */
export class Store {
  constructor({ dataDir }) {
    this.dataDir = dataDir;
    this.assetsDir = path.join(dataDir, "assets");
    this.fontsDir = path.join(dataDir, "fonts");
    this.scenesFile = path.join(dataDir, "scenes.json");
    this.assetsFile = path.join(dataDir, "assets.json");
    this.fontsFile = path.join(dataDir, "fonts.json");
    this.scenes = new Map();
    this.assets = new Map();
    this.fonts = new Map();
    this._writeQueue = Promise.resolve();
  }

  async init() {
    await mkdir(this.assetsDir, { recursive: true });
    await mkdir(this.fontsDir, { recursive: true });
    const [scenes, assets, fonts] = await Promise.all([
      readJsonFile(this.scenesFile, []),
      readJsonFile(this.assetsFile, []),
      readJsonFile(this.fontsFile, []),
    ]);
    for (const scene of scenes) {
      if (!scene || typeof scene.id !== "string") {
        throw new Error("scenes.json 中有无效的场景记录。");
      }
      this.scenes.set(scene.id, scene);
    }
    for (const asset of assets) {
      if (!asset || typeof asset.id !== "string") {
        throw new Error("assets.json 中有无效的图片记录。");
      }
      this.assets.set(asset.id, asset);
    }
    for (const font of fonts) {
      if (!font || typeof font.id !== "string") {
        throw new Error("fonts.json 中有无效的字体记录。");
      }
      this.fonts.set(font.id, font);
    }
  }

  get sceneCount() {
    return this.scenes.size;
  }

  get assetCount() {
    return this.assets.size;
  }

  get fontCount() {
    return this.fonts.size;
  }

  _persist(filePath, records) {
    const snapshot = JSON.stringify(records, null, 2);
    const run = this._writeQueue
      .catch(() => {})
      .then(async () => {
        const temporary = `${filePath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
        await writeFile(temporary, snapshot, "utf8");
        await rename(temporary, filePath);
      });
    this._writeQueue = run.catch(() => {});
    return run;
  }

  _persistScenes() {
    return this._persist(this.scenesFile, Array.from(this.scenes.values()));
  }

  _persistAssets() {
    return this._persist(this.assetsFile, Array.from(this.assets.values()));
  }

  _persistFonts() {
    return this._persist(this.fontsFile, Array.from(this.fonts.values()));
  }

  getScene(id) {
    const scene = this.scenes.get(id);
    return scene ? structuredClone(scene) : null;
  }

  listScenes() {
    return Array.from(this.scenes.values())
      .slice()
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
      .map((scene) => structuredClone(scene));
  }

  async createScene(definition) {
    let id = makeId("sc");
    while (this.scenes.has(id)) id = makeId("sc");
    const now = new Date().toISOString();
    const record = { id, ...structuredClone(definition), createdAt: now, updatedAt: now };
    this.scenes.set(id, record);
    try {
      await this._persistScenes();
    } catch (error) {
      this.scenes.delete(id);
      throw error;
    }
    return structuredClone(record);
  }

  async updateScene(id, definition) {
    const current = this.scenes.get(id);
    if (!current) return null;
    const record = {
      ...structuredClone(definition),
      id,
      createdAt: current.createdAt,
      updatedAt: new Date().toISOString(),
    };
    this.scenes.set(id, record);
    try {
      await this._persistScenes();
    } catch (error) {
      this.scenes.set(id, current);
      throw error;
    }
    return structuredClone(record);
  }

  async deleteScene(id) {
    const current = this.scenes.get(id);
    if (!current) return false;
    this.scenes.delete(id);
    try {
      await this._persistScenes();
    } catch (error) {
      this.scenes.set(id, current);
      throw error;
    }
    return true;
  }

  getAsset(id) {
    const asset = this.assets.get(id);
    return asset ? structuredClone(asset) : null;
  }

  getAssetFilePath(id) {
    const asset = this.assets.get(id);
    if (!asset) return null;
    return path.join(this.assetsDir, `${asset.id}.${asset.extension}`);
  }

  async createAsset({ mime, extension, bytes }) {
    let id = makeId("as");
    while (this.assets.has(id) || existsSync(path.join(this.assetsDir, `${id}.${extension}`))) {
      id = makeId("as");
    }
    const filePath = path.join(this.assetsDir, `${id}.${extension}`);
    await writeFile(filePath, bytes, { flag: "wx" });
    const record = {
      id,
      mime,
      extension,
      bytes: bytes.length,
      createdAt: new Date().toISOString(),
    };
    this.assets.set(id, record);
    try {
      await this._persistAssets();
    } catch (error) {
      this.assets.delete(id);
      await rm(filePath, { force: true });
      throw error;
    }
    return structuredClone(record);
  }

  getFont(id) {
    const font = this.fonts.get(id);
    return font ? structuredClone(font) : null;
  }

  getFontFilePath(id) {
    const font = this.fonts.get(id);
    if (!font) return null;
    return path.join(this.fontsDir, `${font.id}.${font.extension}`);
  }

  listFonts() {
    return Array.from(this.fonts.values())
      .slice()
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .map((font) => structuredClone(font));
  }

  async createFont({ name, mime, extension, bytes }) {
    let id = makeId("ft");
    while (this.fonts.has(id) || existsSync(path.join(this.fontsDir, `${id}.${extension}`))) {
      id = makeId("ft");
    }
    const filePath = path.join(this.fontsDir, `${id}.${extension}`);
    await writeFile(filePath, bytes, { flag: "wx" });
    const record = {
      id,
      name,
      mime,
      extension,
      bytes: bytes.length,
      createdAt: new Date().toISOString(),
    };
    this.fonts.set(id, record);
    try {
      await this._persistFonts();
    } catch (error) {
      this.fonts.delete(id);
      await rm(filePath, { force: true });
      throw error;
    }
    return structuredClone(record);
  }
}
